// Horizons 3.0 « Flow » V3 — le « humain moyen » (V6, ISS-042) à travers l'API
// d'entrée réelle : première minute, plongée à l'appui près du sol, et le
// premier élan du calme sur les modes Libre, Voyage et Zen.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { DT, HUMAN, IDS as LEVELS, journeyRelease, rideHuman, Sim, T, W } from './journey-bots.ts';
import type { RunMode } from '../../Scripts/journey/runtime/State.ts';
import { air, FOOT, makeRun, press, X0 } from './journey-flow-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

// ------------------------------------------------ V6 (ISS-042): the first minute
// Reproduces ISS-042 through the real input API (Input.press / resetInput and
// the Journey.razor.js release mirror, frame-quantized keys, human latency):
// an average human who holds in the descents and lets go near the crests, jumps
// the telegraphed hazards and never tries a trick. Before V6 the same driver sat
// at 8–11 u/s (median) for the first 30 s on every level (floor time 8–15 s).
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
            const median = required(speeds[Math.floor(speeds.length / 2)], 'median speed');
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
                    ([type, p]) =>
                        (type === 'wipeout' || type === 'obstacle:hit') && (p['x'] as number) < 2 * W.ACT_LENGTH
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
    assert.equal(landing['kind'], 'ordinary', 'no « réception difficile »');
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
