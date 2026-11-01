// Horizons 3.0 V4 (VfxAgent): the Libre sandstorm front, which replaces the V3 flat plane.
//  - body: one merged mesh of layered billboards (VfxRules.STORM_LAYERS, drawn back
//    to front). Its TSL material uses two octaves of 2D Perlin noise that roll inside
//    the wall: a far shelf that leans forward behind the dunes, the main body just in
//    front of the crest, a low band of lifted sand running ahead of the front, and a
//    veil in front of the dunes. The veil ends ≥ 1.7 u behind the front, so it never
//    covers the rider before the catch (see the depth contract in VfxRules).
//  - streaks: the V3 dust-streak InstancedMesh. The streaks now blow forward from
//    inside the wall, always behind the rider (z ≤ 0.5), and they reach the left
//    screen edge from the first warning, before the wall itself shows.
//  - overlay: one screen quad in front of the camera (depthTest off). It darkens the
//    left edge as the danger rises and pulses in the last-chance window. On the catch
//    it fills the screen with sand over ENGULF_TIME, then rests as a veil behind the
//    results card.
//  - plume (V6, ISS-036): two screen-anchored quads of the same body mesh (same
//    material and draw call) that reach in from the left screen edge as the danger
//    rises: tendrils behind the rider and a low band of sand in front of the dunes
//    that always ends left of the rider (VfxRules.stormPlume). Narrow portrait
//    frames read the threat long before the true front can be on screen.
// Draw calls: body 1 (wall and / or plume) + streaks 1 while the storm shows,
// overlay 1 while the danger is ≥ ~0.5 or during the catch. That is ≤ 3, and 0
// when the danger is ≤ 0.5 (run start, grace period), off (Voyage / Zen) or reset.
// Per frame: uniform writes, ≤ 24 streak matrices, 4 transforms, 8 plume vertices
// (3 small attribute uploads). Nothing is allocated.
import * as THREE from 'three/webgpu';
import {
    uniform,
    uv,
    attribute,
    positionLocal,
    smoothstep,
    mix,
    vec2,
    float,
    sin,
    clamp,
    abs,
    max,
    mx_noise_float,
} from 'three/tsl';
import {
    STORM_LAYERS,
    STORM_STREAK_Z,
    stormLayerExtent,
    stormVignette,
    stormPulse,
    stormStreakCount,
    engulfAmount,
    ENGULF_TIME,
    ENGULF_REST,
    stormDanger,
    stormPlume,
    STORM_PLUME,
    stormVignetteReach,
    stormOvertakeCount,
    STORM_OVERTAKE,
} from '../VfxRules.ts';
import type { StormPlume, vfxTier } from '../VfxRules.ts';
import type { BURST, createBurstPool } from '../Particles.ts';
import { terrainHeight } from './Track.ts';
import type { JourneyState } from './State.ts';

type Camera = THREE.OrthographicCamera;
type BurstPool = ReturnType<typeof createBurstPool>;
type BurstPreset = typeof BURST.lift;
type VfxTier = ReturnType<typeof vfxTier>;

export interface WallLayer {
    name: string;
    kind: number;
    z: number;
    x0: number;
    y0: number;
    y1: number;
    front: number;
    lean: number;
    wobble: number;
    soft: number;
    shade: number;
    scroll: number;
    seed: number;
    plume?: false;
}
export interface PlumeQuad {
    name: string;
    plume: true;
    kind: number;
    z: number;
    shade: number;
    scroll: number;
}
export type StormQuad = WallLayer | PlumeQuad;
export type StormUniforms = ReturnType<typeof createUniforms>;
export interface StormFx {
    body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
    streaks: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    overlay: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
    uniforms: StormUniforms;
    capacity: number;
    baseY: number;
    engulfT: number;
    seed: number;
    streakColor: THREE.Color;
    liftClock: number;
    warnLevel: number;
    plume: StormPlume;
    plumeShown: boolean;
}

const STORM_DARK = 0x2c1c11,
    STORM_LIGHT = 0xb27b49,
    STORM_RIM = 0xffb36b,
    STORM_OCHRE = 0x6a4527;
