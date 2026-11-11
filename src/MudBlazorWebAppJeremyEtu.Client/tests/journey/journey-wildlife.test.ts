import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { required } from '../../Scripts/shared/required.ts';
import { ACT_LENGTH } from '../../Scripts/journey/WorldSequence.ts';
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
} from '../../Scripts/journey/Wildlife.ts';
import type { Conditions } from '../../Scripts/journey/Wildlife.ts';
import type { EffectsTier } from '../../Scripts/journey/RenderQuality.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';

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
    assert.equal(dominantWeather(undefined), 'clear');
    assert.equal(dominantWeather({ kind: 'clear', next: 'mist', blend: 0.6 }), 'mist');
    assert.equal(weatherWeight({ kind: 'sandstorm', next: 'clear', blend: 0.25, intensity: 1 }, 'sandstorm'), 0.75);
});

// Runtime smoke test: stub three (the browser import map) and run a Voyage-less
// Libre run across two acts. Checks pooling (3 meshes, never re-created), the
// idle warm-up contract, the lane rule (every instance behind z -4.8) and the
// rareEvent cue.
const threeStub = `
class Attr { constructor(array, size) { this.array = array; this.itemSize = size; this.version = 0; }
    set needsUpdate(v) { if (v) this.version++; } setUsage() { return this; } }
class Obj { constructor() { this.position = { x: 0, y: 0, z: 0 }; this.visible = true; this.parent = null; this.name = ''; }
    removeFromParent() { this.parent?.remove(this); return this; } }
export class InstancedMesh extends Obj {
    constructor(geometry, material, count) { super(); globalThis.__wildlifeMeshes = (globalThis.__wildlifeMeshes ?? 0) + 1;
        this.geometry = geometry; this.material = material; this.count = count; this.isInstancedMesh = true;
        this.instanceMatrix = new Attr(new Float32Array(count * 16), 16); this.instanceColor = null; this.disposed = 0; }
    dispose() { this.disposed++; } }
export class InstancedBufferAttribute extends Attr {}
export class BufferAttribute extends Attr {}
class Geometry { setAttribute() {} setIndex() {} dispose() { this.disposed = true; } }
export class BufferGeometry extends Geometry {}
export class PlaneGeometry extends Geometry {}
export class OctahedronGeometry extends Geometry {}
class Material { constructor(p) { Object.assign(this, p); } dispose() { this.disposed = true; } }
export class MeshBasicMaterial extends Material {}
export class MeshBasicNodeMaterial extends Material {}
export class Color { constructor(hex) { this.r = (hex >> 16 & 255) / 255; this.g = (hex >> 8 & 255) / 255; this.b = (hex & 255) / 255; } }
export const DoubleSide = 2, AdditiveBlending = 2, DynamicDrawUsage = 35048;
`;
const probe = globalThis as unknown as { __tslNode?: unknown; __wildlifeMeshes?: number };
const node = (): object =>
    new Proxy(function () {}, { get: (_target, key) => (key === 'then' ? undefined : node()), apply: () => node() });
probe.__tslNode = node;
const tslStub =
    'const n = globalThis.__tslNode; export const uniform = n, uv = n, length = n, vec2 = n, smoothstep = n;';
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'three/webgpu')
            return { url: `data:text/javascript,${encodeURIComponent(threeStub)}`, shortCircuit: true };
        if (specifier === 'three/tsl')
            return { url: `data:text/javascript,${encodeURIComponent(tslStub)}`, shortCircuit: true };
        return nextResolve(specifier, context);
    },
});

interface FakeNode {
    parent: FakeScene | null;
}
interface FakeScene {
    children: FakeNode[];
    add(o: FakeNode): void;
    remove(o: FakeNode): void;
}
const fakeScene = (): FakeScene => ({
    children: [],
    add(o) {
        o.parent = this;
        this.children.push(o);
    },
    remove(o) {
        this.children.splice(this.children.indexOf(o), 1);
        o.parent = null;
    },
});

