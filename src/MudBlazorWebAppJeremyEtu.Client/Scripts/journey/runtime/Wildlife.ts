// Living world (R3): fauna and rare events on screen. Schedule: ../Wildlife.js
// (pure, deterministic from runSeed / act / biome / weather). This module only
// renders and animates it.
//
// Budget (living-world.md § 6.1): three session-lifetime InstancedMeshes created
// once per level (birds: 2-tri chevrons; motes: soft additive quads for
// fireflies, glass moths, lanterns, fogbow, moon veil, constellation, sand
// spray; figures: 8-tri octahedron parts for the fennec, skinks, sand whales,
// caravan walkers and rain flowers). 0 textures, 3 programs, 0-3 draws (a pool
// with nothing to show is invisible), <= 736 triangles at peak. Per frame: CPU
// writes of the active instance matrices/colours into the existing typed arrays
// (no allocation), <= 176 instances. Opaque silhouettes use fog: false and are
// hazed toward the environment's fog colour on the CPU, which also fades them.
//
// Readability: nothing enters the playfield band (z -3.6 .. +1): near fauna
// lives at z <= -4.9 (behind the cairns and markers), far fauna and events at
// z -30 .. -85 (the sky plane sits at about -98). No warm pickup colours; no
// flashes (the slowest blink period is > 2.5 s).
//
// Contract (contracts-r3.md): createWildlife(state) after the level scene,
// updateWildlife(state, delta) once per rendered frame after updateEnvironment,
// disposeWildlife(state) before clearScene. state.wildlife.meshes feeds the
// pipeline warm-up (each pool idles with count 1 on a zero-scale instance, so
// the forced-visible warm-up frame builds the real pipeline). state.weather is
// read only. Rare events call playSfx(state, 'rareEvent', { kind }).
import * as THREE from 'three/webgpu';
import { uv, length, vec2, smoothstep } from 'three/tsl';
import { ACT_LENGTH, biomeKind, worldAct, hash } from '../WorldSequence.ts';
import {
    WILDLIFE_CAPACITY,
    RARE_EVENTS,
    EVENT_WINDOW,
    createConditions,
    createFaunaPlan,
    faunaPlan,
    eventPlan,
    eventVariant,
    eventEnvelope,
    dominantWeather,
    weatherWeight,
    dayFactor,
    smooth,
} from '../Wildlife.ts';
import { levelAt, terrainHeight } from './Track.ts';
import { playSfx } from './Audio.ts';
import type { InstancedMesh, BufferGeometry, Material, OrthographicCamera } from 'three/webgpu';
import type { Conditions, FaunaPlan } from '../Wildlife.ts';
import type { JourneyState, JourneyLevel } from './State.ts';

type PaletteKey = keyof typeof PALETTE_HEX;
type InkKey = 'bird' | 'crane' | 'fur' | 'skink' | 'whale' | 'walker' | 'stem' | 'petal' | 'temp';
export interface Ink {
    r: number;
    g: number;
    b: number;
}
export interface WildlifeFrame {
    camX: number;
    camY: number;
    camZ: number;
    halfW: number;
    halfH: number;
    upX: number;
    upY: number;
    upZ: number;
}
export interface WildlifePool {
    mesh: InstancedMesh;
    matrices: InstancedMesh['instanceMatrix']['array'];
    colors: Float32Array;
    capacity: number;
    cursor: number;
    anchor: number;
    active: boolean;
}
export interface WildlifeSystem {
    meshes: InstancedMesh[];
    birds: WildlifePool;
    motes: WildlifePool;
    figures: WildlifePool;
    pools: WildlifePool[];
    geometries: BufferGeometry[];
    materials: Material[];
    palette: Record<PaletteKey, Ink>;
    disposed: boolean;
    time: number;
    lastX: number;
    seed: number;
    conditions: Conditions;
    plan: FaunaPlan;
    planWeather: string;
    stormW: number;
    mistW: number;
    drizzleW: number;
    dayW: number;
    haze: number;
    memory: string[];
    memoryTag: Int32Array;
    frame: WildlifeFrame;
    flockLive: number;
    perchGround: number;
    flush: { active: boolean; act: number; x: number; y: number; count: number; start: number };
    fennec: { phase: number; act: number; x: number; start: number; speed: number; stride: number };
    skinkGround: Float32Array;
    skinkDart: Float32Array;
    moteKey: Float64Array;
    moteGround: Float32Array;
    moteSpacing: number;
    event: string | null;
    eventAct: number;
    eventAge: number;
    eventSeconds: number;
    eventVariant: number;
    eventCamX: number;
    eventX: number;
    lastEvent: string | null;
    sightings: number;
    checkedAct: number;
    sfx: { kind: string };
    flowerX: Float32Array;
    flowerY: Float32Array;
    flowerZ: Float32Array;
    instances: number;
    draws: number;
    density: number;
    inks: Record<InkKey, Ink>;
}

const RARE: Readonly<Record<string, { readonly seconds: number; readonly name: string }>> = RARE_EVENTS;

const wildlifeOf = (state: JourneyState) => state.wildlife;

const TAU = Math.PI * 2;
// Depths (world z). The rider is at z 1, the playfield band ends at -3.6.
const Z = Object.freeze({
    skink: -4.9,
    flowers: -5.2,
    motes: -5.4,
    fennec: -6,
    perch: -6.2,
    caravan: -12.5,
    flock: -30,
    whales: -62,
    sky: -84,
});
// Screen scroll per unit of camera motion (orthographic: parallax is scripted).
const FLOCK_PARALLAX = 0.3;
const WHALE_PARALLAX = 0.08;
const FLUSH_SECONDS = 3.6;
const FLOWERS = 14;
const WALKERS = 7;
const MAX_SKINKS = 4;

// Per-slot jitter (module constant, computed once).
const JITTER = new Float32Array(64 * 4);
for (let index = 0; index < JITTER.length; index++) JITTER[index] = hash(index >> 2, 900 + (index & 3));
function jitter(slot: number, channel: number) {
    return JITTER[((slot & 63) << 2) | channel];
}

// Linear-space palette ({ r, g, b }, filled from THREE.Color at creation).
const PALETTE_HEX = Object.freeze({
    bird: 0x2b3342,
    birdNight: 0x0d1322,
    crane: 0x5d6470,
    fur: 0xa39884,
    furDusk: 0x3a3431,
    skink: 0x6c6757,
    whale: 0x4b505d,
    walker: 0x2a2930,
    stem: 0x4f6a57,
    petalA: 0xd9c9f0,
    petalB: 0xf1efe8,
    petalC: 0xbcd6f0,
    firefly: 0x9ff5c8,
    moth: 0xd4e2ff,
    lantern: 0xf2dcb0,
    fogbow: 0xf3f1ff,
    veilA: 0xb7a2ff,
    veilB: 0x9fe2d5,
    star: 0xdfe8ff,
    spray: 0xe6dac3,
});
const FALLBACK_FOG = { r: 0.6, g: 0.62, b: 0.66 };

