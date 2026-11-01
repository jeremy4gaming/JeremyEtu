import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { Rail } from '../../Scripts/journey/Features.ts';
import type { JourneyLevel, RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { SimState } from '../../Scripts/journey/runtime/Simulation.ts';

// R2 mechanics: pure feature placement/contact rules (Features.js) and the
// grind / grab / glide state transitions of the real runtime/Simulation.js step.
// Simulation's presentation imports (World, Feedback, RiderPose, Audio, Hud) pull
// three.js from the browser import map: they are replaced by recording stubs.
const stubs: Record<string, string> = {
    'World.ts': 'export function updateChunks() {} export function disposeObject() {}',
    'RiderPose.ts': 'export function updateRider() {}',
    'Feedback.ts':
        [
            'landingFeedback',
            'pickupFeedback',
            'announce',
            'grindFeedback',
            'cadenceFeedback',
            'grabFeedback',
            'glideFeedback',
        ]
            .map((name) => `export function ${name}(state, a) { (globalThis.__feedback ??= []).push(['${name}', a]); }`)
            .join('\n') +
        // Onboarding: the notice line is free unless a test says otherwise (__noticeBusy).
        '\nexport function noticeFree() { return !globalThis.__noticeBusy; }',
    'Audio.ts': `export function playSfx(state, name, params) { (globalThis.__sfx ??= []).push([name, params]); }
export function musicSting() {} export function musicAccent() {}`,
    'Hud.ts': 'export function saveBest() {}',
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (/\/runtime\/(Simulation|Onboarding|Hazards|sim\/[A-Za-z]+)\.ts/.test(context.parentURL ?? '')) {
            const name = Object.keys(stubs).find((file) => specifier.replace(/^(\.\.?\/)+/, '') === file);
            if (name) return { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

const F = await import('../../Scripts/journey/Features.ts');
const { ACT_LENGTH, SKYWAY_START, SKYWAY_END, skywayHeight, launchVelocity, launchSpeed } =
    await import('../../Scripts/journey/WorldSequence.ts');
const { terrainHeight, terrainSlope } = await import('../../Scripts/journey/Terrain.ts');
const { createState } = await import('../../Scripts/journey/runtime/State.ts');
const { resetPlayer, step, jump, releaseInAir } = await import('../../Scripts/journey/runtime/Simulation.ts');
const { createEventBus, validateEvent, STEP_ORDER } = await import('../../Scripts/journey/meta/Events.ts');
const { comboActive, LATE_GRAB_TOLERANCE } = await import('../../Scripts/journey/Combo.ts');

const IDS = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'];
const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(
        await readFile(
            new URL(`../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`, import.meta.url),
            'utf8'
        )
    );
const levels = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await readLevel(id)])));
const DT = 1 / 120;
const sink = globalThis as unknown as {
    __sfx: [string, Record<string, number>][];
    __feedback: [string, string][];
    __noticeBusy: boolean;
};
interface SimEvent {
    type: string;
    t: number;
    kind: string;
    exit: string;
    cadence: boolean;
    index: number;
    thermalId: number;
    seconds: number;
    distance: number;
    points: number;
    tricks: number;
    railId: number;
    fromAir: boolean;
    length: number;
    cause: string;
}

function surfaceAt(level: JourneyLevel, rail: Rail, x: number) {
    const groundY = terrainHeight(level, x);
    return rail.route === 'skyway' ? skywayHeight(level, x, groundY)! : groundY;
}

void test('features: deterministic, cached, placed outside forbidden zones, rails ride above their surface', () => {
    for (const id of IDS) {
        const level = levels[id];
        const fresh = structuredClone(level);
        const order = Array.from({ length: 60 }, (_, i) => 60 - i);
        const reversed = new Map(order.map((act) => [act, JSON.stringify(F.actFeatures(fresh, act))]));
        assert.deepEqual(F.actFeatures(level, 0), { rails: [], thermals: [] }, `${id}: act 0 is verb-free`);
        let rails = 0,
            thermals = 0;
        const ids = new Set<number>();
        for (let act = 1; act <= 60; act++) {
            const features = F.actFeatures(level, act);
            assert.equal(F.actFeatures(level, act), features, 'cached object');
            assert.equal(JSON.stringify(features), reversed.get(act), `${id} act ${act}: order-independent`);
            assert.ok(Object.isFrozen(features.rails) && features.rails.every(Object.isFrozen));
            const base = act * ACT_LENGTH;
            const entries: number[] = [];
            for (const rail of features.rails) {
                rails++;
                assert.ok(!ids.has(rail.id), 'unique id');
                ids.add(rail.id);
                const x0 = rail.x0 - base,
                    x1 = rail.x1 - base;
                assert.ok(x0 >= 8 && x1 <= 232, `${id} act ${act}: rail inside the act seams`);
                assert.ok(x1 <= 56 || x0 >= 90, `${id} act ${act}: rail clear of the fork`);
                assert.ok(rail.length >= 12 && rail.length <= 44 && rail.joints >= 1);
                assert.equal(rail.plinth, rail.x0 - F.RAIL_PLINTH_LEAD);
                if (rail.route === 'skyway') assert.ok(x0 >= 100 && x1 <= 146 && rail.surface === 'parapet');
                for (let x = rail.x0; x <= rail.x1; x += 0.5) {
                    const clearance = F.railY(rail, x) - surfaceAt(level, rail, x);
                    assert.ok(
                        clearance >= 0.7 && clearance <= 3.3,
                        `${id} act ${act} rail ${rail.id}: clearance ${clearance}`
                    );
                    if (x <= rail.x0 + 6) assert.ok(clearance <= F.RAIL_ENTRY_HEIGHT + 0.1, `${id}: reachable entry`);
                }
                if (rail.route === 'ground' && rail.id % 8 !== 1) entries.push(rail.x0);
            }
            for (const thermal of features.thermals) {
                thermals++;
                assert.ok(!ids.has(thermal.id), 'unique id');
                ids.add(thermal.id);
                const x0 = thermal.x0 - base,
                    x1 = thermal.x1 - base;
                assert.ok(
                    x0 >= 8 && x1 <= 232 && (x1 < SKYWAY_START || x0 > SKYWAY_END),
                    `${id}: no deck above a thermal`
                );
                assert.ok(thermal.width >= 8 && thermal.width <= 12);
                assert.ok(Math.abs(thermal.top - terrainHeight(level, thermal.center) - F.THERMAL_HEIGHT) < 1e-9);
                entries.push(thermal.x0);
            }
            entries.sort((a, b) => a - b);
            for (let i = 1; i < entries.length; i++)
                assert.ok(entries[i] - entries[i - 1] >= 40, `${id} act ${act}: demands 40 u apart`);
        }
        // Sensible density in every biome: at least ~1 rail per act and a thermal every other act from act 3.
        assert.ok(rails >= 60, `${id}: ${rails} rails in 60 acts`);
        assert.ok(thermals >= 25, `${id}: ${thermals} thermals in 60 acts`);
    }
});

