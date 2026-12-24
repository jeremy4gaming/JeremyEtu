import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createWeatherSchedule,
    createWeatherState,
    createWeatherFx,
    WEATHER_KINDS,
    VISIBILITY_MIN,
    FORK_VISIBILITY,
} from '../../Scripts/journey/weather.ts';
import type { WeatherState } from '../../Scripts/journey/weather.ts';
import { ACT_LENGTH } from '../../Scripts/journey/world-sequence.ts';
import { required } from '../../Scripts/shared/required.ts';

const LEVELS = ['aube-des-dunes', 'les-falaises-roses', 'jardins-du-ciel', 'arches-de-lune'].map((id) => ({ id }));
const levelAt = (index: number) => required(LEVELS[index], `LEVELS[${index}]`);
const kindAt = (state: number) => required(WEATHER_KINDS[state], `WEATHER_KINDS[${state}]`);
const snapshot = <T extends object>(o: T): T => ({ ...o });
const NUMERIC_KEYS = ['blend', 'intensity', 'gust', 'front'] as const;
const PASSIVE_KEYS = ['kind', 'next', 'blend', 'intensity', 'headwind', 'gust', 'front'] as const;

void test('weather: deterministic, order-independent, seed-dependent', () => {
    const level = levelAt(0);
    const xs = Array.from({ length: 400 }, (_, i) => i * 37.3);
    const sequential = createWeatherSchedule(99, level);
    const expected = xs.map((x) => snapshot(sequential.sample(x, createWeatherState())));
    const shuffled = createWeatherSchedule(99, level);
    const order = xs.map((_, i) => i).sort((a, b) => ((a * 7919) % 401) - ((b * 7919) % 401));
    for (const i of order)
        assert.deepEqual(snapshot(shuffled.sample(required(xs[i], 'xs[i]'), createWeatherState())), expected[i]);
    assert.deepEqual(
        snapshot(createWeatherSchedule(99, level).sample(required(xs[123], 'xs[123]'), createWeatherState())),
        expected[123]
    );
    const other = createWeatherSchedule(100, level);
    const kinds = (seedOf: ReturnType<typeof createWeatherSchedule>) =>
        Array.from({ length: 40 }, (_, a) => seedOf.cell(a).state).join();
    assert.notEqual(kinds(other), kinds(sequential));
});

void test('weather: contract shape, bounds, biome tables, gentle start, fork visibility floor', () => {
    for (const level of LEVELS) {
        for (let seed = 1; seed <= 12; seed++) {
            const schedule = createWeatherSchedule(seed * 2654435761, level);
            const out = createWeatherState(),
                fx = createWeatherFx();
            assert.ok(['clear', 'breeze'].includes(kindAt(schedule.cell(0).state)));
            for (let x = 0; x < 30 * ACT_LENGTH; x += 3.1) {
                schedule.sample(x, out, fx);
                assert.deepEqual(Object.keys(out).sort(), [
                    'blend',
                    'front',
                    'gust',
                    'headwind',
                    'intensity',
                    'kind',
                    'next',
                    'visibility',
                ]);
                assert.ok(WEATHER_KINDS.includes(out.kind) && WEATHER_KINDS.includes(out.next));
                for (const key of NUMERIC_KEYS) assert.ok(out[key] >= 0 && out[key] <= 1, key);
                assert.ok(out.headwind >= -1 && out.headwind <= 1);
                assert.ok(out.visibility >= VISIBILITY_MIN && out.visibility <= 1);
                const local = x % ACT_LENGTH;
                if (local >= 30 && local <= 90) assert.ok(out.visibility >= FORK_VISIBILITY - 1e-12, `fork ${x}`);
                if (level.id === 'arches-de-lune') {
                    assert.ok(
                        !['sandstorm', 'drizzle', 'heat'].includes(out.kind) &&
                            !['sandstorm', 'drizzle', 'heat'].includes(out.next)
                    );
                }
                if (level.id === 'jardins-du-ciel') assert.ok(out.kind !== 'sandstorm' && out.next !== 'sandstorm');
            }
        }
    }
});