function createPool(geometry: BufferGeometry, material: Material, capacity: number, name: string): WildlifePool {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    // Instances move every frame across the whole view; cached bounds would cull wrongly.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    const matrices = mesh.instanceMatrix.array;
    matrices.fill(0);
    for (let index = 0; index < capacity; index++) matrices[index * 16 + 15] = 1;
    const colors = new Float32Array(capacity * 3).fill(1);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    mesh.instanceColor.setUsage?.(THREE.DynamicDrawUsage);
    // Idle: one zero-scale instance, hidden (0 draws; the warm-up can force it visible).
    mesh.count = 1;
    mesh.visible = false;
    return { mesh, matrices, colors, capacity, cursor: 0, anchor: 0, active: false };
}

function beginPool(pool: WildlifePool, anchor: number) {
    pool.cursor = 0;
    pool.anchor = anchor;
    pool.mesh.position.x = anchor;
}

// Instance = T(x, y, z) · Rz(angle) · S(sx, sy, sz), colour (r, g, b).
function put(
    pool: WildlifePool,
    x: number,
    y: number,
    z: number,
    angle: number,
    sx: number,
    sy: number,
    sz: number,
    r: number,
    g: number,
    b: number
) {
    const index = pool.cursor;
    if (index >= pool.capacity) return;
    pool.cursor = index + 1;
    const m = pool.matrices,
        o = index * 16;
    const c = angle === 0 ? 1 : Math.cos(angle),
        s = angle === 0 ? 0 : Math.sin(angle);
    m[o] = c * sx;
    m[o + 1] = s * sx;
    m[o + 2] = 0;
    m[o + 3] = 0;
    m[o + 4] = -s * sy;
    m[o + 5] = c * sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = 0;
    m[o + 9] = 0;
    m[o + 10] = sz;
    m[o + 11] = 0;
    m[o + 12] = x - pool.anchor;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const k = index * 3;
    pool.colors[k] = r;
    pool.colors[k + 1] = g;
    pool.colors[k + 2] = b;
}

// A part at local offset (ox, oy) of a body at (cx, cy) rotated by (c, s).
function putPart(
    pool: WildlifePool,
    tint: Ink,
    cx: number,
    cy: number,
    z: number,
    c: number,
    s: number,
    angle: number,
    ox: number,
    oy: number,
    extra: number,
    sx: number,
    sy: number,
    sz: number
) {
    put(pool, cx + ox * c - oy * s, cy + ox * s + oy * c, z, angle + extra, sx, sy, sz, tint.r, tint.g, tint.b);
}

function finishPool(pool: WildlifePool) {
    const mesh = pool.mesh;
    if (pool.cursor === 0) {
        if (!pool.active) return;
        pool.active = false;
        pool.matrices.fill(0, 0, 15);
        mesh.count = 1;
        mesh.visible = false;
        mesh.instanceMatrix.needsUpdate = true;
        return;
    }
    pool.active = true;
    mesh.count = pool.cursor;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// Bird: a thin V (two triangles, 4 vertices) in the XY plane; the instance's
// y scale flaps it (negative = wings down), so the material is double-sided.
function createBirdGeometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array([0, 0.05, 0, 0, -0.05, 0, -0.5, 0.2, 0, 0.5, 0.2, 0]), 3)
    );
    geometry.setIndex([2, 1, 0, 0, 1, 3]);
    return geometry;
}

function colour(hex: number): Ink {
    const value = new THREE.Color(hex);
    return { r: value.r, g: value.g, b: value.b };
}

function ink(): Ink {
    return { r: 0, g: 0, b: 0 };
}

function mixInk(out: Ink, a: Ink, b: Ink, t: number): Ink {
    out.r = a.r + (b.r - a.r) * t;
    out.g = a.g + (b.g - a.g) * t;
    out.b = a.b + (b.b - a.b) * t;
    return out;
}

export function createWildlife(state: JourneyState): WildlifeSystem | null {
    if (state.wildlife) disposeWildlife(state);
    const scene = state.scene;
    if (!scene) return null;
    const birdGeometry = createBirdGeometry();
    const birdMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false });
    const moteGeometry = new THREE.PlaneGeometry(1, 1);
    const moteMaterial = new THREE.MeshBasicNodeMaterial({
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
    });
    // Same soft disc as Particles.js; non-uniform instance scale turns it into
    // soft streaks (constellation lines) and curtains (moon veil).
    moteMaterial.opacityNode = smoothstep(0.5, 0.12, length(uv().sub(vec2(0.5))));
    const figureGeometry = new THREE.OctahedronGeometry(0.5, 0);
    const figureMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    const birds = createPool(birdGeometry, birdMaterial, WILDLIFE_CAPACITY.birds, 'JourneyWildlifeBirds');
    const motes = createPool(moteGeometry, moteMaterial, WILDLIFE_CAPACITY.motes, 'JourneyWildlifeMotes');
    const figures = createPool(figureGeometry, figureMaterial, WILDLIFE_CAPACITY.figures, 'JourneyWildlifeFigures');
    const palette = {} as Record<PaletteKey, Ink>;
    for (const [name, hex] of Object.entries(PALETTE_HEX) as [PaletteKey, number][]) palette[name] = colour(hex);
    const moteCells = WILDLIFE_CAPACITY.motes;
    const wildlife: WildlifeSystem = {
        meshes: [birds.mesh, motes.mesh, figures.mesh],
        birds,
        motes,
        figures,
        pools: [birds, motes, figures],
        geometries: [birdGeometry, moteGeometry, figureGeometry],
        materials: [birdMaterial, moteMaterial, figureMaterial],
        palette,
        disposed: false,
        time: 0,
        lastX: state.x ?? 0,
        seed: -1,
        conditions: createConditions(),
        plan: createFaunaPlan(),
        planWeather: 'clear',
        stormW: 0,
        mistW: 0,
        drizzleW: 0,
        dayW: 1,
        haze: 0,
        memory: new Array(8).fill('clear'),
        memoryTag: new Int32Array(8).fill(-1),
        frame: { camX: 0, camY: 0, camZ: 32, halfW: 16, halfH: 9, upX: 0, upY: 1, upZ: 0 },
        flockLive: 0,
        perchGround: 0,
        flush: { active: false, act: -1, x: 0, y: 0, count: 0, start: 0 },
        fennec: { phase: 0, act: -1, x: 0, start: 0, speed: 0, stride: 0 },
        skinkGround: new Float32Array(MAX_SKINKS),
        skinkDart: new Float32Array(MAX_SKINKS).fill(-1),
        moteKey: new Float64Array(moteCells).fill(NaN),
        moteGround: new Float32Array(moteCells),
        moteSpacing: 0,
        // Public event state (UiAgent hints, ProgressionAgent journal, diagnostics).
        event: null,
        eventAct: -1,
        eventAge: 0,
        eventSeconds: 0,
        eventVariant: 0,
        eventCamX: 0,
        eventX: 0,
        lastEvent: null,
        sightings: 0,
        checkedAct: -1,
        sfx: { kind: '' },
        flowerX: new Float32Array(FLOWERS),
        flowerY: new Float32Array(FLOWERS),
        flowerZ: new Float32Array(FLOWERS),
        instances: 0,
        draws: 0,
        // Effects tier fauna density (RenderQuality.EFFECT_TIERS: 1 full, 0.5 reduced),
        // read every frame from state.performance.tier: flock, perch, skinks, motes.
        density: 1,
        inks: {
            bird: ink(),
            crane: ink(),
            fur: ink(),
            skink: ink(),
            whale: ink(),
            walker: ink(),
            stem: ink(),
            petal: ink(),
            temp: ink(),
        },
    };
    for (const pool of wildlife.pools) scene.add(pool.mesh);
    state.wildlife = wildlife;
    return wildlife;
}

