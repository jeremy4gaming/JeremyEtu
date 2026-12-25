import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, OrthographicCamera, Scene } from 'three/webgpu';
import { createWeatherState } from '../../Scripts/journey/weather.ts';
import { required } from '../../Scripts/shared/required.ts';
import { ACT_LENGTH } from '../../Scripts/journey/world-sequence.ts';
import {
    createConditions,
    createFaunaPlan,
    faunaPlan,
    eventPlan,
    isEventSlot,
    eventEnvelope,
    dominantWeather,
    weatherWeight,
    RARE_EVENT_IDS,
    EVENT_WINDOW,
} from '../../Scripts/journey/wildlife.ts';
import type { Conditions, RareEventId } from '../../Scripts/journey/wildlife.ts';
import { EFFECT_TIERS, type EffectsTier } from '../../Scripts/journey/effects-tier.ts';
import { createState } from '../../Scripts/journey/runtime/state.ts';
import { createWildlife, updateWildlife } from '../../Scripts/journey/runtime/wildlife.ts';
import { instancesOf } from './support/instances.ts';
import { readLevel } from './support/level-files.ts';

const gardens = await readLevel('jardins-du-ciel');

const BIOMES = ['desert', 'canyon', 'oasis', 'ruins'];
const WEATHERS = ['clear', 'breeze', 'mist', 'drizzle', 'sandstorm', 'heat'];
const weatherOf = (act: number) => required(WEATHERS[act % WEATHERS.length], 'WEATHERS[act]');
const parseKey = (key: string) => {
    const [seed, biome, act] = key.split('|');
    return { seed: Number(required(seed, 'seed')), biome: required(biome, 'biome'), act: Number(required(act, 'act')) };
};

function conditions(overrides: Partial<Conditions> = {}) {
    return Object.assign(createConditions(), overrides);
}
function planKey(plan: unknown) {
    return JSON.stringify(plan);
}

void test('wildlife schedule is a pure function of (seed, biome, act, conditions), in any order', () => {
    const seeds = [0, 1, 20260925, 0xffffffff];
    const acts = Array.from({ length: 60 }, (_, act) => act);
    const sequential = new Map<string, string>();
    for (const seed of seeds)
        for (const biome of BIOMES)
            for (const act of acts) {
                const c = conditions({
                    weather: weatherOf(act),
                    previous: 'drizzle',
                    night: (act % 5) / 4,
                    sunset: (act % 3) / 2,
                });
                sequential.set(
                    `${seed}|${biome}|${act}`,
                    planKey(faunaPlan(seed, biome, act, c)) + eventPlan(seed, biome, act, c)
                );
            }
    // Shuffled (deterministic LCG order), reusing one output object throughout.
    const keys = [...sequential.keys()];
    let state = 7;
    for (let index = keys.length - 1; index > 0; index--) {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        const swap = state % (index + 1);
        [keys[index], keys[swap]] = [required(keys[swap], 'keys[swap]'), required(keys[index], 'keys[index]')];
    }
    const out = createFaunaPlan();
    for (const key of keys) {
        const { seed, biome, act: a } = parseKey(key);
        const c = conditions({
            weather: weatherOf(a),
            previous: 'drizzle',
            night: (a % 5) / 4,
            sunset: (a % 3) / 2,
        });
        assert.equal(
            planKey(faunaPlan(seed, biome, a, c, out)) + eventPlan(seed, biome, a, c),
            sequential.get(key),
            key
        );
    }
    // Different seeds give different worlds.
    const flocks = (seed: number) => acts.map((act) => faunaPlan(seed, 'desert', act, conditions()).flock).join();
    assert.notEqual(flocks(1), flocks(2));
    // Fauna stays out of the fork / skyway decision stretch (act-local 44..174 for ground fauna).
    for (const act of acts) {
        const plan = faunaPlan(3, 'desert', act, conditions());
        for (const x of [plan.perchX, plan.fennecX, plan.skinkX + 3 * 3.1 + 1.2]) {
            const local = x - act * ACT_LENGTH;
            assert.ok(local < 44 || local >= 174, `act ${act}: ${local}`);
        }
    }
});