const STREAK_COLOR = new THREE.Color(0xc9a27a);
const PARK_X = -10000;

// A runtime-state slot that must be set by the time this code runs.
function required<T>(value: T | null | undefined, what: string): T {
    if (value === null || value === undefined) throw new TypeError(`Journey ${what} is not ready`);
    return value;
}
const ROLL_MAX = 7; // u the front rolls on past the caught rider

// Quads of the body mesh, back to front (one draw, blended in this order): the
// V4 layers with the two plume quads slotted in by depth. Plume quads are
// rewritten every frame (positions, stormA.x = edge, stormC).
const PLUME_BACK = Object.freeze({
    name: 'plumeBack',
    plume: true,
    kind: 0,
    z: STORM_PLUME.backZ,
    shade: 0.86,
    scroll: 0.8,
});
const PLUME_FRONT = Object.freeze({
    name: 'plumeFront',
    plume: true,
    kind: 1,
    z: STORM_PLUME.frontZ,
    shade: 1,
    scroll: 1.4,
});
const QUADS: StormQuad[] = [...STORM_LAYERS, PLUME_BACK, PLUME_FRONT];
const STORM_QUADS = Object.freeze(QUADS.sort((a, b) => a.z - b.z));
const BACK_QUAD = STORM_QUADS.indexOf(PLUME_BACK),
    FRONT_QUAD = STORM_QUADS.indexOf(PLUME_FRONT);

function bodyGeometry(): THREE.BufferGeometry {
    const count = STORM_QUADS.length;
    const positions = new Float32Array(count * 12),
        a = new Float32Array(count * 16),
        b = new Float32Array(count * 16);
    const c = new Float32Array(count * 16);
    const uvs = new Float32Array(count * 8),
        indices = new Uint16Array(count * 6);
    STORM_QUADS.forEach((layer, i) => {
        // Plume quads start collapsed (no area) until the first frame places them.
        const x1 = layer.plume ? 0 : stormLayerExtent(layer),
            x0 = layer.plume ? 0 : layer.x0;
        const xs = [x0, x1, x1, x0],
            ys = layer.plume ? [0, 0, 0, 0] : [layer.y0, layer.y0, layer.y1, layer.y1];
        for (let v = 0; v < 4; v++) {
            const o = i * 4 + v;
            positions.set([xs[v], ys[v], layer.z], o * 3);
            uvs.set([v === 1 || v === 2 ? 1 : 0, v >= 2 ? 1 : 0], o * 2);
            if (layer.plume) {
                a.set([0, 0, 1, 1], o * 4);
                b.set([layer.kind === 1 ? STORM_PLUME.frontHeight : 1, layer.shade, layer.scroll, layer.kind], o * 4);
                c.set([0, 0, 1, STORM_PLUME.freq], o * 4);
            } else {
                a.set([layer.front, layer.lean, layer.wobble, layer.soft], o * 4);
                b.set([layer.y1, layer.shade, layer.scroll, layer.kind], o * 4);
                c.set([0, 1, 1, 1], o * 4); // ground offset, strength, height scale, noise frequency
            }
        }
        indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    });
    const geometry = new THREE.BufferGeometry();
    const dynamic = (array: Float32Array) => {
        const bufferAttribute = new THREE.BufferAttribute(array, array === positions ? 3 : 4);
        if (THREE.DynamicDrawUsage !== undefined) bufferAttribute.setUsage?.(THREE.DynamicDrawUsage);
        return bufferAttribute;
    };
    geometry.setAttribute('position', dynamic(positions));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('stormA', dynamic(a));
    geometry.setAttribute('stormB', new THREE.BufferAttribute(b, 4));
    geometry.setAttribute('stormC', dynamic(c));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
}