export function disposeWildlife(state: JourneyState) {
    const wildlife = wildlifeOf(state);
    if (!wildlife) return;
    wildlife.disposed = true;
    for (const pool of wildlife.pools) {
        pool.mesh.removeFromParent?.();
        pool.mesh.dispose?.();
    }
    for (const geometry of wildlife.geometries) geometry.dispose();
    for (const material of wildlife.materials) material.dispose();
    state.wildlife = null;
}

function resetTransient(wildlife: WildlifeSystem) {
    wildlife.event = null;
    wildlife.eventAct = -1;
    wildlife.eventAge = 0;
    wildlife.checkedAct = -1;
    wildlife.flush.active = false;
    wildlife.flush.act = -1;
    wildlife.fennec.phase = 0;
    wildlife.fennec.act = -1;
    wildlife.plan.act = -1;
    wildlife.flockLive = 0;
    wildlife.memoryTag.fill(-1);
}

function readConditions(state: JourneyState, wildlife: WildlifeSystem, act: number) {
    const c = wildlife.conditions,
        weather = state.weather ?? null;
    const clock = state.environment?.clock;
    c.night = clock?.night ?? state.environment?.shared?.nightFactor?.value ?? 0;
    c.sunset = clock?.sunset ?? 0;
    c.dawn = clock?.dawn ?? 0;
    c.weather = dominantWeather(weather);
    c.visibility = weather && Number.isFinite(weather.visibility) ? weather.visibility : 1;
    const slot = (act - 1) & 7;
    c.previous = act > 0 && wildlife.memoryTag[slot] === act - 1 ? wildlife.memory[slot] : 'clear';
    wildlife.stormW = weatherWeight(weather, 'sandstorm');
    wildlife.mistW = weatherWeight(weather, 'mist');
    wildlife.drizzleW = weatherWeight(weather, 'drizzle');
    wildlife.dayW = dayFactor(c.night);
    wildlife.haze = Math.max(0, Math.min(0.6, (1 - c.visibility) * 0.9));
}

// The dominant weather in the middle of each act, for "after the rain" events.
function recordWeather(wildlife: WildlifeSystem, act: number, local: number) {
    const slot = act & 7;
    if (local >= ACT_LENGTH / 2 && wildlife.memoryTag[slot] !== act) {
        wildlife.memoryTag[slot] = act;
        wildlife.memory[slot] = wildlife.conditions.weather;
    }
}

function moodAt(state: JourneyState, level: JourneyLevel, x: number) {
    if (state.sequence?.actAt) return state.sequence.actAt(x).name ?? '';
    return worldAct(level.id, x).name;
}

function planAct(state: JourneyState, wildlife: WildlifeSystem, seed: number, act: number, fallback: JourneyLevel) {
    const plan = wildlife.plan,
        c = wildlife.conditions;
    const mid = act * ACT_LENGTH + ACT_LENGTH / 2;
    const level = levelAt(state, mid) ?? fallback;
    const fresh = plan.act !== act || wildlife.seed !== seed;
    c.mood = moodAt(state, level, mid);
    faunaPlan(seed, biomeKind(level.id), act, c, plan);
    wildlife.seed = seed;
    wildlife.planWeather = c.weather;
    wildlife.perchGround = plan.perch ? terrainHeight(state, plan.perchX) : 0;
    for (let index = 0; index < plan.skinks && index < MAX_SKINKS; index++) {
        wildlife.skinkGround[index] = terrainHeight(state, skinkX(plan, index));
        if (fresh) wildlife.skinkDart[index] = -1;
    }
}

// A planned count at a density (0..1]: at least one when any was planned.
function scaled(count: number, density: number) {
    return density >= 1 || count <= 0 ? count : Math.max(1, Math.round(count * density));
}

function skinkX(plan: FaunaPlan, index: number) {
    return plan.skinkX + index * 3.1 + jitter(index + 20, 0) * 1.2;
}

function readFrame(camera: OrthographicCamera, wildlife: WildlifeSystem): WildlifeFrame {
    const frame = wildlife.frame,
        zoom = camera.zoom || 1;
    frame.camX = camera.position.x;
    frame.camY = camera.position.y;
    frame.camZ = camera.position.z;
    frame.halfW = Math.abs(camera.right - camera.left) / 2 / zoom || 16;
    frame.halfH = Math.abs(camera.top - camera.bottom) / 2 / zoom || 9;
    const e = camera.matrixWorld?.elements;
    const upY = e ? e[5] : 1;
    frame.upX = e && Math.abs(upY) > 0.2 ? e[4] : 0;
    frame.upY = e && Math.abs(upY) > 0.2 ? upY : 1;
    frame.upZ = e && Math.abs(upY) > 0.2 ? e[6] : 0;
    return frame;
}

// World y that shows at screen height v (fraction of the half view, 0 = centre,
// +1 = top) for a point at (x, z): accounts for the camera pitch.
function skyY(frame: WildlifeFrame, x: number, v: number, z: number) {
    return frame.camY + (v * frame.halfH - (x - frame.camX) * frame.upX - (z - frame.camZ) * frame.upZ) / frame.upY;
}

function onScreen(frame: WildlifeFrame, x: number, margin: number) {
    return x > frame.camX - frame.halfW - margin && x < frame.camX + frame.halfW + margin;
}

// Silhouette ink: base -> dark by `dark`, then toward the fog colour by `haze`.
function shade(out: Ink, fog: Ink, base: Ink, dark: Ink, darkness: number, haze: number): Ink {
    mixInk(out, base, dark, Math.max(0, Math.min(1, darkness)));
    return mixInk(out, out, fog, Math.max(0, Math.min(0.97, haze)));
}