void test('features: range queries reuse the output array and match the act lists', () => {
    const level = levels['arches-de-lune'];
    const out: Rail[] = [];
    const all: Rail[] = [];
    for (let act = 0; act <= 6; act++) all.push(...F.actFeatures(level, act).rails);
    assert.equal(F.railsInRange(level, 0, 7 * ACT_LENGTH, out), out);
    assert.deepEqual(
        out.map((rail) => rail.id),
        all.map((rail) => rail.id)
    );
    const rail = all.find((r) => r.act === 3)!;
    F.railsInRange(level, rail.plinth - 0.5, rail.plinth - 0.4, out);
    assert.ok(out.includes(rail), 'the plinth lead-in makes the rail visible early');
    const thermal = F.actFeatures(level, 4).thermals[0];
    assert.deepEqual(F.thermalsInRange(level, thermal.x0 + 1, thermal.x0 + 2, []), [thermal]);
    assert.deepEqual(F.thermalsInRange(level, thermal.x1 + 1, thermal.x1 + 2, []).includes(thermal), false);
});

void test('features: contact rules (latch, hop, cadence, notes, grab tap, wing)', () => {
    const rail = { x0: 100, x1: 120, y0: 2, slope: 0, joints: 4, phase: 0 };
    // One-way latch with the +0.35 tolerance above the top (feet = y - 0.45).
    assert.equal(F.railLatch(rail, 104, 2.9, 104.1, 2.78, -2, 0), true, 'within tolerance above');
    assert.equal(F.railLatch(rail, 104, 2.6, 104.1, 2.3, -6, 0), true, 'crossing through the top');
    assert.equal(F.railLatch(rail, 104, 2.4, 104.1, 2.3, -2, 0), false, 'already below: pass under');
    assert.equal(F.railLatch(rail, 104, 2.6, 104.1, 2.5, 2, 0), false, 'rising never latches');
    assert.equal(F.railLatch(rail, 104, 2.6, 104.1, 2.3, -2, 1.31), false, 'misaligned passes through');
    assert.equal(F.railLatch(rail, 100.1, 2.6, 100.2, 2.4, -2, 0), false, 'before x0 + 0.3');
    assert.equal(F.railLatch(rail, 119.1, 2.6, 119.2, 2.4, -2, 0), false, 'after x1 - 1');
    assert.equal(F.railHopVelocity(0, 12), 7.8 + 0.84);
    assert.equal(F.railHopVelocity(1, 40), 7.8 + 4.2 + 2);
    assert.equal(F.cadenceWindow(10), 3);
    assert.equal(F.cadenceWindow(20), 4.4);
    assert.equal(F.inCadenceWindow(rail, 117.1, 10), true);
    assert.equal(F.inCadenceWindow(rail, 116.9, 10), false);
    assert.equal(F.railTravelSpeed(12, 0, 1), 12 - F.RAIL_FRICTION);
    assert.equal(F.railTravelSpeed(7.2, 0.3, 1), 7.2, 'speed floor');
    assert.equal(F.jointIndex(rail, 103.9), 0);
    assert.equal(F.jointIndex(rail, 108.1), 2);
    assert.equal(F.jointNote(rail, 4), 4, 'the last joint asks the dominant');
    assert.ok(Number.isInteger(F.jointNote(rail, 1)) && F.jointNote(rail, 1) <= 7);
    assert.equal(F.isGrabTap(0.3, 0.2, 0.1), true);
    assert.equal(F.isGrabTap(0.2, 0.2, 0.1), false, 'too early in the air');
    assert.equal(F.isGrabTap(0.3, 0.7, 0.1), false, 'mid-flip: nudge, not grab');
    assert.equal(F.isGrabTap(0.3, 0.2, 0.2), false, 'a hold is a spin');
    assert.equal(F.grabAmount(F.GRAB_POSE), 0);
    assert.equal(F.grabAmount(0.2), 1);
    const thermal = { x0: 10, x1: 20, base: 0, top: 12 };
    assert.equal(F.thermalLift(thermal, 5), 1);
    assert.equal(F.thermalLift(thermal, 11), 0.5);
    assert.equal(F.thermalAt(thermal, 9.7, 5, F.THERMAL_EDGE), true);
    assert.equal(F.thermalAt(thermal, 9.7, 5), false);
    let vy = 0;
    for (let i = 0; i < 240; i++) vy = F.wingVertical(vy, true, 1, DT);
    assert.equal(vy, F.WING_RISE_MAX, 'rise capped at 6 m/s');
    for (let i = 0; i < 480; i++) vy = F.wingVertical(vy, false, 0, DT);
    assert.ok(Math.abs(vy + F.WING_SINK_MAX) < 1e-9, 'sink capped at 2.4 m/s');
    assert.ok(F.wingSpeed(7.3, true, 1) === 7.2 && F.thermalTelegraph(20) === 30 && F.thermalTelegraph(8) === 18);
});

void test('features: lower rails are latchable from ground jumps, charged or not, at 7.2–20 m/s', () => {
    for (const id of IDS) {
        const level = levels[id];
        for (let act = 1; act <= 12; act++) {
            for (const rail of F.actFeatures(level, act).rails.filter((r) => r.route === 'ground' && r.id % 8 === 0)) {
                for (const speed of [7.2, 12, 20]) {
                    for (const charge of [0, 1]) {
                        let launches = 0;
                        for (let start = rail.x0 - 40; start <= rail.x0; start += 0.5) {
                            let x = start,
                                y = terrainHeight(level, x) + 0.45;
                            const slope = terrainSlope(level, x);
                            let vy = launchVelocity(
                                speed,
                                slope,
                                charge,
                                terrainSlope(level, x + launchSpeed(speed, charge) * 0.1)
                            );
                            const vx = launchSpeed(speed, charge);
                            for (let t = 0; t < 3; t += DT) {
                                const px = x,
                                    py = y;
                                vy -= 20 * DT;
                                x += vx * DT;
                                y += vy * DT;
                                if (F.railLatch(rail, px, py, x, y, vy, 0)) {
                                    launches++;
                                    break;
                                }
                                if (y <= terrainHeight(level, x) + 0.45) break;
                            }
                        }
                        assert.ok(
                            launches >= (charge ? 1 : 3),
                            `${id} act ${act} rail ${rail.id}: ${launches} launches at ${speed} m/s, charge ${charge}`
                        );
                    }
                }
            }
        }
    }
});