void test('runtime wildlife pools once, idles for warm-up, stays behind the lane and cues rare events', async () => {
    const { createWildlife, updateWildlife, disposeWildlife } =
        await import('../../Scripts/journey/runtime/Wildlife.ts');
    const level = JSON.parse(
        await readFile(
            new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/jardins-du-ciel.json', import.meta.url),
            'utf8'
        )
    );
    const cues: [string, string][] = [];
    const scene = fakeScene();
    const state = {
        scene,
        level,
        sequence: null,
        x: 2,
        y: 0,
        speed: 14,
        playing: true,
        paused: false,
        finished: false,
        runSeed: 0,
        sound: true,
        volumes: { sfx: 1 },
        sfx: { play: (name: string, params: { kind: string }) => cues.push([name, params.kind]) },
        weather: { kind: 'clear', next: 'clear', blend: 0, intensity: 0.5, visibility: 1 },
        environment: { clock: { night: 0.6, sunset: 0.3, dawn: 0 }, fogColor: { r: 0.5, g: 0.5, b: 0.6 } },
        camera: {
            position: { x: 7, y: 7, z: 32 },
            left: -16,
            right: 16,
            top: 9,
            bottom: -9,
            zoom: 1,
            matrixWorld: { elements: [1, 0, 0, 0, 0, 0.999, -0.035, 0, 0, 0.035, 0.999, 0, 0, 0, 0, 1] },
        },
    } as unknown as JourneyState;
    // Find a seed whose first slot fires in this oasis at dusk after drizzle.
    const c = conditions({ weather: 'clear', previous: 'drizzle', night: 0.6, sunset: 0.3 });
    let seed = 0,
        act = -1;
    for (; seed < 500 && act < 0; seed++)
        for (let a = 1; a <= 3; a++)
            if (eventPlan(seed, 'oasis', a, c)) {
                act = a;
                break;
            }
    state.runSeed = seed - 1;
    const wildlife = createWildlife(state);
    const { camera, weather } = state;
    assert.ok(wildlife && camera && weather);
    assert.equal(wildlife.meshes.length, 3);
    assert.equal(scene.children.length, 3);
    for (const mesh of wildlife.meshes) {
        assert.equal(mesh.count, 1, 'idle pools keep one zero-scale instance for the warm-up');
        assert.equal(mesh.visible, false);
        assert.ok(mesh.instanceColor, 'instance colours exist before the first compile');
    }
    const created = probe.__wildlifeMeshes;
    let maxZ = -Infinity,
        peak = 0;
    // Record drizzle in act-1's middle so "previous" is drizzle for the event act.
    for (let frame = 0; frame < 5200 && state.x < (act + 1) * ACT_LENGTH; frame++) {
        state.x += state.speed / 60;
        camera.position.x = state.x + 5;
        const inPreviousAct = Math.floor(state.x / ACT_LENGTH) === act - 1;
        weather.kind = inPreviousAct ? 'drizzle' : 'clear';
        updateWildlife(state, 1 / 60);
        for (const mesh of wildlife.meshes) {
            if (!mesh.visible) continue;
            peak = Math.max(peak, mesh.count);
            for (let index = 0; index < mesh.count; index++) {
                const z = required(mesh.instanceMatrix.array[index * 16 + 14], 'instance z');
                maxZ = Math.max(maxZ, z);
                assert.ok(Number.isFinite(required(mesh.instanceMatrix.array[index * 16 + 12], 'instance x')));
            }
        }
    }
    assert.equal(probe.__wildlifeMeshes, created, 'no mesh is created after createWildlife');
    assert.ok(maxZ <= -4.8, `instance z ${maxZ} must stay behind the playfield band`);
    assert.ok(peak > 0, 'something was drawn');
    assert.equal(cues.length, 1);
    const cue = required(cues[0], 'cues[0]');
    assert.equal(cue[0], 'rareEvent');
    assert.ok(RARE_EVENT_IDS.includes(cue[1]));
    // Photo/pause: time freezes, nothing new triggers.
    state.paused = true;
    const time = wildlife.time;
    updateWildlife(state, 1 / 60);
    assert.equal(wildlife.time, time);
    disposeWildlife(state);
    assert.equal(state.wildlife, null);
    assert.equal(scene.children.length, 0);
    assert.ok(wildlife.meshes.every((mesh) => (mesh as unknown as { disposed: number }).disposed === 1));
    disposeWildlife(state);
});

void test('reduced effects tier halves fauna density (motes, flock, perch) without new meshes', async () => {
    const { createWildlife, updateWildlife, disposeWildlife } =
        await import('../../Scripts/journey/runtime/Wildlife.ts');
    const { EFFECT_TIERS } = await import('../../Scripts/journey/RenderQuality.ts');
    const level = JSON.parse(
        await readFile(
            new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/jardins-du-ciel.json', import.meta.url),
            'utf8'
        )
    );
    const run = (tier: EffectsTier, night: number) => {
        const scene = fakeScene();
        const state = {
            scene,
            level,
            sequence: null,
            x: 2,
            y: 0,
            speed: 14,
            playing: false,
            paused: false,
            finished: false,
            runSeed: 7,
            performance: { tier },
            weather: { kind: 'clear', next: 'clear', blend: 0, intensity: 0, visibility: 1 },
            environment: { clock: { night, sunset: 0, dawn: 0 }, fogColor: { r: 0.5, g: 0.5, b: 0.6 } },
            camera: {
                position: { x: 7, y: 7, z: 32 },
                left: -16,
                right: 16,
                top: 9,
                bottom: -9,
                zoom: 1,
                matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
            },
        } as unknown as JourneyState;
        const wildlife = createWildlife(state);
        const { camera } = state;
        assert.ok(wildlife && camera);
        const created = probe.__wildlifeMeshes;
        const peak = { birds: 0, motes: 0, total: 0 };
        for (let frame = 0; frame < (3 * ACT_LENGTH * 60) / state.speed; frame++) {
            state.x += state.speed / 60;
            camera.position.x = state.x + 5;
            updateWildlife(state, 1 / 60);
            peak.birds = Math.max(peak.birds, wildlife.birds.cursor);
            peak.motes = Math.max(peak.motes, wildlife.motes.cursor);
            peak.total += wildlife.instances;
        }
        assert.equal(probe.__wildlifeMeshes, created);
        assert.equal(wildlife.density, tier.wildlife);
        disposeWildlife(state);
        return peak;
    };
    // Night oasis: fireflies (36 world-locked cells per view).
    const fullNight = run(EFFECT_TIERS.full, 0.8),
        reducedNight = run(EFFECT_TIERS.reduced, 0.8);
    assert.ok(fullNight.motes > 0);
    assert.equal(reducedNight.motes, Math.max(1, Math.round(fullNight.motes * EFFECT_TIERS.reduced.wildlife)));
    // Day: flocks and perched groups.
    const fullDay = run(EFFECT_TIERS.full, 0),
        reducedDay = run(EFFECT_TIERS.reduced, 0);
    assert.ok(fullDay.birds > 0);
    assert.ok(reducedDay.birds <= Math.ceil(fullDay.birds * 0.5) + 1, `${reducedDay.birds} vs ${fullDay.birds}`);
    assert.ok(reducedDay.total < fullDay.total * 0.75, `${reducedDay.total} vs ${fullDay.total}`);
});