export function updateWildlife(state: JourneyState, delta: number) {
    const wildlife = wildlifeOf(state),
        camera = state.camera,
        level = state.level;
    if (!wildlife || wildlife.disposed || !camera || !level) return;
    const dt = state.paused ? 0 : Math.max(0, Math.min(Number(delta) || 0, 0.05));
    wildlife.time += dt;
    const density = state.performance?.tier?.wildlife;
    wildlife.density = density > 0 && density < 1 ? density : 1;
    const x = Number.isFinite(state.x) ? state.x : 0;
    if (x < wildlife.lastX - 20) resetTransient(wildlife);
    wildlife.lastX = x;
    const act = Math.max(0, Math.floor(x / ACT_LENGTH));
    const local = x - act * ACT_LENGTH;
    const seed = (state.runSeed ?? 0) >>> 0;
    readConditions(state, wildlife, act);
    recordWeather(wildlife, act, local);
    // Re-plan when the act or seed changes, and once more if the weather cell
    // settled on another kind after the boundary ramp (act-local 48).
    if (
        act !== wildlife.plan.act ||
        seed !== wildlife.seed ||
        (local >= 48 && wildlife.conditions.weather !== wildlife.planWeather)
    )
        planAct(state, wildlife, seed, act, level);
    const frame = readFrame(camera, wildlife);
    triggerEvent(state, wildlife, seed, act, local, frame);
    advanceEvent(wildlife, dt);

    const anchor = Math.round(frame.camX);
    beginPool(wildlife.birds, anchor);
    beginPool(wildlife.motes, anchor);
    beginPool(wildlife.figures, anchor);
    const fog = state.environment?.fogColor ?? state.scene?.fog?.color ?? FALLBACK_FOG;
    drawFlock(wildlife, frame, fog, dt);
    drawPerch(state, wildlife, frame, fog, x);
    drawFennec(state, wildlife, frame, fog, x, dt);
    drawSkinks(state, wildlife, frame, fog, x);
    drawMotes(state, wildlife, frame, x);
    if (wildlife.event) drawEvent(state, wildlife, frame, fog, x);
    finishPool(wildlife.birds);
    finishPool(wildlife.motes);
    finishPool(wildlife.figures);
    wildlife.instances = wildlife.birds.cursor + wildlife.motes.cursor + wildlife.figures.cursor;
    wildlife.draws =
        Number(wildlife.birds.cursor > 0) + Number(wildlife.motes.cursor > 0) + Number(wildlife.figures.cursor > 0);
}

// ---------------------------------------------------------------------------
// Rare events

function triggerEvent(
    state: JourneyState,
    wildlife: WildlifeSystem,
    seed: number,
    act: number,
    local: number,
    frame: WildlifeFrame
) {
    if (!state.playing || state.finished || state.paused || wildlife.checkedAct === act) return;
    if (local < EVENT_WINDOW.start || local >= EVENT_WINDOW.end) return;
    wildlife.checkedAct = act;
    if (wildlife.event) return;
    const id = eventPlan(seed, wildlife.plan.biome, act, wildlife.conditions);
    if (!id) return;
    wildlife.event = RARE[id].seconds > 0 ? id : null;
    wildlife.eventAct = act;
    wildlife.eventAge = 0;
    wildlife.eventSeconds = RARE[id].seconds;
    wildlife.eventVariant = eventVariant(seed, act);
    wildlife.eventCamX = frame.camX;
    wildlife.eventX = state.x;
    wildlife.lastEvent = id;
    wildlife.sightings++;
    if (id === 'bloom') {
        for (let index = 0; index < FLOWERS; index++) {
            const fx = state.x + 12 + index * 6 + jitter(index + 30, 0) * 3;
            wildlife.flowerX[index] = fx;
            wildlife.flowerY[index] = terrainHeight(state, fx);
            wildlife.flowerZ[index] = Z.flowers - jitter(index + 30, 1) * 3.2;
        }
    }
    wildlife.sfx.kind = id;
    playSfx(state, 'rareEvent', wildlife.sfx);
}

function advanceEvent(wildlife: WildlifeSystem, dt: number) {
    if (!wildlife.event) return;
    wildlife.eventAge += dt;
    if (wildlife.eventAge >= wildlife.eventSeconds) wildlife.event = null;
}

function drawEvent(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const env = eventEnvelope(wildlife.eventAge, wildlife.eventSeconds);
    switch (wildlife.event) {
        case 'leviathan':
            drawLeviathans(wildlife, frame, fog, env);
            break;
        case 'cranes':
            drawCranes(wildlife, frame, fog, env);
            break;
        case 'fogbow':
            drawFogbow(wildlife, frame, env);
            break;
        case 'caravan':
            drawCaravan(state, wildlife, frame, fog, env);
            break;
        case 'bloom':
            drawBloom(wildlife, frame, fog, x);
            break;
        case 'moonVeil':
            drawMoonVeil(wildlife, frame, env);
            break;
        case 'constellation':
            drawConstellation(wildlife, frame, env);
            break;
        default:
            break;
    }
}

// Les baleines de sable: 2-3 whales breach twice each far behind the dunes,
// sand pouring off their backs and a plume at the crest of each arc.
function drawLeviathans(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, env: number) {
    const p = wildlife.palette,
        age = wildlife.eventAge,
        motes = wildlife.motes;
    const count = wildlife.eventVariant > 0.55 ? 3 : 2;
    const shift = -(frame.camX - wildlife.eventCamX) * WHALE_PARALLAX;
    const whale = shade(
        wildlife.inks.whale,
        fog,
        p.whale,
        p.birdNight,
        wildlife.conditions.night * 0.6,
        1 - (1 - (0.42 + wildlife.haze)) * env
    );
    for (let w = 0; w < count; w++) {
        const cycle = (age - 1 - w * 2.2) / 7.5;
        if (cycle < 0 || cycle >= 2) continue;
        const breach = Math.floor(cycle),
            phase = cycle - breach;
        const size = 1.25 - w * 0.2;
        const wx = frame.camX + (0.12 + w * 0.3 + breach * 0.12) * frame.halfW + shift + phase * 5;
        const wy = skyY(frame, wx, -0.6 + 0.8 * Math.sin(Math.PI * phase), Z.whales);
        const angle = (0.5 - phase) * 1.2,
            c = Math.cos(angle),
            s = Math.sin(angle);
        const figures = wildlife.figures;
        putPart(figures, whale, wx, wy, Z.whales, c, s, angle, 0, 0, 0, 4.4 * size, 1.05 * size, 1.2 * size);
        putPart(
            figures,
            whale,
            wx,
            wy,
            Z.whales,
            c,
            s,
            angle,
            1.7 * size,
            0.12 * size,
            0,
            1.5 * size,
            0.85 * size,
            1 * size
        );
        putPart(
            figures,
            whale,
            wx,
            wy,
            Z.whales,
            c,
            s,
            angle,
            0.1 * size,
            0.62 * size,
            -0.35,
            0.55 * size,
            0.8 * size,
            0.3 * size
        );
        putPart(
            figures,
            whale,
            wx,
            wy,
            Z.whales,
            c,
            s,
            angle,
            -2.55 * size,
            0.12 * size,
            0.5 * Math.sin(phase * TAU),
            1.2 * size,
            0.32 * size,
            0.9 * size
        );
        const lift = Math.sin(Math.PI * phase);
        for (let d = 0; d < 6; d++) {
            const fall = ((age * 1.3 + d * 0.37) % 1) * 1.6;
            const ox = (-1.6 + d * 0.62) * size,
                oy = 0.5 * size - fall;
            const k = env * 0.16 * lift * (1 - fall / 1.6);
            put(
                motes,
                wx + ox * c - oy * s,
                wy + ox * s + oy * c,
                Z.whales + 0.5,
                0,
                0.7,
                0.9,
                1,
                p.spray.r * k,
                p.spray.g * k,
                p.spray.b * k
            );
        }
        if (phase > 0.35 && phase < 0.8) {
            const rise = (phase - 0.35) / 0.45,
                k = env * 0.14 * (1 - rise);
            const ox = 1.9 * size,
                oy = 0.7 * size + rise * 2.4;
            put(
                motes,
                wx + ox * c - oy * s,
                wy + ox * s + oy * c,
                Z.whales + 0.5,
                0,
                0.8 + rise * 2.2,
                1 + rise * 2.6,
                1,
                p.spray.r * k,
                p.spray.g * k,
                p.spray.b * k
            );
        }
    }
}