// --- Simulation transitions -------------------------------------------------
function makeRun(id = 'aube-des-dunes', mode: RunMode = 'libre') {
    sink.__sfx = [];
    sink.__feedback = [];
    const state = createState() as SimState;
    state.level = levels[id];
    state.mode = mode;
    state.events = createEventBus({
        onError: (error) => {
            throw error;
        },
    });
    const events: SimEvent[] = [];
    state.events.on('*', (payload, type) => {
        assert.equal(validateEvent(type, payload), null, `${type} payload`);
        events.push({ type, ...(payload as object) } as SimEvent);
    });
    resetPlayer(state);
    state.playing = true;
    return { state, events };
}

function fly(state: SimState, x: number, height: number, vy = -1) {
    state.x = x;
    state.y = height;
    state.vy = vy;
    state.grounded = false;
    state.airTime = 0.5;
    state.coyote = 0;
    state.rotation = 0;
    state.airRotation = 0;
}

function run(state: SimState, seconds: number, until: () => boolean = () => false) {
    for (let t = 0; t < seconds; t += DT) {
        step(state, DT);
        if (until()) return true;
    }
    return false;
}

function assertStepOrder(events: SimEvent[]) {
    for (let i = 1; i < events.length; i++) {
        if (events[i].t !== events[i - 1].t) continue;
        assert.ok(
            STEP_ORDER.indexOf(events[i].type) >= STEP_ORDER.indexOf(events[i - 1].type),
            `${events[i - 1].type} then ${events[i].type} in one step`
        );
    }
}

function firstRail(level: JourneyLevel | null, predicate: (rail: Rail) => boolean = () => true) {
    for (let act = 1; act < 40; act++) {
        const rail = F.actFeatures(level, act).rails.find(
            (r) => r.route === 'ground' && r.length >= 16 && predicate(r)
        );
        if (rail) return rail;
    }
    throw new Error('no rail');
}

void test('grind: latch from above, joints sing, grace held, cadence hop in the last-joint window', () => {
    const { state, events } = makeRun();
    const rail = firstRail(state.level);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.45 + 0.3);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id, 'latched');
    assert.ok(state.grounded && Math.abs(state.y - (F.railY(rail, state.x) + 0.45)) < 1e-9);
    assert.deepEqual(
        events.slice(0, 2).map((e) => e.type),
        ['grind:start', 'trick']
    );
    assert.equal(events[1].kind, 'grind');
    assert.ok(state.combo.hold === true && comboActive(state.combo), 'rail hold');
    const speed = state.speed;
    run(state, 0.4);
    assert.ok(Math.abs(state.speed - F.railTravelSpeed(speed, rail.slope, 0.4)) < 0.05, 'rail friction, no brake');
    assert.ok(run(state, 6, () => F.inCadenceWindow(rail, state.x, state.speed)));
    const joints = events.filter((e) => e.type === 'grind:joint');
    assert.ok(joints.length >= 2 && joints.every((e, i) => e.index === joints[0].index + i));
    const notes = sink.__sfx.filter(([name]) => name === 'grindJoint');
    assert.equal(notes.length, joints.length);
    assert.ok(notes.every(([, p]) => Number.isInteger(p.noteIndex) && Number.isInteger(p.index)));
    assert.ok(
        state.combo.hold === true && comboActive(state.combo) && comboActive(state.combo),
        'grace frozen on the rail'
    );
    const charge = state.charge;
    jump(state); // what the orchestrator's release() does while grounded
    assert.equal(state.rail, null);
    assert.equal(state.vy, F.railHopVelocity(charge, state.speed));
    const tail = events.slice(-2);
    assert.deepEqual(
        tail.map((e) => [e.type, e.kind ?? e.exit]),
        [
            ['trick', 'cadence'],
            ['grind:end', 'hop'],
        ]
    );
    assert.equal(tail[1].cadence, true);
    assert.equal(state.combo.hold === true && comboActive(state.combo), false, 'cadence releases the hold');
    assert.ok(sink.__sfx.some(([name]) => name === 'cadence'));
    run(state, 3, () => state.grounded);
    assertStepOrder(events);
});

void test('grind: holding charges the hop without braking; short hop outside the window; rail end auto-exit', () => {
    const { state, events } = makeRun('arches-de-lune');
    const rail = firstRail(state.level, (r) => r.length >= 20);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    state.pressed = true;
    state.inputOwner = 'Space';
    run(state, 0.3);
    assert.ok(state.charge > 0.5 && state.rail?.id === rail.id, 'long hold charges on stone');
    jump(state);
    const hop = events.at(-1)!;
    assert.equal(hop.type, 'grind:end');
    assert.equal(hop.cadence, false, 'early hop: no cadence');
    assert.ok(state.vy > F.railHopVelocity(0, state.speed));
    state.pressed = false;
    state.inputOwner = null;
    // Ride a rail to its end without releasing: automatic exit, hold resumed.
    const second = makeRun('arches-de-lune');
    fly(second.state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(second.state, DT);
    assert.ok(run(second.state, 8, () => !second.state.grounded));
    const end = second.events.find((e) => e.type === 'grind:end')!;
    assert.equal(end.exit, 'end');
    assert.ok(Math.abs(end.length - (rail.x1 - (rail.x0 + 1))) < 0.5);
    assert.equal(second.state.coyote, 0, 'a late release is just the automatic exit');
    assert.equal(second.state.combo.hold === true && comboActive(second.state.combo), false);
    assertStepOrder(second.events);
});

void test('grind: a misaligned rider passes through the rail and lands by the usual rules', () => {
    const { state } = makeRun();
    const rail = firstRail(state.level);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6, -3);
    state.rotation = -2.8;
    state.airRotation = 2.8;
    run(state, 2, () => state.grounded);
    assert.equal(state.rail, null);
    assert.ok(state.wipeout > 0, 'resolved on the ground (wipeout at 2.8 rad)');
});

