// Horizons 3.0 « Flow » V3 — the Flow gauge / mode (pure FlowMode.js rules)
// and the extended one-button trick grammar, both driven through the real
// runtime step() / jump() / releaseInAir() (tests/journey-bots.ts harness):
// spin direction by phase, « saisie tendue », the « saisi » bonus, style links,
// Flow effects per mode (cap bonus, score ×2 in Libre only, magnet), Flow events
// in STEP_ORDER, and Zen without any Flow.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeRun as makeBotRun, ride, Sim, T, W, DT } from './journey-bots.ts';
import type { BotState, RecordedEvent } from './journey-bots.ts';
import type { RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { SimExtra } from '../../Scripts/journey/runtime/Simulation.ts';

const F = await import('../../Scripts/journey/FlowMode.ts');
const { STEP_ORDER, EVENT_CONTRACT } = await import('../../Scripts/journey/meta/Events.ts');
const { comboActive, STYLE } = await import('../../Scripts/journey/Combo.ts');
const { createFlow, flowGain, flowBreak, flowTick, flowCapBonus, flowRules, FLOW_MODE, FLOW_GAIN, FLOW_RULES } = F;

type Run = BotState & Pick<SimExtra, 'stretchGrabs' | 'pressGround' | 'trickCallout'>;
const makeRun = (...args: Parameters<typeof makeBotRun>) => makeBotRun(...args) as Run;
const notices = () => (globalThis as unknown as { __notices: string[] }).__notices;

const TAU = Math.PI * 2;
const FOOT = 0.45;
const X0 = 180; // authored intro (act 0) past its fork (62–174): no hazards, no deck overhead

function assertStepOrder(events: RecordedEvent[]) {
    for (let i = 1; i < events.length; i++) {
        if (events[i][1].t !== events[i - 1][1].t) continue;
        assert.ok(
            STEP_ORDER.indexOf(events[i][0]) >= STEP_ORDER.indexOf(events[i - 1][0]),
            `${events[i - 1][0]} then ${events[i][0]} in one step`
        );
    }
}

// Airborne at x, `height` above the ground, with vy and a finished spin.
function air(
    state: Run,
    x: number,
    height: number,
    vy: number,
    { turns = 0, dir = -1, airTime = 1 }: { turns?: number; dir?: number; airTime?: number } = {}
) {
    Object.assign(state, {
        x,
        y: T.terrainHeight(state.level, x) + FOOT + height,
        vy,
        grounded: false,
        coyote: 0,
        airTime,
        rotation: dir * turns * TAU,
        airRotation: turns * TAU,
        spinDir: turns ? dir : 0,
        route: 'ground',
        wipeout: 0,
        pressed: false,
        holdTime: 0,
        speed: 12,
    });
}

function land(state: Run, seconds = 4) {
    for (let t = 0; t < seconds && !state.grounded; t += DT) Sim.step(state, DT);
    assert.ok(state.grounded, 'landed');
}

function press(state: Run) {
    state.pressed = true;
    state.inputOwner = 'Space';
}
function unpress(state: Run) {
    if (!state.grounded && state.coyote <= 0) Sim.releaseInAir(state);
    state.pressed = false;
    state.inputOwner = null;
}

// Flow started through the gauge on the next step (grounded, in the intro).
function startFlow(state: Run) {
    flowGain(state.flow!, 1);
    Sim.step(state, DT);
    assert.equal(state.flow!.active, true);
}

const tricksOf = (state: Run) => state.recorded.filter(([type]) => type === 'trick').map(([, p]) => p);

// ------------------------------------------------------------------ pure rules
void test('Flow gauge: fills from gains, decays after a pause, drops on a hard landing, collapses on a wipeout', () => {
    const flow = createFlow();
    assert.equal(flowGain(flow, FLOW_GAIN.flip), 0);
    assert.equal(flow.gauge, FLOW_GAIN.flip);
    // No decay during decayDelay, then FLOW_MODE.decay per second.
    for (let t = 0; t < FLOW_MODE.decayDelay - 0.05; t += DT) flowTick(flow, DT, 0);
    assert.equal(flow.gauge, FLOW_GAIN.flip);
    for (let t = 0; t < 1; t += DT) flowTick(flow, DT, 0);
    assert.ok(Math.abs(flow.gauge - (FLOW_GAIN.flip - FLOW_MODE.decay * (1.05 - DT))) < 0.004, `gauge ${flow.gauge}`);
    flowGain(flow, 0.5);
    const before = flow.gauge;
    assert.equal(flowBreak(flow, 'difficult'), false);
    assert.ok(Math.abs(flow.gauge - (before - FLOW_MODE.difficultDrop)) < 1e-9);
    const kept = flow.gauge;
    flowBreak(flow, 'wipeout');
    assert.ok(Math.abs(flow.gauge - kept * FLOW_MODE.wipeoutKeep) < 1e-9);
    assert.equal(flow.active, false);
});

void test('Flow mode: starts full or at ×4 (once per chain), lasts, extends with tricks up to maxTime, deepens, ends', () => {
    const flow = createFlow();
    flowGain(flow, 1);
    assert.equal(flowTick(flow, DT, 0), 'start');
    assert.equal(flow.trigger, 'gauge');
    assert.equal(flow.level, 1);
    assert.equal(flow.count, 1);
    assert.equal(flow.timeLeft, FLOW_MODE.duration);
    // A trick while active extends it (gain × extendPerGauge s), never past maxTime.
    const added = flowGain(flow, FLOW_GAIN.flip);
    assert.ok(Math.abs(added - FLOW_GAIN.flip * FLOW_MODE.extendPerGauge) < 1e-9);
    for (let i = 0; i < 40; i++) flowGain(flow, FLOW_GAIN.flip);
    assert.equal(flow.timeLeft, FLOW_MODE.maxTime);
    assert.equal(flow.level, FLOW_MODE.maxLevel, 'chaining deepens the Flow');
    let edge = null,
        seconds = 0;
    while (edge !== 'end' && seconds < 30) {
        edge = flowTick(flow, DT, 0);
        seconds += DT;
    }
    assert.equal(edge, 'end');
    assert.ok(Math.abs(seconds - FLOW_MODE.maxTime) < 0.02);
    assert.equal(flow.gauge, 0);
    assert.equal(flow.best, flow.seconds);
    // The ×4 trigger: once per chain, re-armed only when the multiplier falls under it.
    const combo = createFlow();
    assert.equal(flowTick(combo, DT, 4), 'start');
    assert.equal(combo.trigger, 'combo');
    for (let t = 0; t < FLOW_MODE.duration + 0.1; t += DT) flowTick(combo, DT, 5);
    assert.equal(combo.active, false);
    for (let t = 0; t < 1; t += DT) assert.equal(flowTick(combo, DT, 5), null, 'the same ×5 chain cannot re-enter');
    flowTick(combo, DT, 0);
    assert.equal(flowTick(combo, DT, 4), 'start', 'a new ×4 chain can');
    // A wipeout ends it at once; a difficult landing costs time.
    flowGain(combo, 0.2);
    const left = combo.timeLeft;
    flowBreak(combo, 'difficult');
    assert.ok(Math.abs(combo.timeLeft - (left - FLOW_MODE.difficultCost)) < 1e-9);
    assert.equal(flowBreak(combo, 'wipeout'), true);
    assert.equal(combo.active, false);
    assert.equal(combo.gauge, 0);
});

void test('Flow rules per mode: Libre ×2 and +8 u/s (+2 per level); Voyage speed only; Zen none', () => {
    assert.deepEqual([FLOW_RULES.libre.score, FLOW_RULES.voyage.score], [2, 1]);
    const flow = createFlow();
    assert.equal(flowCapBonus(flow, flowRules('libre')), 0, 'idle: no bonus');
    flowGain(flow, 1);
    flowTick(flow, DT, 0);
    assert.equal(flowCapBonus(flow, flowRules('libre')), 8);
    assert.equal(flowCapBonus(flow, flowRules('voyage')), 4);
    flow.level = 3;
    assert.equal(flowCapBonus(flow, flowRules('libre')), 12);
    const zen = createFlow(false);
    flowGain(zen, 1);
    assert.equal(zen.gauge, 0);
    assert.equal(flowTick(zen, DT, 5), null);
    assert.equal(flowRules('zen').enabled, false);
    // Event contract.
    for (const type of ['flow:start', 'flow:end'])
        assert.ok((EVENT_CONTRACT as Record<string, unknown>)[type] && STEP_ORDER.includes(type), type);
});

// ------------------------------------------------------ trick grammar (runtime)
void test('one-button spin direction: a spin started rising turns forward, one started after the apex backward (locked per air)', () => {
    const rising = makeRun('aube-des-dunes', 3);
    air(rising, X0, 6, 8, { airTime: 0.3 });
    press(rising);
    for (let i = 0; i < 12; i++) Sim.step(rising, DT);
    assert.equal(rising.spinDir, -1);
    assert.ok(rising.rotation < -0.5, `front: rotation ${rising.rotation}`);
    // Crossing the apex while holding keeps the direction.
    rising.vy = -3;
    Sim.step(rising, DT);
    assert.equal(rising.spinDir, -1);

    const falling = makeRun('aube-des-dunes', 3);
    air(falling, X0, 22, -0.5, { airTime: 0.9 });
    press(falling);
    Sim.step(falling, DT);
    assert.equal(falling.spinDir, 1);
    for (let t = 0; t < 2 && falling.airRotation < TAU - 0.3; t += DT) Sim.step(falling, DT);
    assert.ok(falling.rotation > TAU - 0.4, `back: rotation ${falling.rotation}`);
    unpress(falling);
    land(falling);
    const [flip] = tricksOf(falling);
    assert.equal(flip.kind, 'flip', 'missions still count a flip');
    assert.equal(flip.turns, 1);
    assert.equal(flip.direction, 'back');
    assert.equal(flip.name, 'Salto arrière');
    assert.equal(flip.points, 275);
    assert.match(notices().at(-1) ?? '', /SALTO ARRIÈRE/);
    assert.equal(falling.trickCallout.text!.startsWith('SALTO ARRIÈRE'), true);
    // Flow V4: in Libre the three mastery bits belong to the run challenges (meta/Challenges.js).
    assert.equal(falling.challenges?.length, 3, 'Libre draws three run challenges');
});

void test('grabs: a tap at the apex is a « saisie tendue » (longer pose); a tap that was the first spin never locks the direction', () => {
    const apex = makeRun('aube-des-dunes', 3);
    air(apex, X0, 9, 1, { airTime: 0.5 });
    press(apex);
    Sim.step(apex, DT);
    unpress(apex);
    assert.equal(apex.grabs, 1);
    assert.equal(apex.stretchGrabs, 1);
    assert.equal(apex.grabPose, Sim.GRAB_POSE_STRETCH);
    assert.equal(apex.spinDir, 0, 'a grab tap does not lock the spin');
    land(apex);
    const [grab] = tricksOf(apex);
    assert.equal(grab.kind, 'grab');
    assert.equal(grab.variant, 'stretch');
    assert.equal(grab.name, 'Saisie tendue');
    assert.equal(grab.points, 180);

    // Rising tap (a plain grab, 2 steps of spin rewound), then a hold after the apex: back flip.
    const mixed = makeRun('aube-des-dunes', 3);
    air(mixed, X0, 20, 9, { airTime: 0.3 });
    press(mixed);
    Sim.step(mixed, DT);
    Sim.step(mixed, DT);
    assert.equal(mixed.spinDir, -1);
    unpress(mixed);
    assert.equal(mixed.grabs, 1);
    assert.equal(mixed.stretchGrabs, 0);
    assert.equal(mixed.spinDir, 0);
    while (mixed.vy > 0) Sim.step(mixed, DT);
    for (let i = 0; i < 60; i++) Sim.step(mixed, DT); // let the grab pose end
    press(mixed);
    for (let t = 0; t < 2 && mixed.airRotation < TAU - 0.3; t += DT) Sim.step(mixed, DT);
    assert.equal(mixed.spinDir, 1);
    unpress(mixed);
    land(mixed);
    const tricks = tricksOf(mixed);
    assert.deepEqual(
        tricks.map((p) => [p.kind, p.direction ?? null]),
        [
            ['flip', 'back'],
            ['grab', null],
        ]
    );
    assert.equal(tricks[0].name, 'Salto arrière saisi');
    // Flip 275 + grab 120 + « saisi » bonus 200 at stake (+ a boost style link if it landed on a down-face).
    assert.equal(mixed.combo.pending, 275 + 120 + 200 + mixed.combo.style * STYLE.boost.points);
    assert.match(mixed.trickCallout.text!, /^SALTO ARRIÈRE SAISI/);
});

void test('style links: a down-face landing boost supports a live chain; a clean landing feeds the gauge and pushes the storm', () => {
    const state = makeRun('aube-des-dunes', 3);
    // A descent in the intro for the boost.
    let x = 30;
    while (T.terrainSlope(state.level, x) > -0.15 && x < 230) x += 0.5;
    assert.ok(x < 230, 'a down-face in the intro');
    air(state, x, 0.3, -12, { turns: 1 });
    const gapBefore = state.storm!.gap;
    land(state);
    assert.ok(state.lastLandingBoost >= 0.5, `boost ${state.lastLandingBoost}`);
    assert.ok(comboActive(state.combo));
    assert.equal(state.combo.style, 1, 'the boost is a style link');
    assert.equal(state.combo.pending, 250 + STYLE.boost.points);
    assert.ok(
        Math.abs(state.flow!.gauge - (FLOW_GAIN.flip + FLOW_GAIN.clean + FLOW_GAIN.boost)) < 1e-9,
        `gauge ${state.flow!.gauge}`
    );
    assert.ok(state.storm!.gap > gapBefore, 'pushed back');
    assert.equal(state.runStats!.tricks, 1);
    assert.equal(state.runStats!.bestTrick!.name, 'Salto');
});

void test('Flow effects on the real step: Libre doubles trick points and raises the cap; Voyage keeps the speed only; Zen has no Flow', () => {
    const pointsOf = (mode: RunMode, flow: boolean) => {
        const state = makeRun('aube-des-dunes', 3, mode);
        if (flow) startFlow(state);
        air(state, X0, 0.3, -2, { turns: 2 });
        land(state);
        return { points: tricksOf(state)[0].points, bonus: state.speedCapBonus, state };
    };
    const calm = pointsOf('libre', false),
        flowing = pointsOf('libre', true);
    assert.equal(calm.points, 650);
    assert.equal(flowing.points, 1300, 'Flow ×2 in Libre');
    assert.equal(flowing.bonus, 8);
    assert.equal(W.speedCap(W.travelProfile('libre'), flowing.bonus), 48);
    const voyage = pointsOf('voyage', true);
    assert.equal(voyage.points, 650, 'Voyage: no score effect');
    assert.equal(voyage.bonus, 4);
    assert.equal(voyage.state.storm!.enabled, false, 'no storm in Voyage');
    const zen = makeRun('aube-des-dunes', 3, 'zen');
    assert.equal(zen.flow!.enabled, false);
    flowGain(zen.flow!, 1);
    Sim.step(zen, DT);
    assert.equal(zen.flow!.active, false);
    assert.equal(zen.storm!.enabled, false);
    // Flow pushes a grounded rider on sand toward the raised cap.
    const push = makeRun('aube-des-dunes', 3);
    startFlow(push);
    Object.assign(push, { x: X0, y: T.terrainHeight(push.level, X0) + FOOT, grounded: true, speed: 20, vy: 0 });
    const reference = makeRun('aube-des-dunes', 3);
    Object.assign(reference, {
        x: X0,
        y: T.terrainHeight(reference.level, X0) + FOOT,
        grounded: true,
        speed: 20,
        vy: 0,
    });
    for (let i = 0; i < 60; i++) {
        Sim.step(push, DT);
        Sim.step(reference, DT);
    }
    assert.ok(push.speed > reference.speed + 0.5, `flow ${push.speed.toFixed(2)} vs ${reference.speed.toFixed(2)}`);
});

void test('Flow magnet: relics are gathered from a little further during Flow', () => {
    const reach = (flowOn: boolean) => {
        const state = makeRun('aube-des-dunes', 3);
        if (flowOn) startFlow(state);
        Object.assign(state, { x: X0, y: T.terrainHeight(state.level, X0) + FOOT, grounded: true, speed: 0.001 });
        state.collectibles = [
            { id: 'level:magnet', x: X0 + 1.1, y: state.y + 1.6, points: 50, route: null, mesh: { visible: true } },
        ] as unknown as Run['collectibles'];
        Sim.step(state, DT);
        return state.coins;
    };
    assert.equal(reach(false), 0);
    assert.equal(reach(true), 1);
});

void test('a wipeout ends Flow: flow:end (reason wipeout) in STEP_ORDER, gauge collapsed, cap bonus removed; the storm surges', () => {
    const state = makeRun('aube-des-dunes', 3);
    startFlow(state);
    const gap = state.storm!.gap;
    air(state, X0, 0.3, -2);
    state.rotation = Math.PI; // upside down: a wipeout
    land(state);
    Sim.step(state, DT);
    const types = state.recorded.map(([type]) => type);
    assert.ok(types.includes('wipeout'));
    const end = state.recorded.find(([type]) => type === 'flow:end')![1];
    assert.equal(end.reason, 'wipeout');
    assert.equal(state.flow!.active, false);
    assert.equal(state.flow!.gauge, 0);
    assert.equal(state.speedCapBonus, 0);
    assert.ok(state.storm!.surged > 0, 'the storm surged');
    assert.ok(Number.isFinite(gap));
    assertStepOrder(state.recorded);
});

void test('a tricks rider on seeded Libre terrain enters Flow repeatedly; events alternate and validate; cap = 40 + Flow bonus', () => {
    for (const [id, seed] of [
        ['aube-des-dunes', 11],
        ['les-falaises-roses', 2026],
    ] as [string, number][]) {
        const state = makeRun(id, seed);
        let maxOver = 0;
        const probe = () => {
            const cap = W.speedCap(W.travelProfile('libre'), 12);
            maxOver = Math.max(maxOver, state.speed - cap);
            if (state.flow!.active) assert.equal(state.speedCapBonus, 8 + 2 * (state.flow!.level - 1));
        };
        ride(state, 'tricks', 300, { onStep: probe });
        assert.ok(maxOver <= 1e-9, `speed beyond 52: ${maxOver}`);
        const flows = state.recorded
            .filter(([type]) => type === 'flow:start' || type === 'flow:end')
            .map(([type]) => type);
        assert.ok(flows.filter((type) => type === 'flow:start').length >= 2, `${id}: ${flows.length} flow events`);
        for (let i = 0; i < flows.length; i++) assert.equal(flows[i], i % 2 === 0 ? 'flow:start' : 'flow:end');
        assert.ok(state.runStats!.perfects! > 5 && state.runStats!.tricks! > 20);
        assert.ok(
            state.recorded.some(([type, p]) => type === 'trick' && p.direction === 'back'),
            'back flips used'
        );
        assert.ok(state.runStats!.bestTrick!.points >= 1200, `best ${state.runStats!.bestTrick!.name}`);
        assert.ok(
            state.recorded.some(([type]) => type === 'gap:clear' || type === 'obstacle:clear'),
            'hazards cleared'
        );
        assertStepOrder(state.recorded);
    }
});

// ------------------------------------------------ V6 (ISS-042): the first minute
// Reproduces ISS-042 through the real input API (Input.press / resetInput and
// the Journey.razor.js release mirror, frame-quantized keys, human latency):
// an average human who holds in the descents and lets go near the crests, jumps
// the telegraphed hazards and never tries a trick. Before V6 the same driver sat
// at 8–11 u/s (median) for the first 30 s on every level (floor time 8–15 s).
const { rideHuman, journeyRelease, HUMAN, IDS: LEVELS } = await import('./journey-bots.ts');
const { readFile } = await import('node:fs/promises');

void test('V6 ISS-042: the average human through the input API cruises ≥ 18 u/s (median, first 30 s) on every level, 3 seeds', () => {
    const rows: string[] = [];
    for (const id of LEVELS) {
        for (const seed of [11, 2026, 7]) {
            const state = makeRun(id, seed);
            const speeds: number[] = [];
            let t20 = null as number | null,
                floorTime = 0;
            const result = rideHuman(state, 30, {
                onStep: (s) => {
                    speeds.push(s.speed);
                    if (t20 === null && s.speed >= 20) t20 = s.runSeconds;
                    if (s.speed <= W.FLOW.floor + 0.5) floorTime += DT;
                },
            });
            speeds.sort((a, b) => a - b);
            const median = speeds[Math.floor(speeds.length / 2)];
            const jumps = state.recorded.filter(([type]) => type === 'landing').length;
            rows.push(`${id}/${seed} ${median.toFixed(1)}`);
            assert.ok(median >= 18, `${id}/${seed}: median ${median.toFixed(1)} u/s in the first 30 s`);
            assert.ok(t20 !== null && t20 <= 10, `${id}/${seed}: 20 u/s after ${t20?.toFixed(1)} s`);
            assert.ok(jumps >= 6, `${id}/${seed}: ${jumps} jumps`);
            assert.ok(floorTime < 4, `${id}/${seed}: ${floorTime.toFixed(1)} s at the floor`);
            // Hazards start at act 2 (480 u); a missed chasm lip there is forgiven (HAZARD.softChasmKeep).
            assert.ok(result.wipeouts <= 1, `${id}/${seed}: ${result.wipeouts} wipeouts in the first 30 s`);
            assert.ok(
                !state.recorded.some(
                    ([type, p]) => (type === 'wipeout' || type === 'obstacle:hit') && (p.x as number) < 2 * W.ACT_LENGTH
                ),
                `${id}/${seed}: nothing to hit in the first two acts`
            );
            assert.equal(result.caughtAt, null);
        }
    }
    assert.equal(rows.length, 15);
});

void test("V6: the bots' release mirror is Scripts/entries/journey.js release(), statement for statement", async () => {
    const source = await readFile(new URL('../../Scripts/entries/journey.ts', import.meta.url), 'utf8');
    const body = (fn: string) =>
        fn
            .slice(fn.indexOf('{') + 1, fn.lastIndexOf('}'))
            .replace(/\/\/[^\n]*/g, '')
            .replace(/\b(Sim|Input)\./g, '')
            .replace(/\s+/g, '');
    const start = source.indexOf('export function release(');
    assert.ok(start >= 0);
    const end = source.indexOf('\n}\n', start);
    assert.equal(body(journeyRelease.toString()), body(source.slice(start, end + 2)));
    assert.ok(HUMAN.latency >= 0.15, 'a human reaction time');
});

void test('V6 « plongée »: an air press too close to the ground to finish a turn dives (no spin, no crash) and pumps on touchdown', () => {
    // Falling toward the ground, 0.4 s away: the press dives.
    const state = makeRun('aube-des-dunes', 11);
    air(state, X0, 1.2, -2, { airTime: 1 });
    const events = state.recorded;
    press(state);
    Sim.step(state, DT);
    assert.equal(state.diving, true);
    assert.ok(state.pressGround < Sim.DIVE_WINDOW);
    let rotation = 0;
    for (let t = 0; t < 2 && !state.grounded; t += DT) {
        Sim.step(state, DT);
        rotation = Math.max(rotation, Math.abs(state.rotation));
    }
    assert.ok(state.grounded && rotation === 0, `no spin (${rotation})`);
    const landing = events.filter(([type]) => type === 'landing').at(-1)![1];
    assert.equal(landing.kind, 'ordinary', 'no « réception difficile »');
    Sim.step(state, DT);
    assert.equal(state.pumping, true, 'the held dive pumps at once');
    // The dive falls faster than a free fall from the same point (held past a tap).
    const fall = (held: boolean) => {
        const s = makeRun('aube-des-dunes', 11);
        air(s, X0, 1.2, -2);
        if (held) press(s);
        let t = 0;
        while (!s.grounded && t < 2) {
            Sim.step(s, DT);
            t += DT;
        }
        return t;
    };
    assert.ok(fall(true) < fall(false), 'dive gravity');
    // Before V6 the same press spun ≈ 2.4 rad and landed « difficile ».
    // A press with more air than a turn needs still spins (trick grammar unchanged).
    const high = makeRun('aube-des-dunes', 11);
    air(high, X0, 9, 4, { airTime: 1 });
    press(high);
    for (let t = 0; t < 0.4; t += DT) Sim.step(high, DT);
    assert.equal(high.diving, false);
    assert.ok(Math.abs(high.rotation) > 2, `spins (${high.rotation})`);
});

void test('V6 « élan du calme » and start: Libre starts at 12 u/s; holding in the first acts pushes toward 22 (never passive, never later, never Voyage / Zen)', () => {
    assert.equal(makeRun('aube-des-dunes', 11).speed, Sim.LIBRE_START_SPEED);
    assert.equal(makeRun('aube-des-dunes', 11, 'zen').speed, 8);
    assert.equal(makeRun('aube-des-dunes', 11, 'voyage').speed, 8);
    // Same seeded terrain for both modes (only state.mode differs; Voyage's
    // profile equals Libre's above its 7.2 floor).
    const gain = (mode: RunMode, x: number, speed: number, held: boolean) => {
        const state = makeRun('aube-des-dunes', 11);
        state.mode = mode;
        state.storm!.enabled = false;
        Object.assign(state, { x, y: T.terrainHeight(state.level, x) + FOOT, speed, grounded: true, route: 'ground' });
        if (held) press(state);
        const before = state.speed;
        Sim.step(state, DT);
        return { delta: state.speed - before, slope: T.terrainSlope(state.level, x) };
    };
    // Same spot and speed: the only difference between modes / distances is the élan.
    const x = 140;
    const libre = gain('libre', x, 14, true),
        voyage = gain('voyage', x, 14, true);
    assert.ok(
        Math.abs(libre.delta - voyage.delta - Sim.CALM_ELAN.accel * DT) < 1e-9,
        `élan ${libre.delta - voyage.delta}`
    );
    const passive = gain('libre', x, 14, false),
        passiveVoyage = gain('voyage', x, 14, false);
    assert.ok(Math.abs(passive.delta - passiveVoyage.delta) < 1e-9, 'a passive rider gets nothing');
    const fast = gain('libre', x, Sim.CALM_ELAN.target + 1, true),
        fastVoyage = gain('voyage', x, Sim.CALM_ELAN.target + 1, true);
    assert.ok(Math.abs(fast.delta - fastVoyage.delta) < 1e-9, 'nothing above the target');
    const late = Sim.CALM_ELAN.until + 150;
    const later = gain('libre', late, 14, true),
        laterVoyage = gain('voyage', late, 14, true);
    assert.ok(Math.abs(later.delta - laterVoyage.delta) < 1e-6, 'nothing past the calm acts');
});