// Migration des grues: two "<" formations crossing the far sky, right to left.
function drawCranes(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, env: number) {
    const p = wildlife.palette,
        t = wildlife.time,
        age = wildlife.eventAge,
        seconds = wildlife.eventSeconds;
    const crane = shade(
        wildlife.inks.crane,
        fog,
        p.crane,
        p.birdNight,
        wildlife.conditions.night * 0.7,
        1 - (1 - (0.35 + wildlife.haze)) * env
    );
    for (let formation = 0; formation < 2; formation++) {
        const size = formation === 0 ? 7 : 5 + Math.round(wildlife.eventVariant * 4);
        const u = 1.3 - ((age - formation * 3) / seconds) * 2.9;
        const lead = frame.camX + u * frame.halfW;
        const baseY = skyY(frame, lead, 0.5 + formation * 0.18, Z.sky);
        for (let j = 0; j < size; j++) {
            const rank = (j + 1) >> 1,
                side = j === 0 ? 0 : j % 2 ? 1 : -1;
            const bx = lead + rank * 0.8;
            const by = baseY + side * rank * 0.3 + Math.sin(t * 0.4 + formation) * 0.2;
            if (!onScreen(frame, bx, 2)) continue;
            const flap = Math.sin(t * 4.6 - rank * 0.7 + formation);
            put(wildlife.birds, bx, by, Z.sky, 0, 0.66, 0.66 * (0.2 + 0.8 * flap), 0.66, crane.r, crane.g, crane.b);
        }
    }
}

// Arc de brume: a pale white bow of overlapping soft streaks, camera-anchored
// (anti-solar, so it travels with the viewer).
function drawFogbow(wildlife: WildlifeSystem, frame: WildlifeFrame, env: number) {
    const p = wildlife.palette.fogbow;
    const cx = frame.camX + 0.18 * frame.halfW,
        radius = 1.05 * frame.halfH;
    const cy = skyY(frame, cx, -0.62, Z.sky);
    for (let index = 0; index < 22; index++) {
        const theta = Math.PI * (0.12 + (0.76 * index) / 21);
        const k = env * 0.055 * (0.7 + 0.3 * Math.sin(theta));
        put(
            wildlife.motes,
            cx + Math.cos(theta) * radius * 1.25,
            cy + Math.sin(theta) * radius,
            Z.sky,
            theta + Math.PI / 2,
            3.4,
            1.1,
            1,
            p.r * k,
            p.g * k,
            p.b * k
        );
    }
}

// Caravane de lanternes: walkers on the backdrop ground ahead, lanterns swinging.
function drawCaravan(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, env: number) {
    const p = wildlife.palette,
        t = wildlife.time,
        age = wildlife.eventAge;
    const walker = shade(
        wildlife.inks.walker,
        fog,
        p.walker,
        p.birdNight,
        wildlife.conditions.night * 0.3,
        1 - (1 - (0.2 + wildlife.haze)) * env
    );
    const start = wildlife.eventX + 24 + wildlife.eventVariant * 6;
    let passed = true;
    for (let index = 0; index < WALKERS; index++) {
        const wx = start + index * 1.35 + age * 1.1;
        if (wx > frame.camX - frame.halfW - 3) passed = false;
        if (!onScreen(frame, wx, 2)) continue;
        const ground = terrainHeight(state, wx) - 0.1;
        const bob = Math.abs(Math.sin(age * 4 + index * 1.3)) * 0.05;
        const figures = wildlife.figures;
        put(figures, wx, ground + 0.36 + bob, Z.caravan, 0, 0.3, 0.72, 0.3, walker.r, walker.g, walker.b);
        put(figures, wx + 0.03, ground + 0.78 + bob, Z.caravan, 0, 0.17, 0.2, 0.17, walker.r, walker.g, walker.b);
        put(figures, wx - 0.15, ground + 0.54 + bob, Z.caravan, 0.2, 0.28, 0.3, 0.28, walker.r, walker.g, walker.b);
        if (index % 2 === 0) {
            const k = env * 0.75 * (0.85 + 0.15 * Math.sin(t * 2.7 + index));
            put(
                wildlife.motes,
                wx + 0.24 + Math.sin(age * 4 + index) * 0.04,
                ground + 0.62 + bob,
                Z.caravan + 0.3,
                0,
                0.3,
                0.3,
                1,
                p.lantern.r * k,
                p.lantern.g * k,
                p.lantern.b * k
            );
        }
    }
    if (passed && age > 2) wildlife.event = null;
}