function tap(state: SimState, steps: number) {
    state.pressed = true;
    state.inputOwner = 'Space';
    for (let i = 0; i < steps; i++) step(state, DT);
    state.pressed = false;
    state.inputOwner = null;
    step(state, DT);
}

void test('grab: short tap near upright eases the tap spin back and lands clean; mid-flip taps stay nudges', () => {
    const { state, events } = makeRun();
    const x = 30;
    fly(state, x, terrainHeight(state.level, x) + 8, 6);
    tap(state, 12); // 0.1 s: spun 0.74 rad during the tap
    assert.equal(state.grabs, 1);
    assert.ok(state.grabPose > 0.35);
    run(state, 0.2);
    assert.ok(Math.abs(state.rotation) < 1e-6 && Math.abs(state.airRotation) < 1e-6, 'rotation eased back');
    assert.ok(sink.__sfx.some(([name]) => name === 'grab'));
    assert.ok(run(state, 3, () => state.grounded));
    const landing = events.find((e) => e.type === 'landing')!;
    assert.equal(landing.kind, 'clean');
    assert.equal(landing.tricks, 1);
    const trick = events.find((e) => e.type === 'trick')!;
    assert.equal(trick.kind, 'grab');
    assert.equal(trick.points, 120);
    assert.ok(comboActive(state.combo));
    // Mid-flip: a tap at |angle| >= 0.6 keeps today's behaviour (no grab, spin kept).
    const second = makeRun();
    fly(second.state, x, terrainHeight(second.state.level, x) + 8, 6);
    second.state.rotation = -1;
    second.state.airRotation = 1;
    tap(second.state, 12);
    assert.equal(second.state.grabs, 0);
    assert.ok(second.state.rotation < -1.5, 'the nudge spin stays');
    // A long hold near upright is a flip, not a grab.
    const third = makeRun();
    fly(third.state, x, terrainHeight(third.state.level, x) + 8, 6);
    tap(third.state, 40);
    assert.equal(third.state.grabs, 0);
    assertStepOrder(events);
});

void test('grab: late grab lands difficult (chain lost), never a wipeout', () => {
    const { state, events } = makeRun();
    const x = 30;
    fly(state, x, terrainHeight(state.level, x) + 8, 6);
    tap(state, 10);
    run(state, 3, () => state.grounded); // clean grab opens a chain
    assert.ok(comboActive(state.combo));
    fly(state, 60, terrainHeight(state.level, 60) + 0.9, -1);
    state.airTime = 0.4;
    tap(state, 3);
    assert.ok(state.grabPose > LATE_GRAB_TOLERANCE);
    run(state, 1, () => state.grounded);
    const landing = events.filter((e) => e.type === 'landing').at(-1)!;
    assert.equal(landing.kind, 'difficult');
    assert.equal(state.wipeout, 0);
    assert.equal(events.filter((e) => e.type === 'combo:lost').at(-1)!.cause, 'lateGrab');
    assert.equal(comboActive(state.combo), false);
});

function firstThermal(level: JourneyLevel | null) {
    for (let act = 3; act < 40; act++) {
        const thermal = F.actFeatures(level, act).thermals[0];
        if (thermal) return thermal;
    }
    throw new Error('no thermal');
}

void test('glide: a new press in a column opens the wing, lift is capped, holding glides out, release folds', () => {
    const { state, events } = makeRun('jardins-du-ciel');
    const thermal = firstThermal(state.level);
    fly(state, thermal.x0 + 0.5, thermal.base + 3, -2);
    state.speed = 7.2;
    state.pressed = true;
    state.inputOwner = 'Space';
    step(state, DT);
    assert.equal(state.wing, true);
    assert.equal(events.find((e) => e.type === 'glide:start')!.thermalId, thermal.id);
    let peak = -Infinity;
    run(state, 0.8, () => {
        peak = Math.max(peak, state.vy);
        return false;
    });
    assert.ok(peak > 0 && peak <= F.WING_RISE_MAX + 1e-9, `rises, capped (${peak})`);
    assert.ok(Math.abs(state.rotation) < 1e-9, 'upright under the wing');
    assert.ok(
        run(state, 3, () => state.x > thermal.x1 + 2),
        'forward speed carries the rider out'
    );
    run(state, 0.5);
    assert.ok(state.vy >= -F.WING_SINK_MAX - 1e-9, 'held wing glides outside the column');
    assert.equal(state.wing, true);
    state.pressed = false;
    state.inputOwner = null;
    step(state, DT);
    assert.equal(state.wing, false);
    const end = events.find((e) => e.type === 'glide:end')!;
    assert.ok(end.seconds > 1 && end.distance > 5);
    assert.ok(sink.__sfx.some(([name]) => name === 'glideOpen') && sink.__sfx.some(([name]) => name === 'glideClose'));
    assertStepOrder(events);
});

void test('glide: a press begun outside the column stays a spin; landing with the wing open is soft', () => {
    const { state } = makeRun('jardins-du-ciel');
    const thermal = firstThermal(state.level);
    // High enough that a turn can finish before touchdown (V6: lower presses are dives).
    fly(state, thermal.x0 - 2, thermal.base + 9, 1);
    state.speed = 12;
    state.pressed = true;
    state.inputOwner = 'Space';
    run(state, 0.4);
    assert.equal(state.wing, false, 'held from outside: no wing');
    assert.equal(state.diving, false);
    assert.ok(state.rotation < -1);
    const second = makeRun('jardins-du-ciel');
    fly(second.state, thermal.x0 + 1, thermal.base + 1.2, -3);
    second.state.rotation = -0.4;
    second.state.airRotation = 0.4;
    second.state.pressed = true;
    second.state.inputOwner = 'Space';
    step(second.state, DT);
    assert.equal(second.state.wing, true);
    second.state.vy = -9;
    second.state.y = terrainHeight(second.state.level, second.state.x) + 0.5;
    assert.ok(run(second.state, 1, () => second.state.grounded));
    const landing = second.events.find((e) => e.type === 'landing')!;
    assert.equal(landing.kind, 'ordinary');
    assert.equal(second.state.wipeout, 0);
    assert.equal(second.state.wing, false);
});

void test('releaseInAir: a tap shorter than one fixed step still grabs', () => {
    const { state } = makeRun();
    fly(state, 30, terrainHeight(state.level, 30) + 8, 6);
    state.pressed = true;
    releaseInAir(state);
    assert.equal(state.grabs, 1);
    state.pressed = false;
    step(state, DT);
    assert.equal(state.grabs, 1, 'not evaluated twice');
});