void test('weather: no back-to-back sandstorms, the front rises one act ahead, values stay continuous', () => {
    let fronts = 0;
    for (let seed = 1; seed <= 30; seed++) {
        const schedule = createWeatherSchedule(seed * 40503, levelAt(0));
        const out = createWeatherState();
        for (let act = 0; act < 60; act++) {
            const state = WEATHER_KINDS[schedule.cell(act).state];
            if (state !== 'sandstorm') continue;
            assert.notEqual(WEATHER_KINDS[schedule.cell(act - 1).state], 'sandstorm');
            const before = act - 1;
            if (before < 0) continue;
            fronts++;
            // Quiet early in the previous act, clearly announced before the blend zone.
            schedule.sample(before * ACT_LENGTH + 50, out);
            assert.ok(out.front < 0.05, `early front ${out.front}`);
            schedule.sample(before * ACT_LENGTH + 185, out);
            assert.ok(out.front > 0.3, `late front ${out.front}`);
            assert.equal(out.next, 'sandstorm');
        }
        let previous: WeatherState | null = null;
        for (let x = 0; x < 20 * ACT_LENGTH; x += 0.25) {
            schedule.sample(x, out);
            if (previous) {
                assert.ok(Math.abs(out.visibility - previous.visibility) < 0.02, `visibility jump at ${x}`);
                assert.ok(Math.abs(out.front - previous.front) < 0.02, `front jump at ${x}`);
                assert.ok(Math.abs(out.headwind - previous.headwind) < 0.1, `headwind jump at ${x}`);
            }
            previous = snapshot(out);
        }
    }
    assert.ok(fronts > 5, 'the sample contains sandstorms');
});

void test("weather: Voyage sequences follow each act's biome and chapter time", () => {
    // Minimal Sequence surface used by weather.ts: levelOfAct(act), timeAt(x).
    const sequence = {
        levelOfAct: (act: number) => (act < 3 ? levelAt(0) : levelAt(3)),
        timeAt: (x: number) => (x < 3 * ACT_LENGTH ? 'nuit' : 'jour'),
    };
    for (let seed = 1; seed <= 40; seed++) {
        const schedule = createWeatherSchedule(seed * 7, sequence);
        for (let act = 0; act < 3; act++)
            assert.notEqual(kindAt(schedule.cell(act).state), 'sandstorm', 'no storm at night');
        for (let act = 3; act < 12; act++) {
            assert.ok(['clear', 'breeze', 'mist'].includes(kindAt(schedule.cell(act).state)), 'ruins table');
        }
    }
});

void test('reduced effects: visibility floor 0.5 on presentation only (gameplay fields untouched, thin follows)', async () => {
    const { applyVisibilityFloor, EFFECT_TIERS } = await import('../../Scripts/journey/render-quality.ts');
    const floor = EFFECT_TIERS.reduced.visibilityFloor;
    assert.equal(floor, 0.5);
    assert.equal(EFFECT_TIERS.full.visibilityFloor, 0);
    let lifted = 0;
    for (const level of LEVELS)
        for (let seed = 1; seed <= 12; seed++) {
            const schedule = createWeatherSchedule(seed * 2654435761, level);
            const out = createWeatherState(),
                fx = createWeatherFx();
            for (let x = 0; x < 30 * ACT_LENGTH; x += 5.3) {
                schedule.sample(x, out, fx);
                const before = snapshot(out),
                    beforeFx = snapshot(fx);
                assert.equal(applyVisibilityFloor(out, fx, 0), false, 'full tier: no change');
                assert.deepEqual(snapshot(out), before);
                const changed = applyVisibilityFloor(out, fx, floor);
                assert.ok(out.visibility >= floor && out.visibility <= 1);
                assert.equal(out.visibility, Math.max(before.visibility, floor));
                // Gameplay (headwind) and the schedule itself are untouched.
                for (const key of PASSIVE_KEYS) assert.equal(out[key], before[key]);
                if (changed) {
                    lifted++;
                    assert.ok(fx.thin <= beforeFx.thin + 1e-12 && fx.thin >= 0);
                    assert.ok(Math.abs(fx.thin - (1 - floor) / (1 - fx.rawVisibility)) < 1e-12);
                } else {
                    assert.equal(fx.thin, beforeFx.thin);
                }
            }
        }
    assert.ok(lifted > 0, 'some storms dropped below the floor');
});