void test('rare-event slots are every third act (never act 0) and fire at a rare, bounded rate', () => {
    for (const seed of [0, 5, 99, 20260925, 123456789]) {
        const slots: number[] = [];
        for (let act = 0; act < 300; act++) if (isEventSlot(seed, act)) slots.push(act);
        assert.ok(!slots.includes(0));
        const first = required(slots[0], 'slots[0]');
        assert.ok(first >= 1 && first <= 3);
        for (let index = 1; index < slots.length; index++)
            assert.equal(required(slots[index], 'slots[index]') - required(slots[index - 1], 'slots[index - 1]'), 3);
        // Events only on slots, at most one per slot.
        for (let act = 0; act < 300; act++) {
            const id = eventPlan(seed, 'desert', act, conditions());
            if (id) assert.ok(isEventSlot(seed, act) && RARE_EVENT_IDS.includes(id));
        }
    }
    // Frequency over many acts (daytime desert, clear): ~1/3 slots x 0.8 fill.
    let events = 0,
        flocks = 0;
    const acts = 6000;
    for (let act = 0; act < acts; act++) {
        if (eventPlan(42, 'desert', act, conditions())) events++;
        if (faunaPlan(42, 'desert', act, conditions()).flock > 0) flocks++;
    }
    assert.ok(events / acts > 0.22 && events / acts < 0.31, `event rate ${events / acts}`);
    assert.ok(flocks / acts > 0.6 && flocks / acts < 0.7, `flock rate ${flocks / acts}`);
    assert.ok(EVENT_WINDOW.start >= 62 && EVENT_WINDOW.end <= 174, 'events are timed on the skyway deck');
    assert.equal(eventEnvelope(-1, 10), 0);
    assert.equal(eventEnvelope(10, 10), 0);
    assert.equal(eventEnvelope(5, 10), 1);
});

void test('weather gates fauna and events (storm clears the sky, rain brings flowers and fogbows)', () => {
    const acts = 1500;
    let clearBirds = 0,
        wetBirds = 0;
    for (let act = 0; act < acts; act++) {
        const storm = faunaPlan(8, 'desert', act, conditions({ weather: 'sandstorm' }));
        assert.equal(storm.flock, 0);
        assert.equal(storm.perch, 0);
        assert.equal(storm.fennec, false);
        assert.equal(storm.skinks, 0);
        assert.equal(storm.motes, 'none');
        assert.equal(eventPlan(8, 'desert', act, conditions({ weather: 'sandstorm' })), null);
        assert.equal(eventPlan(8, 'oasis', act, conditions({ visibility: 0.5, previous: 'drizzle' })), null);
        clearBirds += faunaPlan(8, 'oasis', act, conditions()).flock;
        wetBirds += faunaPlan(8, 'oasis', act, conditions({ weather: 'drizzle' })).flock;
        // Bloom only after rain; fogbow only after mist or drizzle; never in the desert.
        const dry = eventPlan(8, 'oasis', act, conditions({ previous: 'clear' }));
        assert.ok(dry !== 'bloom' && dry !== 'fogbow', `act ${act}: ${dry}`);
        const desert = eventPlan(8, 'desert', act, conditions({ previous: 'drizzle' }));
        assert.ok(desert !== 'bloom' && desert !== 'fogbow');
        // Night-only ruins events never by day; leviathans never at night.
        const ruinsDay = eventPlan(8, 'ruins', act, conditions());
        assert.ok(ruinsDay !== 'moonVeil' && ruinsDay !== 'constellation');
        assert.notEqual(eventPlan(8, 'desert', act, conditions({ night: 0.9 })), 'leviathan');
    }
    assert.ok(wetBirds < clearBirds * 0.6, `${wetBirds} vs ${clearBirds}`);
    const afterRain = new Set<string | null>();
    for (let act = 0; act < 600; act++) afterRain.add(eventPlan(8, 'oasis', act, conditions({ previous: 'drizzle' })));
    assert.ok(afterRain.has('bloom') && afterRain.has('fogbow'));
    // Blend helpers.
    const weather = { ...createWeatherState(), kind: 'sandstorm', next: 'mist', blend: 0.6, intensity: 1 } as const;
    assert.equal(dominantWeather(null), 'clear');
    assert.equal(dominantWeather(weather), 'mist');
    assert.equal(weatherWeight(weather, 'sandstorm'), 0.4);
    assert.equal(weatherWeight({ ...weather, next: 'sandstorm' }, 'sandstorm'), 1);
});