void test('zen: tricks and relic-free landings score nothing and a wipeout loses nothing', () => {
    const { state, events } = makeRun('aube-des-dunes', 'zen');
    fly(state, 30, terrainHeight(state.level, 30) + 8, 6);
    tap(state, 10);
    run(state, 3, () => state.grounded);
    assert.equal(events.find((e) => e.type === 'landing')!.kind, 'clean');
    const trick = events.find((e) => e.type === 'trick')!;
    assert.equal(trick.points, 0);
    assert.equal(comboActive(state.combo), false);
    assert.equal(state.score, 0);
    const speed = 14;
    fly(state, 60, terrainHeight(state.level, 60) + 1, -4);
    state.speed = speed;
    state.rotation = -Math.PI;
    state.airRotation = Math.PI;
    run(state, 1, () => state.grounded);
    assert.ok(state.wipeout > 0);
    assert.ok(state.speed > speed - 0.2, 'no speed loss');
    const rail = firstRail(state.level);
    state.wipeout = 0;
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    assert.equal(comboActive(state.combo), false, 'no chain on stone either');
    assert.equal(state.score, 0);
});

// --- R4 onboarding hints and roll-off balance -------------------------------
const { ONBOARD, ONBOARD_ALL, ONBOARD_TEXT, ONBOARD_RUN_LIMIT, ONBOARD_GRAB_ACT, onboardingMask } =
    await import('../../Scripts/journey/runtime/Simulation.ts');
const hints = () =>
    sink.__feedback
        .filter(([name, message]) => name === 'announce' && (Object.values(ONBOARD_TEXT) as string[]).includes(message))
        .map(([, message]) => message);

function ground(state: SimState, x: number, speed: number) {
    Object.assign(state, {
        x,
        y: terrainHeight(state.level, x) + 0.45,
        vy: 0,
        grounded: true,
        route: 'ground',
        speed,
        rotation: 0,
        airRotation: 0,
        rail: null,
        wing: false,
    });
}

void test('onboarding: hint texts are short words (no numbers) and the save/mode mask is pure', () => {
    for (const text of Object.values(ONBOARD_TEXT)) {
        assert.doesNotMatch(text, /\d/, text);
        assert.ok(text.length <= 40, text);
    }
    assert.equal(onboardingMask(null, 'libre'), 0);
    assert.equal(onboardingMask({ stats: { runs: 2, trickKinds: ['grind', 'flip'] } }, 'libre'), ONBOARD.rail);
    assert.equal(
        onboardingMask({ stats: { runs: 2, trickKinds: ['cadence', 'grab'] } }, 'voyage'),
        ONBOARD.cadence | ONBOARD.grab
    );
    assert.equal(onboardingMask({ stats: { runs: 0, trickKinds: [] } }, 'zen'), 0, 'first run: Zen teaches too');
    assert.equal(onboardingMask({ stats: { runs: 1, trickKinds: [] } }, 'zen'), ONBOARD_ALL, 'Zen: first run only');
    assert.equal(onboardingMask({ stats: { runs: ONBOARD_RUN_LIMIT, trickKinds: [] } }, 'libre'), ONBOARD_ALL);
    assert.equal(onboardingMask({ stats: { runs: 'x', trickKinds: 'grind' } }, 'libre'), 0, 'tolerant of odd saves');
});

void test('onboarding: a rail is telegraphed once, ahead, on its route; the cadence follows the first latch', () => {
    const { state } = makeRun();
    const rail = firstRail(state.level, (r) => r.x0 % ACT_LENGTH > SKYWAY_START + 20);
    // Still before the fork: a lower rail under the deck is not announced yet.
    ground(state, Math.floor(rail.x0 / ACT_LENGTH) * ACT_LENGTH + SKYWAY_START - 2, 20);
    step(state, DT);
    assert.deepEqual(hints(), []);
    // On the deck, the lower rail is not the rider's route.
    ground(state, rail.x0 - 15, 10);
    state.route = 'skyway';
    step(state, DT);
    assert.deepEqual(hints(), []);
    // Busy notice line (a landing result holds it): the hint waits, nothing is lost.
    ground(state, rail.x0 - 15, 10);
    sink.__noticeBusy = true;
    step(state, DT);
    sink.__noticeBusy = false;
    assert.deepEqual(hints(), []);
    assert.equal(state.onboard & ONBOARD.rail, 0);
    step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_TEXT.rail]);
    run(state, 0.3);
    assert.deepEqual(hints(), [ONBOARD_TEXT.rail], 'once');
    // First latch: the cadence hint (time left to read it), then never again.
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    assert.deepEqual(hints(), [ONBOARD_TEXT.rail, ONBOARD_TEXT.cadence]);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(hints().length, 2);
});

void test('onboarding: grab hint on a take-off from act 2, one new verb per act; thermal then wing hold', () => {
    const { state } = makeRun('jardins-du-ciel');
    ground(state, ACT_LENGTH + 30, 11);
    jump(state);
    assert.deepEqual(hints(), [], 'act 1: no grab hint yet');
    const x = ONBOARD_GRAB_ACT * ACT_LENGTH + 30;
    state.onboardAct = ONBOARD_GRAB_ACT; // this act already introduced a verb
    ground(state, x, 11);
    jump(state);
    assert.deepEqual(hints(), []);
    state.onboardAct = -1;
    ground(state, x, 11);
    jump(state);
    assert.deepEqual(hints(), [ONBOARD_TEXT.grab]);
    // Thermal: telegraphed ahead in a later act, then the wing hold on opening.
    const thermal = firstThermal(state.level);
    assert.ok(Math.floor(thermal.x0 / ACT_LENGTH) > ONBOARD_GRAB_ACT);
    ground(state, thermal.x0 - 10, 11);
    step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_TEXT.grab, ONBOARD_TEXT.thermal]);
    fly(state, thermal.x0 + 0.5, thermal.base + 3, -2);
    state.pressed = true;
    state.inputOwner = 'Space';
    step(state, DT);
    assert.equal(state.wing, true);
    assert.deepEqual(hints(), [ONBOARD_TEXT.grab, ONBOARD_TEXT.thermal, ONBOARD_TEXT.wing]);
    state.pressed = false;
    state.inputOwner = null;
    // Nothing repeats for the rest of the run.
    ground(state, x + ACT_LENGTH * 3, 11);
    jump(state);
    run(state, 2);
    assert.equal(hints().length, 3);
});