// Floraison: after the rain, flowers open on the backdrop as the rider nears.
function drawBloom(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const p = wildlife.palette,
        t = wildlife.time;
    const stem = shade(
        wildlife.inks.stem,
        fog,
        p.stem,
        p.birdNight,
        wildlife.conditions.night * 0.5,
        0.1 + wildlife.haze
    );
    const petal = wildlife.inks.petal;
    let passed = true;
    for (let index = 0; index < FLOWERS; index++) {
        const fx = wildlife.flowerX[index];
        if (fx > frame.camX - frame.halfW - 2) passed = false;
        if (!onScreen(frame, fx, 1)) continue;
        const open = smooth(x, fx - 20, fx - 12);
        if (open <= 0) continue;
        const fy = wildlife.flowerY[index],
            fz = wildlife.flowerZ[index];
        const sway = Math.sin(t * 1.3 + index * 1.7) * 0.12;
        put(wildlife.figures, fx, fy + 0.2 * open, fz, sway * 0.5, 0.035, 0.42 * open, 0.035, stem.r, stem.g, stem.b);
        const tone = index % 3 === 0 ? p.petalA : index % 3 === 1 ? p.petalB : p.petalC;
        shade(petal, fog, tone, p.birdNight, wildlife.conditions.night * 0.5, 0.08 + wildlife.haze);
        put(
            wildlife.figures,
            fx + sway * 0.2,
            fy + 0.44 * open,
            fz,
            sway,
            0.22 * open,
            0.15 * open,
            0.22 * open,
            petal.r,
            petal.g,
            petal.b
        );
    }
    if (passed) wildlife.event = null;
}

// Voile de lune: slow pale curtains of violet and teal light.
function drawMoonVeil(wildlife: WildlifeSystem, frame: WildlifeFrame, env: number) {
    const p = wildlife.palette,
        t = wildlife.time;
    for (let index = 0; index < 7; index++) {
        const tone = index % 2 ? p.veilB : p.veilA;
        const px = frame.camX + (-0.7 + index * 0.26) * frame.halfW + Math.sin(t * 0.13 + index) * 0.9;
        const py = skyY(frame, px, 0.5 + jitter(index + 40, 0) * 0.12, Z.sky);
        const k = env * 0.09 * (0.6 + 0.4 * Math.sin(t * 0.45 + index * 1.7));
        put(
            wildlife.motes,
            px,
            py,
            Z.sky,
            Math.sin(t * 0.21 + index * 0.9) * 0.07,
            1.5 + jitter(index + 40, 1),
            7.5 + jitter(index + 40, 2) * 3,
            1,
            tone.r * k,
            tone.g * k,
            tone.b * k
        );
    }
}

// Constellation du veilleur: an arch and a small rider, one line at a time.
const STARS = Object.freeze([-1, 0, -0.71, 0.71, 0, 1, 0.71, 0.71, 1, 0, -0.2, -0.38, 0.25, -0.28]);
const LINES = Object.freeze([0, 1, 1, 2, 2, 3, 3, 4, 5, 6]);

function drawConstellation(wildlife: WildlifeSystem, frame: WildlifeFrame, env: number) {
    const p = wildlife.palette.star,
        t = wildlife.time,
        age = wildlife.eventAge;
    const cx = frame.camX + 0.3 * frame.halfW,
        radius = 0.28 * frame.halfH;
    const cy = skyY(frame, cx, 0.42, Z.sky);
    for (let index = 0; index < 7; index++) {
        const appear = smooth(age, 1 + index * 1.2, 1.6 + index * 1.2);
        if (appear <= 0) continue;
        const k = env * appear * 0.8 * (0.8 + 0.2 * Math.sin(t * 1.9 + index));
        put(
            wildlife.motes,
            cx + STARS[index * 2] * radius,
            cy + STARS[index * 2 + 1] * radius,
            Z.sky,
            0,
            0.32,
            0.32,
            1,
            p.r * k,
            p.g * k,
            p.b * k
        );
    }
    for (let line = 0; line < LINES.length / 2; line++) {
        const a = LINES[line * 2],
            b = LINES[line * 2 + 1];
        const begin = 1.9 + Math.max(a, b) * 1.2;
        const progress = smooth(age, begin, begin + 0.9);
        if (progress <= 0) continue;
        const ax = cx + STARS[a * 2] * radius,
            ay = cy + STARS[a * 2 + 1] * radius;
        const dx = (STARS[b * 2] - STARS[a * 2]) * radius,
            dy = (STARS[b * 2 + 1] - STARS[a * 2 + 1]) * radius;
        const span = Math.hypot(dx, dy) * progress,
            k = env * 0.3;
        put(
            wildlife.motes,
            ax + (dx * progress) / 2,
            ay + (dy * progress) / 2,
            Z.sky,
            Math.atan2(dy, dx),
            span,
            0.08,
            1,
            p.r * k,
            p.g * k,
            p.b * k
        );
    }
}

// ---------------------------------------------------------------------------
// Fauna

const FLAP_RATE: Readonly<Record<string, number>> = Object.freeze({ desert: 10, canyon: 13, oasis: 11, ruins: 7 });

// A far flock on the mid-ridge layer, drifting on a Lissajous path.
function drawFlock(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, dt: number) {
    const plan = wildlife.plan,
        t = wildlife.time;
    const target = plan.flock * wildlife.dayW * (1 - wildlife.stormW) * wildlife.density;
    // Counts ease (a weather or dusk change thins the flock instead of popping it).
    wildlife.flockLive += (target - wildlife.flockLive) * Math.min(1, dt * 1.5);
    if (dt === 0 && wildlife.flockLive === 0) wildlife.flockLive = target;
    const live = wildlife.flockLive;
    if (live < 0.02) return;
    const cx = frame.camX + (plan.flockAnchor - frame.camX) * FLOCK_PARALLAX;
    if (!onScreen(frame, cx, 5)) return;
    const cy = skyY(frame, cx, 0.3 + plan.flockHeight * 0.3, Z.flock);
    const p = wildlife.palette;
    const bird = shade(wildlife.inks.bird, fog, p.bird, p.birdNight, wildlife.conditions.night, 0.3 + wildlife.haze);
    const rate = FLAP_RATE[plan.biome] ?? 10;
    const span = plan.biome === 'canyon' ? 0.46 : plan.biome === 'ruins' ? 0.56 : 0.5;
    const count = Math.ceil(live);
    for (let index = 0; index < count; index++) {
        const show = Math.min(1, live - index);
        const phase = jitter(index, 2) * TAU;
        const bx = cx + (jitter(index, 0) - 0.5) * 5 + Math.sin(t * 0.45 + phase) * 0.7;
        const by = cy + (jitter(index, 1) - 0.5) * 1.6 + Math.sin(t * 0.7 + phase * 1.3) * 0.35;
        // Glide now and then: the flap amplitude breathes per bird.
        const glide = 0.5 + 0.5 * Math.sin(t * 0.6 + phase);
        const flap = Math.sin(t * rate + phase) * (glide > 0.8 ? 0.25 : 1);
        const size = span * (0.85 + jitter(index, 3) * 0.3) * show;
        put(
            wildlife.birds,
            bx,
            by,
            Z.flock,
            Math.sin(t * 0.5 + phase) * 0.15,
            size,
            size * (0.3 + 0.7 * flap),
            size,
            bird.r,
            bird.g,
            bird.b
        );
    }
}