function bodyMaterial(u: StormUniforms) {
    const A = attribute('stormA', 'vec4'),
        B = attribute('stormB', 'vec4'),
        C = attribute('stormC', 'vec4');
    const p = positionLocal;
    const drift = u.time.mul(B.z);
    // Billows roll up and forward inside the wall; p.z decorrelates the layers.
    // C.w: noise frequency (finer tendrils on the plume); C.x: the quad's ground
    // relative to the mesh (plume quads sit at the screen edge, not at the front);
    // C.z: height scale (the plume spans the view); C.y: strength (plume fade-in).
    const q = vec2(p.x.mul(0.1).sub(drift.mul(0.06)), p.y.mul(0.12).sub(drift.mul(0.09)))
        .mul(C.w)
        .add(p.z.mul(1.7));
    const n1 = mx_noise_float(q);
    const n2 = mx_noise_float(q.mul(2.6).add(vec2(5.2, u.time.mul(0.05))));
    const n = n1.add(n2.mul(u.detail.mul(0.5)));
    const py = p.y.sub(C.x);
    const v = clamp(py.div(B.x.mul(C.z)), 0, 1);
    const edge = A.x.add(A.y.mul(v)).add(n.mul(A.z).mul(0.66));
    const front = smoothstep(edge.add(A.w), edge.sub(A.w), p.x);
    const wall = front.mul(smoothstep(1, 0.5, v.add(n.mul(0.1)))).mul(n.mul(0.2).add(0.85));
    // Ground band: lifted sand, dense on the dunes, streaking forward.
    const bandTop = smoothstep(B.x, B.x.mul(0.1), py.add(n.mul(0.5)));
    const streaky = sin(p.x.mul(0.8).sub(u.time.mul(5.5)).add(n.mul(3)).add(p.y.mul(2.1)))
        .mul(0.3)
        .add(0.7);
    const density = mix(wall, front.mul(bandTop).mul(streaky).mul(0.75), B.w).mul(C.y);
    const rim = smoothstep(A.w.mul(2.2), 0, abs(p.x.sub(edge))).mul(float(1).sub(B.w));
    const light = clamp(n.mul(0.28).add(0.32).add(v.mul(0.3)).add(rim.mul(0.3)), 0, 1);
    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
    });
    // V6: a transparent DoubleSide material renders in two passes (back, then front
    // faces); the billboards face the camera, so one pass is enough (−1 draw).
    material.forceSinglePass = true;
    material.colorNode = mix(u.dark, u.light, light)
        .mul(B.y)
        .mul(u.tint)
        .add(u.rim.mul(rim.mul(u.pulse).mul(0.35)));
    material.opacityNode = density.mul(u.opacity);
    return material;
}

function overlayMaterial(u: StormUniforms) {
    const coord = uv();
    const sx = coord.x.mul(u.span),
        sy = coord.y;
    const wob = sin(sy.mul(9).add(u.time.mul(1.7)))
        .mul(0.035)
        .add(sin(sy.mul(23).sub(u.time.mul(2.6))).mul(0.018));
    const left = smoothstep(u.clear, 0, sx.add(wob)).mul(u.vignette.mul(u.pulse.mul(0.3).add(1)));
    const edge = u.engulf.mul(1.5).sub(0.25);
    const sweep = smoothstep(edge.add(0.14), edge.sub(0.14), sx.add(wob.mul(3)));
    const fill = mix(u.engulf, sweep, u.sweep);
    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        fog: false,
    });
    material.colorNode = mix(u.dark, u.ochre, clamp(sy.mul(0.45).add(wob.mul(4)).add(0.1), 0, 1)).mul(u.tint);
    material.opacityNode = clamp(max(left, fill), 0, 1);
    return material;
}

// Created with the feedback objects (once per level); scene children, so
// World.clearScene disposes them. Returns the meshes for the warm-up.
function createUniforms() {
    return {
        time: uniform(0),
        detail: uniform(1),
        opacity: uniform(0.92),
        pulse: uniform(0),
        tint: uniform(1),
        dark: uniform(new THREE.Color(STORM_DARK)),
        light: uniform(new THREE.Color(STORM_LIGHT)),
        rim: uniform(new THREE.Color(STORM_RIM)),
        ochre: uniform(new THREE.Color(STORM_OCHRE)),
        vignette: uniform(0),
        engulf: uniform(0),
        sweep: uniform(1),
        span: uniform(0.5),
        clear: uniform(0.46),
    };
}