void test('onboarding: a known trick or a later Zen run shows nothing; doing it first silences its hint', () => {
    const quiet = (mode: RunMode) => {
        sink.__sfx = [];
        sink.__feedback = [];
        const state = createState() as SimState;
        state.level = levels['aube-des-dunes'];
        state.mode = mode;
        state.metaBridge = {
            model: { save: { stats: { runs: 1, trickKinds: ['grind', 'grab'] } } },
        } as unknown as SimState['metaBridge'];
        resetPlayer(state);
        state.playing = true;
        return state;
    };
    const libre = quiet('libre');
    const rail = firstRail(libre.level, (r) => r.x0 % ACT_LENGTH > SKYWAY_START + 20);
    ground(libre, rail.x0 - 15, 10);
    step(libre, DT);
    ground(libre, ONBOARD_GRAB_ACT * ACT_LENGTH + 30, 11);
    jump(libre);
    assert.deepEqual(hints(), [], 'rail and grab already known from the save');
    const zen = quiet('zen');
    assert.equal(zen.onboard, ONBOARD_ALL);
    // A grab made before its hint marks it learned.
    const { state } = makeRun();
    fly(state, 30, terrainHeight(state.level, 30) + 8, 6);
    tap(state, 10);
    assert.ok(state.onboard & ONBOARD.grab);
    ground(state, ONBOARD_GRAB_ACT * ACT_LENGTH + 30, 11);
    jump(state);
    assert.deepEqual(hints(), []);
});

void test('balance: rolling off a rail end onto the next rail is support, not a grind trick', () => {
    let checked = 0;
    for (const id of IDS) {
        for (let act = 5; act <= 40 && checked < 3; act++) {
            const rails = F.actFeatures(levels[id], act).rails;
            for (let i = 0; i + 1 < rails.length; i++) {
                const [a, b] = [rails[i], rails[i + 1]];
                if (a.route !== 'ground' || b.route !== 'ground' || b.x0 - a.x1 > 8) continue;
                const { state, events } = makeRun(id);
                fly(state, a.x0 + 1, F.railY(a, a.x0 + 1) + 0.6);
                state.speed = 12;
                step(state, DT);
                assert.equal(state.rail?.id, a.id);
                if (!run(state, 6, () => state.rail?.id === b.id)) continue;
                checked++;
                const grinds = events.filter((e) => e.type === 'trick' && e.kind === 'grind');
                assert.equal(grinds.length, 1, 'only the air entry of rail A is a trick');
                const start = events.filter((e) => e.type === 'grind:start').at(-1)!;
                assert.equal(start.railId, b.id);
                assert.equal(start.fromAir, false);
                assert.ok(state.combo.hold === true && comboActive(state.combo), 'the chain is held on rail B');
                assertStepOrder(events);
            }
        }
    }
    assert.ok(checked >= 1, 'a phrase pair where the roll-off reaches rail B');
});

// --- Horizons 3.0 Flow V1: pump, crest release, airtime, fork (real step()) ---
// Every test drives runtime/Simulation.js step()/jump() exactly as the
// orchestrator does (press = state.pressed, release while grounded = jump()).
// The rhythm bot below only *decides when* to release (a planning heuristic);
// all motion comes from the runtime.
const W = await import('../../Scripts/journey/WorldSequence.ts');
const { crestWindow, AIR_SPIN_RATE, AIR_SPIN_DELAY } = await import('../../Scripts/journey/runtime/Simulation.ts');

function hold(state: SimState) {
    state.pressed = true;
    state.inputOwner = 'Space';
}
function letGo(state: SimState) {
    state.pressed = false;
    state.inputOwner = null;
    state.charge = 0;
}
// What Journey.razor.js release() does on a grounded (or coyote) release.
function release(state: SimState) {
    if (state.grounded || state.coyote > 0) jump(state);
    letGo(state);
}
// First x in [from, to) where the ground slope stays past `sign × threshold` for `span` u.
function findSlope(
    level: JourneyLevel | null,
    from: number,
    to: number,
    accepts: (slope: number) => boolean,
    span = 4
) {
    for (let x = from; x < to; x += 0.25) {
        let ok = true;
        for (let d = 0; d <= span && ok; d += 0.5) ok = accepts(terrainSlope(level, x + d));
        if (ok) return x;
    }
    throw new Error('no such slope');
}

void test('flow: holding dives — faster down a real descent, a little slower up a climb, flag set, never on a rail', () => {
    for (const id of IDS) {
        const level = levels[id];
        // V6: past the Libre « élan du calme » (Simulation.CALM_ELAN.until), pure pump physics.
        const down = findSlope(level, 490, 710, (s: number) => s < -0.2);
        const up = findSlope(level, 490, 710, (s: number) => s > 0.15);
        const ride = (x: number, pressed: boolean, seconds: number) => {
            const { state } = makeRun(id);
            ground(state, x, 14);
            state.onboard = 127; // no hints
            if (pressed) hold(state);
            let pumping = true;
            for (let t = 0; t < seconds; t += DT) {
                step(state, DT);
                if (pressed) pumping &&= state.pumping;
            }
            return { speed: state.speed, pumping, flag: state.pumping };
        };
        const pumped = ride(down, true, 0.25),
            coasting = ride(down, false, 0.25);
        assert.ok(pumped.pumping && !coasting.flag, `${id}: state.pumping follows the held press`);
        assert.ok(
            pumped.speed > coasting.speed + 0.25 * 0.2 * W.FLOW.pumpDown * 0.9,
            `${id}: dive gain ${(pumped.speed - coasting.speed).toFixed(3)}`
        );
        const climbHeld = ride(up, true, 0.2),
            climbFree = ride(up, false, 0.2);
        const cost = climbFree.speed - climbHeld.speed;
        assert.ok(cost > 0 && cost < pumped.speed - coasting.speed, `${id}: climb cost ${cost.toFixed(3)} is small`);
    }
    // On a rail, holding keeps its meaning: it charges the hop, no pump, no brake.
    const { state } = makeRun();
    const rail = firstRail(state.level);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    hold(state);
    const speed = state.speed;
    run(state, 0.3);
    assert.equal(state.pumping, false);
    assert.ok(state.charge > 0.4, `hop charge ${state.charge}`);
    assert.ok(
        Math.abs(state.speed - F.railTravelSpeed(speed, rail.slope, 0.3)) < 0.05,
        'rail speed unchanged by the hold'
    );
    const charge = state.charge,
        railSpeed = state.speed;
    release(state);
    assert.equal(state.rail, null);
    assert.ok(Math.abs(state.vy - F.railHopVelocity(charge, railSpeed)) < 1e-9, 'the rail hop is unchanged');
});

