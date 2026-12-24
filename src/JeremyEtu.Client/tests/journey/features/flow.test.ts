import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import type { JourneyState, JourneyLevel } from '../../../Scripts/journey/runtime/state.ts';
import {
    ACT_LENGTH,
    DT,
    F,
    IDS,
    ONBOARD_TEXT,
    SKYWAY_START,
    firstRail,
    fly,
    ground,
    hints,
    levels,
    makeRun,
    release as releaseKey,
    run,
    step,
    terrainHeight,
    terrainSlope,
} from './helpers.ts';
import { LAUNCH_VY_MAX, PERFECT_LIFT } from '../../../Scripts/journey/world-sequence/launch.ts';
const W = await import('../../../Scripts/journey/world-sequence.ts');
const { AIR_SPIN_DELAY, AIR_SPIN_RATE } = await import('../../../Scripts/journey/runtime/simulation/constants.ts');
const { crestWindow } = await import('../../../Scripts/journey/runtime/simulation/launch.ts');
const release = (state: JourneyState) => {
    releaseKey(state, 'Space');
};

function hold(state: JourneyState) {
    state.pressed = true;
    state.inputOwner = 'Space';
}
function letGo(state: JourneyState) {
    state.pressed = false;
    state.inputOwner = null;
    state.charge = 0;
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
        // Past the Libre « élan du calme » (CALM_ELAN.until of simulation.ts), pure pump physics.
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
                state.vy >= plain + PERFECT_LIFT - 1e-9 || state.vy >= LAUNCH_VY_MAX - 1e-9,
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
function landsOnDownFace(level: JourneyLevel, state: JourneyState) {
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

// Planning policy only: decides when to press and release. All motion comes from step().
function pilot(state: JourneyState, level: JourneyLevel, policy: string): 'perfect' | 'jump' | null {
    if (policy === 'passive') return null;
    if (!state.grounded || state.rail) {
        if (!state.grounded && policy === 'rhythm') letGo(state);
        return null;
    }
    if (!state.pressed) {
        hold(state);
        return null;
    }
    const crest = policy === 'rhythm' && state.holdTime > 0.1 && crestWindow(state);
    if (!crest || (state.route === 'ground' && !landsOnDownFace(level, state))) return null;
    release(state);
    return state.lastLaunch.perfect ? 'perfect' : 'jump';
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
        const launch = pilot(state, level, policy);
        if (launch) jumps++;
        if (launch === 'perfect') perfect++;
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
    // With the climb tax gone (FLOW.pumpUp 1), diving everywhere
    // on this hazard-free authored loop is close to the rhythm; the skill gap
    // lives on real Libre terrain (hazards, perfect launches, tricks, Flow):
    // storm.test.ts « speeds » asserts it with the seeded bots.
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