export function createStormFx(state: JourneyState, streakCapacity: number): StormFx {
    const u = createUniforms();
    const body = new THREE.Mesh(bodyGeometry(), bodyMaterial(u));
    body.name = 'JourneyStormWall';
    body.frustumCulled = false;
    body.visible = false;
    body.renderOrder = -1; // before the other transparents: trail and dust stay on top of the far layers
    body.position.set(PARK_X, 0, 0);
    const streakMaterial = new THREE.MeshBasicMaterial({
        color: STREAK_COLOR,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        fog: false,
    });
    const streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.07), streakMaterial, streakCapacity);
    streaks.name = 'JourneyStormStreaks';
    streaks.frustumCulled = false;
    streaks.visible = false;
    streaks.count = streakCapacity;
    if (THREE.DynamicDrawUsage !== undefined) streaks.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    const matrices = streaks.instanceMatrix.array;
    matrices.fill(0);
    for (let i = 0; i < streakCapacity; i++) matrices[i * 16 + 15] = 1;
    streaks.position.set(PARK_X, 0, 0);
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), overlayMaterial(u));
    overlay.name = 'JourneyStormOverlay';
    overlay.frustumCulled = false;
    overlay.visible = false;
    overlay.renderOrder = 60;
    overlay.position.set(PARK_X, 0, 0);
    required(state.scene, 'scene').add(body, streaks, overlay);
    const fx: StormFx = {
        body,
        streaks,
        overlay,
        uniforms: u,
        capacity: streakCapacity,
        baseY: NaN,
        engulfT: -1,
        seed: 1,
        streakColor: STREAK_COLOR.clone(),
        liftClock: 0,
        warnLevel: 0,
        plume: stormPlume(0, 'desktop', 1, 0),
        plumeShown: false,
    };
    return fx;
}

// Tiny deterministic LCG in [0, 1) (visual jitter only; no Math.random, no allocation).
function rand(fx: StormFx) {
    fx.seed = (Math.imul(fx.seed, 1664525) + 1013904223) >>> 0;
    return fx.seed / 4294967296;
}

// storm:caught → the engulf starts and the results wait ENGULF_TIME (state.stormHold).
export function startEngulf(state: JourneyState, fx: StormFx | null | undefined) {
    if (!fx || fx.engulfT >= 0) return;
    fx.engulfT = 0;
    state.stormHold = ENGULF_TIME;
}

// A warning level going up (storm:warn): a gust of lifted sand from the left edge.
export function stormGust(
    state: JourneyState,
    fx: StormFx | null | undefined,
    pool: BurstPool | null | undefined,
    preset: BurstPreset,
    level: number
) {
    const camera = state.camera;
    if (!fx || !pool || !camera || !(level > fx.warnLevel)) {
        if (fx) fx.warnLevel = level ?? 0;
        return;
    }
    fx.warnLevel = level;
    const zoom = camera.zoom || 1;
    const left = camera.position.x + camera.left / zoom;
    const ground = state.level ? terrainHeight(state, left + 2) : state.y;
    for (let i = 0; i < 4 + level * 2; i++) {
        pool.spawn(
            preset,
            left - 1 + rand(fx) * 3,
            ground + rand(fx) * 3.2,
            -0.6 + rand(fx) * 0.9,
            7 + rand(fx) * 5,
            0.4 + rand(fx) * 0.8,
            1 + rand(fx) * 0.6
        );
    }
}