/** A rider in the gardens, in clear weather, with what the fauna reads. */
function ride(clock: { night: number; sunset: number }, tier: EffectsTier = EFFECT_TIERS.full) {
    const scene = new Scene();
    const camera = new OrthographicCamera(-16, 16, 9, -9);
    camera.position.set(7, 7, 32);
    camera.updateMatrixWorld();
    const cues: unknown[][] = [];
    const state = Object.assign(createState(), {
        scene,
        camera,
        level: gardens,
        speed: 14,
        playing: true,
        runSeed: 7,
        weather: createWeatherState(),
        environment: { clock: { ...clock, dawn: 0 }, fog: { color: new Color(0.5, 0.5, 0.6) } } as never,
        sfx: { play: (...cue: unknown[]) => cues.push(cue) } as never,
    });
    state.effects.tier = tier;
    const wildlife = required(createWildlife(state), 'wildlife');
    const step = () => {
        state.x += state.speed / 60;
        camera.position.x = state.x + 5;
        updateWildlife(state, 1 / 60);
    };
    return { state, scene, wildlife, cues, step };
}

void test('the fauna has three meshes for good, stays behind the game, and announces a rare event', () => {
    // A seed whose first slot fires in these gardens, at dusk after some drizzle.
    const dusk = { night: 0.6, sunset: 0.3 };
    const after = conditions({ weather: 'clear', previous: 'drizzle', ...dusk });
    const runs = Array.from({ length: 1500 }, (_, i) => ({ seed: Math.floor(i / 3), act: (i % 3) + 1 }));
    const { seed, act } = required(
        runs.find((run) => eventPlan(run.seed, 'oasis', run.act, after)),
        'seed'
    );
    const { state, scene, wildlife, cues, step } = ride(dusk);
    state.runSeed = seed;
    const meshes = [...scene.children];
    assert.deepEqual(meshes, wildlife.meshes);
    for (const mesh of wildlife.meshes) {
        assert.ok(!mesh.visible && mesh.count === 1, 'at rest, one instance of no size for the warm-up');
        assert.ok(mesh.instanceColor, 'the colours are there before the first compile');
    }

    const weather = required(state.weather, 'weather');
    let most = 0;
    while (state.x < (act + 1) * ACT_LENGTH) {
        weather.kind = Math.floor(state.x / ACT_LENGTH) === act - 1 ? 'drizzle' : 'clear';
        step();
        for (const mesh of wildlife.meshes) {
            if (!mesh.visible) continue;
            most = Math.max(most, mesh.count);
            for (const { position } of instancesOf(mesh))
                assert.ok(Number.isFinite(position.x) && position.z <= -4.8, `at ${position.toArray().join()}`);
        }
    }
    assert.ok(most > 0, 'something was drawn');
    assert.deepEqual(scene.children, meshes);
    const [[name, params] = []] = cues;
    assert.equal(cues.length, 1);
    assert.equal(name, 'rareEvent');
    assert.ok(RARE_EVENT_IDS.includes((params as { kind: RareEventId }).kind));

    state.paused = true;
    const { time } = wildlife;
    updateWildlife(state, 1 / 60);
    assert.equal(wildlife.time, time, 'a pause freezes them');
});

void test('the reduced effects halve the fauna', () => {
    const crowd = (tier: EffectsTier, night: number) => {
        const { state, wildlife, step } = ride({ night, sunset: 0 }, tier);
        const { birds, motes, figures } = wildlife;
        const most = { birds: 0, motes: 0, all: 0 };
        while (state.x < 3 * ACT_LENGTH) {
            step();
            most.birds = Math.max(most.birds, birds.cursor);
            most.motes = Math.max(most.motes, motes.cursor);
            most.all += birds.cursor + motes.cursor + figures.cursor;
        }
        return most;
    };
    const { full, reduced } = EFFECT_TIERS;
    const [fullNight, reducedNight] = [crowd(full, 0.8), crowd(reduced, 0.8)];
    assert.ok(fullNight.motes > 0, 'fireflies');
    assert.equal(reducedNight.motes, Math.round(fullNight.motes * reduced.wildlife));
    const [fullDay, reducedDay] = [crowd(full, 0), crowd(reduced, 0)];
    assert.ok(fullDay.birds > 0, 'flocks');
    assert.ok(reducedDay.birds <= Math.ceil(fullDay.birds * 0.5) + 1, `${reducedDay.birds} of ${fullDay.birds}`);
    assert.ok(reducedDay.all < fullDay.all * 0.75, `${reducedDay.all} of ${fullDay.all}`);
});