void test('flow: a release in the crest window is perfect and carries the up-face; early releases are not', () => {
    const level = levels['aube-des-dunes'];
    let perfects = 0,
        early = 0;
    for (let lap = 1; lap <= 3; lap++) {
        // Ride held up to each crest of the lap, releasing on the window's first step.
        for (let x0 = lap * level.length + 10; x0 < (lap + 1) * level.length - 30; x0 += 22) {
            const { state } = makeRun();
            ground(state, x0, 16);
            state.onboard = 127;
            hold(state);
            if (!run(state, 3, () => state.grounded && !state.rail && state.holdTime > 0.3 && crestWindow(state)))
                continue;
            if (state.route !== 'ground') continue;
            const speed = state.speed,
                charge = state.charge,
                x = state.x;
            const slope = terrainSlope(level, x);
            const plain = W.launchVelocity(
                speed,
                slope,
                charge,
                W.launchAheadSlope((at) => terrainSlope(level, at), x, W.launchSpeed(speed, charge))
            );
            release(state);
            assert.equal(state.lastLaunch.perfect, true);
            assert.equal(state.lastLaunch.x, x);
            assert.ok(
                state.vy >= plain + W.PERFECT_LIFT - 1e-9 || state.vy >= W.LAUNCH_VY_MAX - 1e-9,
                `perfect lift ${state.vy} vs ${plain}`
            );
            assert.ok(state.speed > W.launchSpeed(speed, charge) || state.speed === W.SPEED_CAP);
            perfects++;
        }
        // Mid-climb release: not a crest.
        const climb = findSlope(level, lap * level.length + 20, (lap + 1) * level.length, (s: number) => s > 0.15, 1);
        const { state } = makeRun();
        ground(state, climb, 14);
        state.onboard = 127;
        hold(state);
        step(state, DT);
        if (!crestWindow(state)) {
            release(state);
            assert.equal(state.lastLaunch.perfect, false);
            early++;
        }
    }
    assert.ok(perfects >= 6 && early >= 2, `${perfects} perfect / ${early} early releases checked`);
});

void test('flow: at the cap a perfect charged release hangs long enough for a triple flip and lands honestly', () => {
    const tripleAir = AIR_SPIN_DELAY + (3 * Math.PI * 2 - 0.5) / AIR_SPIN_RATE;
    let best = 0,
        flights = 0;
    for (const id of ['aube-des-dunes', 'les-falaises-roses', 'arches-de-lune']) {
        const level = levels[id];
        for (let x0 = 250; x0 < 250 + level.length; x0 += 11) {
            const { state } = makeRun(id);
            ground(state, x0, W.SPEED_CAP);
            state.onboard = 127;
            hold(state);
            if (
                !run(
                    state,
                    2,
                    () => state.grounded && state.route === 'ground' && state.holdTime > 0.6 && crestWindow(state)
                )
            )
                continue;
            release(state);
            assert.ok(state.lastLaunch.perfect);
            let penetration = 0;
            run(state, 8, () => {
                if (!state.grounded)
                    penetration = Math.max(penetration, terrainHeight(level, state.x) + 0.45 - state.y);
                assert.ok(state.speed <= W.SPEED_CAP + 1e-9);
                return state.grounded;
            });
            assert.ok(state.grounded, 'lands');
            assert.ok(penetration <= 1e-9, `${id} ${x0}: ${penetration} inside the ground`);
            best = Math.max(best, state.lastLaunch.t >= 0 ? state.runSeconds - state.lastLaunch.t : 0);
            flights++;
        }
    }
    assert.ok(flights >= 10, `${flights} crest launches at the cap`);
    assert.ok(best >= 3 && best >= tripleAir, `best air ${best.toFixed(2)} s (triple needs ${tripleAir.toFixed(2)} s)`);
    assert.ok(best <= 5, `air stays bounded (${best.toFixed(2)} s)`);
});

// Planning heuristic only: would a (perfect) release here touch down on a
// down-face? Ballistic with the runtime's own airGravity / launch rules.
function landsOnDownFace(level: JourneyLevel, state: SimState) {
    const x0 = state.x,
        slope = terrainSlope(level, x0),
        slopeAt = (at: number) => terrainSlope(level, at);
    const launch = W.launchSpeed(state.speed, state.charge);
    let v = Math.min(W.SPEED_CAP, launch + W.PERFECT_SPEED);
    const face = Math.max(
        0,
        slope,
        slopeAt(x0 - (state.speed * W.FACE_LOOKBACK) / 2),
        slopeAt(x0 - state.speed * W.FACE_LOOKBACK)
    );
    let vy = W.launchVelocity(state.speed, slope, state.charge, W.launchAheadSlope(slopeAt, x0, launch), face, true);
    let x = x0,
        y = state.y;
    for (let i = 0; i < 1200; i++) {
        v = W.nextTravelSpeed(v, 0, false, DT);
        vy -= W.airGravity(v) * DT;
        x += v * DT;
        y += vy * DT;
        if (i > 3 && y <= terrainHeight(level, x) + 0.45) break;
    }
    return slopeAt(x) < -0.04;
}

function rhythmRun(id: string, policy: string, seconds = 120, mode: RunMode = 'libre') {
    const level = levels[id];
    const { state } = makeRun(id, mode);
    state.onboard = 127;
    let maxAir = 0,
        maxSpeed = 0,
        sum = 0,
        steps = 0,
        perfect = 0,
        jumps = 0;
    for (let t = 0; t < seconds; t += DT) {
        if (policy !== 'passive') {
            if (state.grounded && !state.rail) {
                if (!state.pressed) hold(state);
                else if (
                    policy === 'rhythm' &&
                    state.holdTime > 0.1 &&
                    crestWindow(state) &&
                    (state.route !== 'ground' || landsOnDownFace(level, state))
                ) {
                    release(state);
                    jumps++;
                    if (state.lastLaunch.perfect) perfect++;
                }
            } else if (!state.grounded && policy === 'rhythm') {
                letGo(state);
            }
        }
        const airborne = !state.grounded,
            air = state.airTime;
        step(state, DT);
        if (airborne && state.grounded) maxAir = Math.max(maxAir, air);
        assert.ok(state.speed <= W.speedCap(W.travelProfile(mode)) + 1e-9, `cap respected (${state.speed})`);
        assert.ok(state.speed >= W.travelProfile(mode).floor - 1e-9);
        maxSpeed = Math.max(maxSpeed, state.speed);
        sum += state.speed;
        steps++;
    }
    return { maxAir, maxSpeed, average: sum / steps, perfect, jumps };
}