// Per rendered frame. `tier` is VfxRules.vfxTier, and `motion` true = reduced motion.
// `pool` / `lift` are the burst pool and its 'lift' preset (ground sand at the front).
export function updateStormFx(
    state: JourneyState,
    fx: StormFx | null | undefined,
    delta: number,
    timestamp: number,
    tier: VfxTier,
    motion: boolean,
    pool: BurstPool | null | undefined,
    lift: BurstPreset | null | undefined
) {
    if (!fx) return;
    const storm = state.storm,
        camera = state.camera,
        u = fx.uniforms;
    const caught = !!storm?.caught;
    const live = !!storm?.enabled && (state.playing || (state.finished && caught));
    if (!caught) {
        fx.engulfT = -1;
        if (state.stormHold > 0) state.stormHold = 0;
    }
    if (!live || !camera) {
        hide(fx);
        if (!storm?.enabled || !caught) state.stormHold = 0;
        return;
    }
    const dt = state.paused ? 0 : delta;
    const zoom = camera.zoom || 1;
    const viewW = (camera.right - camera.left) / zoom;
    const left = camera.position.x + camera.left / zoom;
    const time = timestamp * 0.001;
    u.time.value = motion ? time * 0.35 : time;
    u.detail.value = tier.stormDetail;
    u.tint.value = 1 - 0.55 * (state.environment?.shared?.nightFactor?.value ?? 0);
    u.pulse.value = stormPulse(time, storm.lastChance, motion);
    // Grace period (storm.active false) reads as danger 0; a catch as 1.
    const danger = stormDanger(storm);
    // Caught: the front keeps rolling over the rider (visual only; Storm.js froze
    // storm.x), through the engulf and CameraAgent's 1.3 s results hold.
    const roll = fx.engulfT >= 0 ? Math.min(ROLL_MAX, fx.engulfT * Math.max(5, storm.speed) * 0.6) : 0;
    const frontX = storm.x + roll;
    const riderOffset = state.x - left;
    const layout = state.cameraFrame?.layout ?? 'desktop';
    const plume = stormPlume(danger, layout, viewW, riderOffset, fx.plume);
    const plumeOn = !state.photo?.active && (plume.strength > 0.005 || plume.front.strength > 0.005);

    // Body: on screen once the leaning far layer can reach the left edge, or while
    // the screen-anchored plume shows (the wall quads are then simply off screen).
    const onScreen = frontX + 7 > left;
    if (onScreen || plumeOn) {
        const ground = state.level ? terrainHeight(state, frontX) : state.y;
        fx.baseY = Number.isFinite(fx.baseY) ? fx.baseY + (ground - fx.baseY) * Math.min(1, dt * 3) : ground;
        const bob = motion ? 0 : Math.sin(timestamp * 0.0017) * 0.3;
        fx.body.position.set(frontX + bob, fx.baseY, 0);
        const start = tier.stormLayerStart;
        fx.body.geometry.setDrawRange(start * 6, (STORM_QUADS.length - start) * 6);
        u.opacity.value = 0.8 + 0.15 * danger;
        fx.body.visible = true;
        writePlume(state, fx, plumeOn ? plume : null, left, camera, frontX + bob);
    } else {
        fx.body.visible = false;
        fx.baseY = NaN;
    }
    if (onScreen) {
        // Ground sand lifted just ahead of the front.
        if (pool && lift && dt > 0) {
            fx.liftClock += dt * tier.stormLiftRate * (0.4 + 0.6 * danger);
            while (fx.liftClock >= 1) {
                fx.liftClock -= 1;
                const x = frontX - 2 + rand(fx) * 7;
                pool.spawn(
                    lift,
                    x,
                    terrainHeight(state, x) + 0.1,
                    -0.8 + rand(fx) * 1.1,
                    storm.speed * 0.5 + 1.5 + rand(fx) * 2,
                    0.5 + rand(fx) * 0.9,
                    0.8 + rand(fx) * 0.7
                );
            }
        }
    }

    // Streaks: forward-blowing dust from inside the wall toward the rider, behind it.
    // V6: from danger 0.6 a share of them overtake the rider (still behind it in
    // depth, z ≤ STORM_STREAK_Z.max < RIDER_Z): the storm is felt passing you.
    const streakCount = Math.min(fx.capacity, stormStreakCount(tier.stormStreaks, danger));
    const overtake = caught ? 0 : stormOvertakeCount(streakCount, danger, motion);
    const reach = smooth01((danger - 0.45) / 0.55);
    const from = Math.max(frontX - 14, left - 3);
    const to = Math.min(state.x - 1.5 + roll, Math.max(frontX + 6 + 8 * danger, left + viewW * (0.1 + 0.3 * reach)));
    if (streakCount > 0 && (to - from > 2 || overtake > 0)) {
        const matrices = fx.streaks.instanceMatrix.array;
        const anchorX = Math.round(camera.position.x),
            baseY = Number.isFinite(fx.baseY) ? fx.baseY : state.y - 0.5;
        const span = Math.max(0, to - from),
            riderY = state.y - 0.4;
        const passFrom = left - 2,
            passSpan = riderOffset + 2 + viewW * STORM_OVERTAKE.ahead;
        let liveCount = 0;
        for (let i = 0; i < streakCount; i++) {
            let x, y, length, z;
            if (i < overtake) {
                const phase = (time * (1.1 + (i % 3) * 0.2) + i * 0.618034) % 1;
                x = passFrom + phase * passSpan;
                y = riderY - 1 + ((i * 0.381966) % 1) * 3.2 + Math.sin(time * 3 + i) * 0.2;
                length = (1.8 + (i % 3) * 0.8) * Math.sin(Math.PI * phase);
                z = STORM_STREAK_Z.min + ((i % 3) / 2) * (STORM_STREAK_Z.max - STORM_STREAK_Z.min);
            } else {
                if (!(span > 2)) continue;
                const phase = (time * (0.55 + (i % 5) * 0.09) * (motion ? 0.5 : 1) + i * 0.618034) % 1;
                x = from + phase * span;
                y = baseY + (riderY - baseY) * phase + ((i * 0.381966) % 1) * 5.5 - 0.3 + Math.sin(time * 2 + i) * 0.35;
                length = (1.2 + (i % 4) * 0.7) * Math.sin(Math.PI * phase);
                z = STORM_STREAK_Z.min + ((i % 5) / 4) * (STORM_STREAK_Z.max - STORM_STREAK_Z.min);
            }
            const o = liveCount++ * 16;
            matrices[o] = length;
            matrices[o + 5] = 1;
            matrices[o + 10] = 1;
            matrices[o + 12] = x - anchorX;
            matrices[o + 13] = y;
            matrices[o + 14] = z;
        }
        fx.streaks.position.set(anchorX, 0, 0);
        fx.streaks.count = liveCount;
        fx.streaks.instanceMatrix.needsUpdate = true;
        fx.streaks.material.opacity = 0.28 + 0.34 * reach;
        fx.streaks.material.color.copy(fx.streakColor).multiplyScalar(u.tint.value);
        fx.streaks.visible = liveCount > 0;
    } else {
        fx.streaks.visible = false;
    }

    // Overlay: edge vignette, last-chance pulse, catch engulf.
    if (caught && fx.engulfT < 0) startEngulf(state, fx);
    if (fx.engulfT >= 0) fx.engulfT += dt;
    if (state.stormHold > 0) state.stormHold = Math.max(0, state.stormHold - dt);
    let engulf = 0;
    if (fx.engulfT >= 0) {
        engulf = engulfAmount(fx.engulfT);
        // Behind the results card: the sand settles into a veil.
        const settle = smooth01((fx.engulfT - ENGULF_TIME - 0.5) / 1.2);
        engulf -= (1 - ENGULF_REST) * settle;
    }
    const vignette = stormVignette(danger, danger > 0 && storm.lastChance);
    if ((vignette > 0.01 || engulf > 0.001) && !state.photo?.active) {
        u.vignette.value = vignette;
        u.engulf.value = engulf;
        u.sweep.value = motion ? 0 : 1;
        u.span.value = engulf > 0.001 ? 1 : 0.5;
        // V6: before the catch the edge darkening stops short of the rider (portrait
        // riders sit at x ≈ 0.2–0.4 of the width, inside the V4 0.46 reach).
        u.clear.value = caught ? 0.46 : stormVignetteReach(riderOffset / viewW, viewW);
        placeOverlay(fx.overlay, camera, u.span.value);
        fx.overlay.visible = true;
    } else {
        fx.overlay.visible = false;
    }
}

