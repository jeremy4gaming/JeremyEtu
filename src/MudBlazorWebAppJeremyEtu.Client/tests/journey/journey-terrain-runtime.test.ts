// Terrain généré vu par le runtime réel (Simulation.step) : absence de tunnel à l'atterrissage, et un rider
// au rythme des crêtes qui traverse 4 km de Libre avec une vitesse bornée.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JourneyLevel, JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { Surface } from './journey-terrain-helpers.ts';
import {
    W,
    ORIGINAL,
    num,
    actLayout,
    seededLevel,
    rawLevel,
    DT,
    FOOT,
    solidSlope,
    inVoid,
    arc,
    makeRun,
    step,
    jump,
    terrainHeight,
    terrainSlope,
    ACT_LENGTH,
    forkOfAct,
    gapAt,
    skywayHeight,
    skywayProfileHeight,
    landingRoute,
    launchVelocity,
    launchSpeed,
    launchAheadSlope,
    FLOW,
    difficultyTier,
} from './journey-terrain-helpers.ts';

void test('no tunnelling on seeded terrain: honest landings at 13–40 u/s across knots, chunk and act seams', () => {
    let flights = 0,
        worst = 0;
    for (const id of ORIGINAL) {
        const level = seededLevel(rawLevel(id), 4242),
            ground: Surface = (x) => terrainHeight(level, x);
        for (let x0 = 2 * ACT_LENGTH; x0 < 12 * ACT_LENGTH; x0 += 3.3) {
            if (inVoid(level, x0, 2)) continue;
            for (const speed of [13, 28, 40]) {
                for (const charge of [0, 1]) {
                    const slope = solidSlope(level, x0),
                        v = launchSpeed(speed, charge);
                    const launch = {
                        x: x0,
                        y: ground(x0) + FOOT,
                        vx: v,
                        vy: launchVelocity(
                            speed,
                            slope,
                            charge,
                            launchAheadSlope((at) => solidSlope(level, at), x0, v)
                        ),
                    };
                    // V1: climb × speed + 6 at most (≈ 54 at the cap); a void never adds to it.
                    assert.ok(launch.vy <= 1.1 * speed + 6, `${id} x0 ${x0}: sane launch ${launch.vy.toFixed(1)}`);
                    let previous = { x: x0, y: launch.y },
                        landed = false;
                    for (const p of arc(launch)) {
                        if (gapAt(level, p.x)) {
                            if (p.y <= ground(p.x) + FOOT) {
                                landed = true;
                                break;
                            } // a fall (runtime: respawn)
                            previous = p;
                            continue;
                        }
                        const lower = ground(p.x);
                        const route = landingRoute(level, p.x, previous.y, p.y, p.vy, lower, {
                            previousX: previous.x,
                            previousGroundHeight: ground(previous.x),
                        });
                        if (route) {
                            const contact = (route === 'skyway' ? num(skywayHeight(level, p.x, lower)) : lower) + FOOT;
                            const correction = contact - p.y;
                            const travel =
                                Math.abs(p.vy) * DT +
                                Math.abs(
                                    contact -
                                        ((route === 'skyway'
                                            ? (skywayProfileHeight(level, previous.x, ground(previous.x)) ??
                                              ground(previous.x))
                                            : ground(previous.x)) +
                                            FOOT)
                                );
                            assert.ok(
                                correction >= -1e-9 && correction <= travel + 1e-9,
                                `${id} x0 ${x0} v ${speed}: snap ${correction}`
                            );
                            worst = Math.max(worst, correction);
                            landed = true;
                            break;
                        }
                        assert.ok(p.y >= lower + FOOT - 1e-9, `${id} x0 ${x0}: inside the ground`);
                        previous = p;
                    }
                    assert.ok(landed, `${id} x0 ${x0}: lands`);
                    flights++;
                }
            }
        }
    }
    assert.ok(flights > 3000, `flights ${flights}`);
    assert.ok(worst <= 0.6, `worst snap ${worst}`);
});

// Pilote automatique : maintient le bouton dans les creux, relâche aux crêtes et à chaque bord de chasm.
// Renvoie vrai quand il saute.
function crestAutopilot(state: JourneyState, level: JourneyLevel) {
    const slope = terrainSlope(level, state.x);
    // Hold in the dips; release at crests and at every chasm lip.
    const gap = actLayout(level, Math.floor(state.x / ACT_LENGTH)).gaps.find(
        (g) => g.x0 - state.x > 0 && g.x0 - state.x < 1
    );
    if (state.grounded && !state.rail && state.wipeout === 0) {
        if (gap || (state.pressed && slope > 0.05 && terrainSlope(level, state.x + state.speed * 0.1) < -0.02)) {
            state.pressed = false;
            jump(state);
            return true;
        }
        if (slope < -0.05) state.pressed = true;
    } else if (!state.grounded) state.pressed = false;
    return false;
}

void test('runtime on seeded terrain: a crest-rhythm rider crosses 4 km of Libre with bounded speed; tier and act reports follow', () => {
    for (const id of ['aube-des-dunes', 'arches-de-lune']) {
        const level = seededLevel(rawLevel(id), 77);
        const state = makeRun(level);
        // Flow V3: this ride tests the terrain; the Libre storm (tests/journey-storm)
        // would end it before 4 km for a trick-less rider.
        assert.ok(state.storm);
        state.storm.enabled = false;
        let maxTier = 0,
            jumps = 0;
        for (let i = 0; i < 120 * 400 && state.x < 4000; i++) {
            if (crestAutopilot(state, level)) jumps++;
            step(state, DT);
            assert.ok(Number.isFinite(state.x) && Number.isFinite(state.y));
            // Flow V3: the cap includes the Flow bonus (state.speedCapBonus) when the gauge fills.
            assert.ok(state.speed >= FLOW.floor - 1e-9 && state.speed <= W.speedCap(FLOW, state.speedCapBonus) + 1e-9);
            if (state.grounded && !state.rail) {
                assert.ok(state.y >= terrainHeight(level, state.x) + FOOT - 1e-6 || state.route === 'skyway');
            }
            maxTier = Math.max(maxTier, state.difficultyTier);
            assert.equal(state.difficultyTier, difficultyTier(level, state.x));
        }
        assert.ok(state.x >= 4000, `${id}: reached ${state.x.toFixed(0)}`);
        assert.ok(jumps > 20 && maxTier >= 3, `${id}: jumps ${jumps}, tier ${maxTier}`);
        assert.ok(state.chasmFalls <= 2, `${id}: falls ${state.chasmFalls}`);
        // act:end only for acts that offered a fork.
        const ends = state.events_.filter(([type]) => type === 'act:end').map(([, p]) => p['index'] as number);
        for (const index of ends) assert.ok(forkOfAct(level, index), `act ${index} reported without a fork`);
        const lastAct = Math.floor(state.x / ACT_LENGTH);
        for (let act = 0; act < lastAct; act++) assert.equal(ends.includes(act), !!forkOfAct(level, act), `act ${act}`);
    }
});