void test('flow: an ideal rhythm builds speed to the cap and 3 s+ airs; diving alone is slower, passive slowest', () => {
    const rhythm = rhythmRun('aube-des-dunes', 'rhythm');
    const diving = rhythmRun('aube-des-dunes', 'hold');
    const passive = rhythmRun('aube-des-dunes', 'passive');
    assert.ok(rhythm.maxAir >= 3, `max air ${rhythm.maxAir.toFixed(2)} s`);
    assert.ok(rhythm.maxSpeed >= W.SPEED_CAP - 1, `peak ${rhythm.maxSpeed.toFixed(1)}`);
    assert.ok(rhythm.jumps >= 20 && rhythm.perfect === rhythm.jumps);
    // V6 (ISS-042): with the climb tax gone (FLOW.pumpUp 1), diving everywhere
    // on this hazard-free authored loop is close to the rhythm; the skill gap
    // lives on real Libre terrain (hazards, perfect launches, tricks, Flow):
    // journey-storm « V6 speeds » asserts it with the seeded bots.
    assert.ok(
        rhythm.average > diving.average,
        `rhythm ${rhythm.average.toFixed(1)} vs diving ${diving.average.toFixed(1)}`
    );
    assert.ok(
        diving.average > passive.average + 3,
        `diving ${diving.average.toFixed(1)} vs passive ${passive.average.toFixed(1)}`
    );
    assert.ok(passive.average < 12, `a passive ride genuinely feels slow (${passive.average.toFixed(1)})`);
    // Zen: same gesture, lower cap, never under its gentle 7.2 floor (checked each step).
    const zen = rhythmRun('aube-des-dunes', 'rhythm', 60, 'zen');
    assert.ok(zen.maxSpeed <= W.ZEN_FLOW.cap + 1e-9 && zen.average > passive.average);
});

void test('flow: the fork — diving onto the ramp takes the skyway; only a jump before it keeps the lower line', () => {
    for (const id of IDS) {
        const base = ACT_LENGTH + SKYWAY_START;
        for (const speed of [9, 16, 28]) {
            // Held (diving) through the entrance: the ramp carries the rider up.
            const dive = makeRun(id).state;
            dive.onboard = 127;
            ground(dive, base - 3, speed);
            hold(dive);
            run(dive, 1.2);
            assert.equal(dive.route, 'skyway', `${id} at ${speed}: holding onto the ramp takes the skyway`);
            // Rolling in without input: unchanged.
            const roll = makeRun(id).state;
            roll.onboard = 127;
            ground(roll, base - 3, speed);
            run(roll, 1.2);
            assert.equal(roll.route, 'skyway');
            // A tap jump just before the ramp keeps the lower line, even if the rider dives again after
            // landing. (A very fast jump may still clear the ramp and land on the visible deck: unchanged.)
            if (speed > 16) continue;
            const hop = makeRun(id).state;
            hop.onboard = 127;
            ground(hop, base - Math.max(4, speed * 0.35), speed);
            hold(hop);
            step(hop, DT);
            release(hop);
            assert.equal(hop.skipSkywayRamp, true);
            run(hop, 3, () => {
                if (hop.grounded && !hop.pressed) hold(hop);
                return hop.grounded && hop.x > base + W.SKYWAY_RAMP + 2;
            });
            assert.equal(hop.route, 'ground', `${id} at ${speed}: the jump kept the lower line`);
        }
    }
});

void test('flow: Zen stays gentle — no climb cost, no landing loss; Libre loses on an up-face landing', () => {
    const level = levels['aube-des-dunes'];
    const up = findSlope(level, 250, 470, (s: number) => s > 0.2, 2);
    const land = (mode: RunMode) => {
        const { state } = makeRun('aube-des-dunes', mode);
        state.onboard = 127;
        fly(state, up, terrainHeight(level, up) + 0.6, -10);
        state.airTime = 0.1;
        state.speed = 18;
        run(state, 0.2, () => state.grounded);
        return state;
    };
    const libre = land('libre'),
        zen = land('zen');
    assert.ok(libre.grounded && zen.grounded);
    assert.ok(libre.lastLandingBoost < 0, `Libre up-face landing ${libre.lastLandingBoost}`);
    assert.ok(zen.lastLandingBoost >= 0, 'Zen never loses speed on landing');
    // Held on a climb in Zen: never slower than the passive ride.
    const climb = (pressed: boolean) => {
        const { state } = makeRun('aube-des-dunes', 'zen');
        state.onboard = 127;
        ground(state, up, 14);
        if (pressed) hold(state);
        run(state, 0.25);
        return state.speed;
    };
    assert.ok(climb(true) >= climb(false) - 1e-9);
});

void test('flow: onboarding teaches the dive on the first descent of act 0, then the crest release (words only)', () => {
    for (const text of [ONBOARD_TEXT.pump, ONBOARD_TEXT.crest]) {
        assert.doesNotMatch(text, /\d/);
        assert.ok(text.length <= 40, text);
    }
    const { state } = makeRun();
    const down = findSlope(state.level, 20, 200, (s: number) => s < -0.2, 1);
    ground(state, down, 12);
    step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_TEXT.pump]);
    const up = findSlope(state.level, down, 230, (s: number) => s > 0.15, 1);
    ground(state, up, 12);
    hold(state);
    run(state, 0.1);
    assert.deepEqual(hints(), [ONBOARD_TEXT.pump, ONBOARD_TEXT.crest]);
    // Past act 0 they are never shown mid-run.
    const later = makeRun().state;
    ground(later, ACT_LENGTH + findSlope(later.level, 20, 200, (s: number) => s < -0.2, 1), 12);
    run(later, 0.2);
    assert.deepEqual(
        hints().filter((h) => h === ONBOARD_TEXT.pump || h === ONBOARD_TEXT.crest),
        []
    );
});