// Rewrites the two plume quads of the body mesh (mesh-local: body at (bodyX,
// baseY, 0)); `plume` null collapses them (strength 0, no area). Allocation-free.
function writePlume(
    state: JourneyState,
    fx: StormFx,
    plume: StormPlume | null,
    left: number,
    camera: Camera,
    bodyX: number
) {
    const geometry = fx.body.geometry;
    const pos = geometry.attributes.position.array,
        a = geometry.attributes.stormA.array,
        c = geometry.attributes.stormC.array;
    const shown = !!plume;
    if (!shown && !fx.plumeShown) return;
    fx.plumeShown = shown;
    const baseY = fx.body.position.y;
    const zoom = camera.zoom || 1;
    const edgeGround = state.level
        ? terrainHeight(state, Math.max(left, Math.min(state.x - 1, left + 2)))
        : state.y - 0.45;
    const top = camera.position.y + camera.top / zoom + 2;
    const x0 = left - 2 - bodyX,
        gy = edgeGround - baseY;
    const quad = (
        index: number,
        x1: number,
        y0: number,
        y1: number,
        edge: number,
        lean: number,
        wobble: number,
        soft: number,
        strength: number,
        height: number
    ) => {
        const p = index * 12,
            o = index * 16;
        const right = shown && strength > 0 ? x1 : x0;
        pos[p] = x0;
        pos[p + 1] = y0;
        pos[p + 3] = right;
        pos[p + 4] = y0;
        pos[p + 6] = right;
        pos[p + 7] = y1;
        pos[p + 9] = x0;
        pos[p + 10] = y1;
        for (let v = 0; v < 4; v++) {
            a[o + v * 4] = edge;
            a[o + v * 4 + 1] = lean;
            a[o + v * 4 + 2] = wobble;
            a[o + v * 4 + 3] = soft;
            c[o + v * 4] = gy;
            c[o + v * 4 + 1] = shown ? strength : 0;
            c[o + v * 4 + 2] = height;
        }
    };
    if (shown) {
        const back = plume,
            front = plume.front;
        quad(
            BACK_QUAD,
            left + back.extent - bodyX,
            gy - 4,
            top - baseY,
            left + back.edge - bodyX,
            back.lean,
            back.wobble,
            back.soft,
            back.strength,
            Math.max(4, top - edgeGround)
        );
        quad(
            FRONT_QUAD,
            left + front.extent - bodyX,
            gy - 2.4,
            gy + STORM_PLUME.frontHeight + 0.6,
            left + front.edge - bodyX,
            0,
            front.wobble,
            front.soft,
            front.strength,
            1
        );
    } else {
        quad(BACK_QUAD, x0, 0, 0, 0, 0, 1, 1, 0, 1);
        quad(FRONT_QUAD, x0, 0, 0, 0, 0, 1, 1, 0, 1);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.stormA.needsUpdate = true;
    geometry.attributes.stormC.needsUpdate = true;
}

function smooth01(value: number) {
    const t = value > 0 ? (value < 1 ? value : 1) : 0;
    return t * t * (3 - 2 * t);
}

function hide(fx: StormFx) {
    fx.body.visible = false;
    fx.streaks.visible = false;
    fx.overlay.visible = false;
    fx.baseY = NaN;
}

// A screen quad 1 u in front of the orthographic camera, covering the left `span`
// of the view (the whole view during the engulf). Camera basis from matrixWorld.
function placeOverlay(overlay: StormFx['overlay'], camera: Camera, span: number) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements,
        zoom = camera.zoom || 1;
    const viewW = (camera.right - camera.left) / zoom,
        viewH = (camera.top - camera.bottom) / zoom;
    const width = viewW * span * 1.002,
        height = viewH * 1.04;
    const cx = camera.left / zoom + width / 2,
        cy = (camera.top + camera.bottom) / 2 / zoom;
    const p = camera.position;
    overlay.position.set(
        p.x + e[0] * cx + e[4] * cy - e[8],
        p.y + e[1] * cx + e[5] * cy - e[9],
        p.z + e[2] * cx + e[6] * cy - e[10]
    );
    overlay.quaternion.copy(camera.quaternion);
    overlay.scale.set(width, height, 1);
}