// A perched group on the backdrop that bursts up and away when the rider nears.
function drawPerch(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const plan = wildlife.plan,
        flush = wildlife.flush,
        t = wildlife.time,
        p = wildlife.palette;
    const bird = shade(wildlife.inks.temp, fog, p.bird, p.birdNight, wildlife.conditions.night, 0.12 + wildlife.haze);
    const perch = scaled(plan.perch, wildlife.density);
    if (perch > 0 && flush.act !== plan.act && wildlife.dayW > 0.3 && wildlife.stormW < 0.3) {
        if (state.playing && x > plan.perchX - 12) {
            flush.active = true;
            flush.act = plan.act;
            flush.x = plan.perchX;
            flush.y = wildlife.perchGround;
            flush.count = perch;
            flush.start = t;
        } else if (onScreen(frame, plan.perchX, 2)) {
            for (let index = 0; index < perch; index++) {
                const phase = jitter(index + 8, 2) * TAU;
                const hop = Math.pow(Math.max(0, Math.sin(t * 2.3 + phase * 7)), 8) * 0.08;
                put(
                    wildlife.birds,
                    plan.perchX + (index - perch / 2) * 0.34 + jitter(index + 8, 0) * 0.12,
                    wildlife.perchGround + 0.07 + hop,
                    Z.perch,
                    0,
                    0.26,
                    -0.3,
                    0.26,
                    bird.r,
                    bird.g,
                    bird.b
                );
            }
        }
    }
    if (!flush.active) return;
    const age = t - flush.start;
    if (age > FLUSH_SECONDS) {
        flush.active = false;
        return;
    }
    for (let index = 0; index < flush.count; index++) {
        const phase = jitter(index + 8, 2) * TAU,
            delay = jitter(index + 8, 3) * 0.18;
        const a = Math.max(0, age - delay);
        const vx = 3 + jitter(index + 8, 1) * 3,
            vy = 6 + jitter(index + 8, 0) * 2;
        const flap = a > 0 ? Math.sin(t * 16 + phase) : -0.3;
        const size = 0.28 + Math.min(1, a) * 0.08;
        put(
            wildlife.birds,
            flush.x + (index - flush.count / 2) * 0.34 + vx * a,
            flush.y + 0.07 + vy * a - 0.9 * a * a,
            Z.perch - 2.2 * a,
            0.25 * Math.sin(a * 3 + phase),
            size,
            size * (0.3 + 0.7 * flap),
            size,
            bird.r,
            bird.g,
            bird.b
        );
    }
}

// Fennec: watches from a crest behind the lane, trots ahead of the rider for
// 2.4 s (never closer than 2.5 u on screen), then dives behind a dune.
function drawFennec(
    state: JourneyState,
    wildlife: WildlifeSystem,
    frame: WildlifeFrame,
    fog: Ink,
    x: number,
    dt: number
) {
    const plan = wildlife.plan,
        fennec = wildlife.fennec,
        c = wildlife.conditions,
        t = wildlife.time;
    if (fennec.phase === 0 && plan.fennec && fennec.act !== plan.act) {
        const lit = (c.sunset > 0.2 || c.dawn > 0.2) && c.night < 0.6 && wildlife.stormW < 0.3 && c.visibility > 0.6;
        if (x >= plan.fennecX - 7 || (!lit && x > plan.fennecX - 30)) fennec.act = plan.act;
        else if (lit && x > plan.fennecX - 30) {
            fennec.phase = 1;
            fennec.act = plan.act;
            fennec.x = plan.fennecX;
            fennec.start = t;
            fennec.speed = 0;
            fennec.stride = 0;
        }
    }
    if (fennec.phase === 0) return;
    const age = t - fennec.start;
    if (fennec.phase === 1 && x > fennec.x - 7) {
        fennec.phase = 2;
        fennec.start = t;
    } else if (fennec.phase === 2 && age > 2.4) {
        fennec.phase = 3;
        fennec.start = t;
    } else if (fennec.phase === 3 && age > 0.7) {
        fennec.phase = 0;
        return;
    }
    if (fennec.phase >= 2) {
        const riderSpeed = Math.max(4, Math.min(30, state.speed || 8));
        const target = fennec.phase === 2 ? riderSpeed * 1.02 + 0.5 : riderSpeed * 0.6;
        fennec.speed += (target - fennec.speed) * Math.min(1, dt * 5);
        fennec.x += fennec.speed * dt;
        if (fennec.phase === 2) fennec.x = Math.max(fennec.x, x + 2.5);
        fennec.stride += fennec.speed * dt;
    }
    if (!onScreen(frame, fennec.x, 2)) return;
    const p = wildlife.palette;
    const fur = shade(
        wildlife.inks.fur,
        fog,
        p.fur,
        p.furDusk,
        c.sunset * 0.5 + c.night * 0.8 + c.dawn * 0.3,
        0.1 + wildlife.haze
    );
    const dive = fennec.phase === 3 ? smooth(t - fennec.start, 0, 0.7) : 0;
    const z = Z.fennec - dive * 4;
    const ground = terrainHeight(state, fennec.x) - dive * 1.4;
    const figures = wildlife.figures,
        size = 1.15;
    if (fennec.phase === 1) {
        const look = Math.sin(t * 1.7) * 0.06;
        const bx = fennec.x,
            by = ground;
        putPart(figures, fur, bx, by, z, 1, 0, 0, 0, 0.3 * size, 0.5, 0.56 * size, 0.24 * size, 0.2 * size);
        putPart(figures, fur, bx, by, z, 1, 0, 0, 0.2 * size, 0.6 * size, look, 0.24 * size, 0.2 * size, 0.18 * size);
        putPart(figures, fur, bx, by, z, 1, 0, 0, 0.17 * size, 0.8 * size, -0.2, 0.07 * size, 0.22 * size, 0.05 * size);
        putPart(figures, fur, bx, by, z, 1, 0, 0, 0.26 * size, 0.8 * size, 0.15, 0.07 * size, 0.22 * size, 0.05 * size);
        putPart(
            figures,
            fur,
            bx,
            by,
            z,
            1,
            0,
            0,
            -0.36 * size,
            0.08 * size,
            -0.1 + look,
            0.36 * size,
            0.12 * size,
            0.12 * size
        );
        putPart(figures, fur, bx, by, z, 1, 0, 0, 0.16 * size, 0.14 * size, 0, 0.06 * size, 0.28 * size, 0.06 * size);
        putPart(
            figures,
            fur,
            bx,
            by,
            z,
            1,
            0,
            0,
            -0.12 * size,
            0.08 * size,
            1.2,
            0.06 * size,
            0.16 * size,
            0.06 * size
        );
        return;
    }
    const cycle = fennec.stride * (TAU / 0.9);
    const bob = Math.abs(Math.sin(cycle)) * 0.04 * size;
    const by = ground + bob;
    putPart(figures, fur, fennec.x, by, z, 1, 0, 0, 0, 0.32 * size, 0, 0.62 * size, 0.22 * size, 0.2 * size);
    putPart(figures, fur, fennec.x, by, z, 1, 0, 0, 0.38 * size, 0.44 * size, 0, 0.24 * size, 0.2 * size, 0.18 * size);
    putPart(figures, fur, fennec.x, by, z, 1, 0, 0, 0.52 * size, 0.4 * size, 0, 0.12 * size, 0.08 * size, 0.08 * size);
    putPart(
        figures,
        fur,
        fennec.x,
        by,
        z,
        1,
        0,
        0,
        0.33 * size,
        0.62 * size,
        -0.25,
        0.07 * size,
        0.22 * size,
        0.05 * size
    );
    putPart(
        figures,
        fur,
        fennec.x,
        by,
        z,
        1,
        0,
        0,
        0.41 * size,
        0.62 * size,
        0.1,
        0.07 * size,
        0.22 * size,
        0.05 * size
    );
    putPart(
        figures,
        fur,
        fennec.x,
        by,
        z,
        1,
        0,
        0,
        -0.42 * size,
        0.36 * size,
        0.3 + Math.sin(cycle) * 0.1,
        0.34 * size,
        0.12 * size,
        0.12 * size
    );
    const reach = 0.12 * size;
    for (let leg = 0; leg < 4; leg++) {
        const px = (leg < 2 ? 0.2 - leg * 0.05 : -0.2 + (leg - 2) * 0.05) * size;
        const swing = Math.sin(cycle + (leg === 0 || leg === 3 ? 0 : Math.PI)) * 0.55;
        put(
            figures,
            fennec.x + px + reach * Math.sin(swing),
            by + 0.26 * size - reach * Math.cos(swing),
            z,
            swing,
            0.05 * size,
            0.24 * size,
            0.05 * size,
            fur.r,
            fur.g,
            fur.b
        );
    }
}

// Skinks: small lizards on the backdrop edge that dart away within 6 u.
function drawSkinks(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const plan = wildlife.plan,
        t = wildlife.time;
    if (plan.skinks === 0 || wildlife.dayW < 0.5 || wildlife.stormW > 0.3) return;
    const p = wildlife.palette;
    const skin = shade(
        wildlife.inks.skink,
        fog,
        p.skink,
        p.furDusk,
        wildlife.conditions.sunset * 0.4,
        0.08 + wildlife.haze
    );
    const skinks = scaled(plan.skinks, wildlife.density);
    for (let index = 0; index < skinks && index < MAX_SKINKS; index++) {
        const sx = skinkX(plan, index);
        if (wildlife.skinkDart[index] < 0 && state.playing && x > sx - 6) wildlife.skinkDart[index] = t;
        const age = wildlife.skinkDart[index] < 0 ? -1 : t - wildlife.skinkDart[index];
        if (age > 0.55 || !onScreen(frame, sx, 1)) continue;
        const run = Math.max(0, age);
        const px = sx + run * 3.2,
            pz = Z.skink - run * 4.5,
            py = wildlife.skinkGround[index] + 0.04;
        const wiggle = Math.sin(t * (age >= 0 ? 40 : 3) + index * 2.1);
        put(wildlife.figures, px, py, pz, 0, 0.26, 0.055, 0.07, skin.r, skin.g, skin.b);
        put(wildlife.figures, px - 0.21, py + 0.005, pz, wiggle * 0.2, 0.2, 0.03, 0.03, skin.r, skin.g, skin.b);
    }
}

// Fireflies (oasis, dusk/night or mist) and glass moths (ruins, near lanterns):
// world-locked cells across the view, so a scrolling cell always shows the same mote.
function drawMotes(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, x: number) {
    const plan = wildlife.plan,
        c = wildlife.conditions,
        t = wildlife.time;
    if (plan.motes === 'none' || plan.moteCount === 0) return;
    const fireflies = plan.motes === 'fireflies';
    const gate = fireflies
        ? Math.max(smooth(c.night, 0.2, 0.5), wildlife.mistW * 0.8) *
          (1 - wildlife.stormW) *
          (1 - 0.6 * wildlife.drizzleW)
        : Math.max(smooth(c.night, 0.08, 0.3), c.mood === 'Cour des lanternes' ? 0.35 : 0) * (1 - wildlife.stormW);
    if (gate < 0.02) return;
    const count = Math.min(scaled(plan.moteCount, wildlife.density), wildlife.moteKey.length);
    const spacing = (2 * frame.halfW + 4) / count;
    if (spacing !== wildlife.moteSpacing) {
        wildlife.moteSpacing = spacing;
        wildlife.moteKey.fill(NaN);
    }
    const tone = fireflies ? wildlife.palette.firefly : wildlife.palette.moth;
    const peak = fireflies ? 0.9 : 0.55;
    const base = Math.floor((frame.camX - frame.halfW - 2) / spacing);
    const riderY = Number.isFinite(state.y) ? state.y : 0;
    for (let j = 0; j < count; j++) {
        const cell = base + j,
            slot = ((cell % count) + count) % count;
        if (wildlife.moteKey[slot] !== cell) {
            wildlife.moteKey[slot] = cell;
            wildlife.moteGround[slot] = terrainHeight(state, (cell + 0.5) * spacing);
        }
        const h0 = hash(cell, 311),
            h1 = hash(cell, 312),
            h2 = hash(cell, 313);
        let mx = (cell + h0) * spacing + Math.sin(t * 0.37 + h1 * TAU) * 0.6;
        let my = wildlife.moteGround[slot] + 0.45 + h1 * 2.2 + Math.sin(t * 0.53 + h2 * TAU) * 0.3;
        let mz = Z.motes - h2 * 4;
        if (!fireflies) {
            mx += Math.cos(t * 1.3 + h0 * TAU) * 0.6;
            my += Math.sin(t * 2.1 + h0 * TAU) * 0.4;
        }
        // Drift away from the rider.
        const dx = Math.abs(mx - x);
        if (dx < 2.6 && Math.abs(my - riderY) < 2.5) {
            const push = (2.6 - dx) / 2.6;
            my += push * 1.1;
            mz -= push * 1.5;
        }
        const blink = fireflies
            ? Math.pow(Math.max(0, Math.sin(t * (1.1 + h0 * 1.3) + h2 * TAU)), 3) * 0.85 + 0.12
            : 0.55 + 0.25 * Math.sin(t * 2 + h0 * TAU);
        const k = gate * blink * peak;
        const sx = fireflies ? 0.16 : 0.2 * (1 + 0.35 * Math.sin(t * 19 + h1 * TAU));
        put(wildlife.motes, mx, my, mz, 0, sx, fireflies ? 0.16 : 0.13, 1, tone.r * k, tone.g * k, tone.b * k);
    }
}
