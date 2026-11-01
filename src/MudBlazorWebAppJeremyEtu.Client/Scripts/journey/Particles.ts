import * as THREE from 'three/webgpu';
import type { BufferAttribute, BufferGeometry, Color, ColorRepresentation, Material, Mesh, Object3D } from 'three';
import { uniform, uv, length, vec2, vec3, smoothstep, attribute, fract, mix, step, abs, float, clamp } from 'three/tsl';

export type ThreeLib = typeof THREE;
export interface RgbColor {
    r: number;
    g: number;
    b: number;
}
export interface BurstPreset {
    life: number;
    size0: number;
    size1: number;
    stretch: number;
    gravity: number;
    drag: number;
    alpha: number;
    r: number;
    g: number;
    b: number;
    shape: number;
    align: number;
}
export interface WeatherFx {
    thin: number;
    drizzle: number;
    sandstorm: number;
    breeze: number;
    dusty: number;
    mist: number;
}
export interface WeatherSample {
    gust?: number;
    headwind?: number;
}
export interface WeatherFrame {
    camX: number;
    camY: number;
    viewW: number;
    viewH: number;
    delta: number;
    ground: number;
    weather?: WeatherSample | null;
    fx?: WeatherFx | null;
    colors: { rain: Color; dust: Color; haze: Color };
}

// Rider dust: 72 soft discs trailing the board, one draw call.
// V4 (VfxAgent audit): the matrices are written straight into the instance array
// (scale diagonal + translation, same numbers as the old Object3D.updateMatrix path),
// and the mesh is anchored at the rider for float32 precision far down the track.
export const DUST_COUNT = 72;
const DUST_SWAY = Float64Array.from({ length: DUST_COUNT }, (_, index) => Math.sin(index * 12.1));

export function createParticles(level: { accentColor: ColorRepresentation }, three: ThreeLib = THREE) {
    const count = DUST_COUNT;
    const geometry = new three.PlaneGeometry(1, 1);
    const material = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: three.DoubleSide,
        fog: false,
    });
    const opacity = uniform(0.55);
    material.colorNode = uniform(new three.Color(level.accentColor));
    material.opacityNode = smoothstep(0.5, 0.12, length(uv().sub(vec2(0.5)))).mul(opacity);
    const points = new three.InstancedMesh(geometry, material, count);
    points.frustumCulled = false;
    if (three.DynamicDrawUsage !== undefined) points.instanceMatrix.setUsage?.(three.DynamicDrawUsage);
    const matrices = points.instanceMatrix.array;
    matrices.fill(0);
    for (let index = 0; index < count; index++) matrices[index * 16 + 15] = 1;
    const clock = new Float64Array(1); // no boxed closure double per frame
    function update(x: number, y: number, deltaTime: number, speed: number, airborne: boolean, nightFactor: number) {
        clock[0] += deltaTime * (airborne ? 0.4 : 1.0);
        const origin = clock[0];
        const back = airborne ? 2 : 1 + speed * 0.45;
        points.position.set(x, y, 0);
        for (let index = 0; index < count; index++) {
            const age = (origin + index / count) % 1;
            const scale = 0.045 + age * 0.035;
            const offset = index * 16;
            matrices[offset] = scale;
            matrices[offset + 5] = scale;
            matrices[offset + 10] = scale;
            matrices[offset + 12] = -age * back - 0.6;
            matrices[offset + 13] = -0.35 + age * (0.25 + (index % 4) * 0.06) + DUST_SWAY[index] * age * 0.18;
            matrices[offset + 14] = -0.4 + (index % 7) * 0.03;
        }
        points.instanceMatrix.needsUpdate = true;
        opacity.value = (airborne ? 0.24 : 0.55) * (1 - nightFactor * 0.42);
    }
    function dispose() {
        geometry.dispose();
        material.dispose();
    }
    return { points, update, dispose };
}

// Rider trail flecks (GAME-025). Same numbers as the original per-mesh trail in Journey.razor.js step().
export const TRAIL = Object.freeze({
    capacity: 55,
    interval: 0.055,
    life: 0.5,
    rise: 0.8,
    minScale: 0.12,
    scalePerLife: 1.2,
    backX: 0.8,
    liftY: 0.18,
    z: -0.5,
});

/**
 * Pooled rider trail rendered as one InstancedMesh (one draw call, zero per-frame allocations, no scene add/remove).
 * The pool owns the spawn timer. Geometry and material stay owned by the caller (not disposed here).
 * update(delta, x, ground, active = true):
 *   x      – rider x (the fleck spawns at x - 0.8, like the original);
 *   ground – ground height number, or a function (x) => height evaluated only on a spawn step (pass pathHeight);
 *   active – false skips timer/spawn but keeps ageing existing flecks.
 */
export function createTrailPool(
    three: ThreeLib,
    scene: Object3D | null | undefined,
    geometry: BufferGeometry,
    material: Material,
    capacity: number = TRAIL.capacity
) {
    const { interval, life, rise, minScale, scalePerLife, backX, liftY, z } = TRAIL;
    const mesh = new three.InstancedMesh(geometry, material, capacity);
    mesh.name = 'JourneyTrail';
    mesh.count = 0;
    mesh.visible = false;
    // Instance bounds change every step; the cached InstancedMesh bounding sphere would cull wrongly.
    mesh.frustumCulled = false;
    if (three.DynamicDrawUsage !== undefined) mesh.instanceMatrix.setUsage?.(three.DynamicDrawUsage);
    const matrices = mesh.instanceMatrix.array;
    for (let index = 0; index < capacity; index++) {
        const offset = index * 16;
        matrices.fill(0, offset, offset + 16);
        matrices[offset + 15] = 1;
    }
    // Ring buffer (oldest first). All flecks age by the same delta, so they always expire in FIFO order.
    const fleckX = new Float64Array(capacity);
    const fleckY = new Float64Array(capacity);
    const fleckLife = new Float64Array(capacity);
    // Spawn timer lives in a typed array: a mutable closure double would box a HeapNumber on every step.
    const clock = new Float64Array(1);
    let head = 0,
        live = 0,
        disposed = false;
    scene?.add(mesh);

    function write() {
        if (live === 0) {
            if (mesh.count !== 0) mesh.instanceMatrix.needsUpdate = true;
            mesh.count = 0;
            mesh.visible = false;
            return;
        }
        // Anchor the object at the newest fleck: keeps transparent depth-sorting next to the rider (as the
        // individual meshes were) and keeps instance offsets small for float32 precision far down the track.
        const newest = (head + live - 1) % capacity;
        const anchorX = fleckX[newest],
            anchorY = fleckY[newest];
        mesh.position.set(anchorX, anchorY, z);
        for (let index = 0; index < live; index++) {
            const slot = (head + index) % capacity;
            const scale = Math.max(minScale, fleckLife[slot] * scalePerLife);
            const offset = index * 16;
            matrices[offset] = scale;
            matrices[offset + 5] = scale;
            matrices[offset + 10] = scale;
            matrices[offset + 12] = fleckX[slot] - anchorX;
            matrices[offset + 13] = fleckY[slot] - anchorY;
            matrices[offset + 14] = 0;
        }
        mesh.count = live;
        mesh.visible = true;
        mesh.instanceMatrix.needsUpdate = true;
    }

    function update(delta: number, x: number, ground: number | ((x: number) => number), active = true) {
        if (disposed) return;
        if (active) {
            clock[0] += delta;
            if (clock[0] >= interval && live < capacity) {
                clock[0] = 0;
                const slot = (head + live) % capacity;
                fleckX[slot] = x - backX;
                fleckY[slot] = (typeof ground === 'function' ? ground(x) : ground) + liftY;
                fleckLife[slot] = life;
                live++;
            }
        }
        if (live === 0 && mesh.count === 0) return;
        for (let index = 0; index < live; index++) {
            const slot = (head + index) % capacity;
            fleckLife[slot] -= delta;
            fleckY[slot] += delta * rise;
        }
        while (live > 0 && fleckLife[head] <= 0) {
            head = (head + 1) % capacity;
            live--;
        }
        write();
    }

    function clear(resetTimer = true) {
        head = 0;
        live = 0;
        if (resetTimer) clock[0] = 0;
        if (!disposed) write();
    }

    function dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        mesh.removeFromParent?.();
        mesh.dispose?.(); // frees the instanceMatrix GPU buffer; shared geometry/material are left to the caller
    }

    return {
        mesh,
        update,
        clear,
        dispose,
        get count() {
            return live;
        },
        get timer() {
            return clock[0];
        },
        // Test/diagnostic helper: world-space fleck i (0 = oldest), written into out.
        fleckAt(index: number, out: { x: number; y: number; z: number; life: number; scale: number }) {
            const slot = (head + index) % capacity;
            out.x = fleckX[slot];
            out.y = fleckY[slot];
            out.z = z;
            out.life = fleckLife[slot];
            out.scale = Math.max(minScale, fleckLife[slot] * scalePerLife);
            return out;
        },
    };
}

// ---------------------------------------------------------------------------
// R3 weather visuals (living-world §2): rain / sand streaks and mist / dust banks.
// Two plain Meshes built once per level (merged quads with a per-quad `seed`
// and a `corner` attribute; `drawRange` is the live count), so there is no
// per-frame matrix upload and no instancing: World.createPipelineKeepers keeps
// their pipelines warm like any chunk material, and they add 0 draws in clear
// weather (hidden) and 1 each while active. No texture: soft shapes are ALU.
// Positions wrap in a box around the camera, world-anchored: the CPU writes
// float64-wrapped scroll phases (velocity x time - camera) / box per depth class
// every frame, so shader arguments stay small at any distance. Nothing is
// allocated per frame.
const WEATHER_PARTICLES = Object.freeze({
    streaks: 220,
    banks: 5,
    // Depth classes (seed.z thirds): far / mid / near move x.75 / x1 / x1.3.
    streakClasses: Object.freeze([0.75, 1, 1.3]),
    bankClasses: Object.freeze([0.85, 1]),
});

// Deterministic per-quad seed in [0, 1).
function quadSeed(index: number, salt: number) {
    let value = (Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function quadGeometry(three: ThreeLib, count: number, salt: number) {
    const geometry = new three.BufferGeometry();
    const positions = new Float32Array(count * 12);
    const corners = new Float32Array(count * 8);
    const seeds = new Float32Array(count * 12);
    const indices = new Uint16Array(count * 6);
    const cx = [-0.5, 0.5, 0.5, -0.5],
        cy = [-0.5, -0.5, 0.5, 0.5];
    for (let q = 0; q < count; q++) {
        const a = quadSeed(q, salt),
            b = quadSeed(q, salt + 1),
            c = quadSeed(q, salt + 2);
        for (let v = 0; v < 4; v++) {
            const i = q * 4 + v;
            corners[i * 2] = cx[v];
            corners[i * 2 + 1] = cy[v];
            seeds[i * 3] = a;
            seeds[i * 3 + 1] = b;
            seeds[i * 3 + 2] = c;
        }
        indices.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    }
    // `position` stays zero (the positionNode builds every vertex); kept for three's draw setup.
    geometry.setAttribute('position', new three.BufferAttribute(positions, 3));
    geometry.setAttribute('corner', new three.BufferAttribute(corners, 2));
    geometry.setAttribute('seed', new three.BufferAttribute(seeds, 3));
    geometry.setIndex(new three.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    return geometry;
}

/**
 * Wrapped scroll phase in [0, 1) of a world-anchored layer (float64 on the CPU).
 */
export function scrollPhase(velocity: number, time: number, camera: number, factor: number, box: number) {
    const phase = ((velocity * time - camera) * factor) / box;
    const wrapped = phase - Math.floor(phase);
    return wrapped >= 1 ? 0 : wrapped;
}

/**
 * Live quads for an amount 0..1 (rounded, clamped to the capacity).
 */
export function weatherCount(capacity: number, amount: number) {
    if (!(amount > 0)) return 0;
    return Math.min(capacity, Math.round(capacity * Math.min(1, amount)));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * createWeatherParticles(THREE, { streaks, banks }) -> { streaks, banks, meshes, update(frame), setLimits(streaks, banks), dispose }
 * `streaks` / `banks` are the capacities; setLimits (effects tier, RenderQuality.EFFECT_TIERS)
 * lowers the live counts without rebuilding (a limit of 0 or NaN keeps the capacity).
 * Hidden meshes always have visible = false: their draw range is empty (ISS-032).
 * frame (reused by the caller): { camX, camY, viewW, viewH, delta, ground, weather, fx, colors: { rain, dust, haze } }
 * `fx` is Weather.createWeatherFx (null hides everything); colours are THREE.Colors
 * from the environment (fog-aware, darkened at night).
 */
export function createWeatherParticles(three: ThreeLib, options: { streaks?: number; banks?: number } = {}) {
    const streakCapacity = Math.max(1, Math.floor(options.streaks ?? WEATHER_PARTICLES.streaks));
    const bankCapacity = Math.max(1, Math.floor(options.banks ?? WEATHER_PARTICLES.banks));

    // Streaks: thin quads along the fall direction (rain steep, sand near-horizontal).
    const streakGeometry = quadGeometry(three, streakCapacity, 11);
    const streakMaterial = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
    });
    const seed = attribute('seed', 'vec3');
    const corner = attribute('corner', 'vec2');
    const streakBox = uniform(new three.Vector3(40, 24, 15));
    const streakScroll = WEATHER_PARTICLES.streakClasses.map(() => uniform(new three.Vector2()));
    const streakDir = uniform(new three.Vector2(0, -1));
    const streakSize = uniform(new three.Vector2(0.85, 0.04));
    const streakColor = uniform(new three.Color(0xdfe8f2));
    const streakOpacity = uniform(0);
    const streakPhase = mix(
        mix(streakScroll[0], streakScroll[1], step(0.34, seed.z)),
        streakScroll[2],
        step(0.67, seed.z)
    );
    const streakCell = fract(seed.xy.add(streakPhase)).sub(0.5).mul(streakBox.xy);
    const streakLength = corner.y.mul(streakSize.x).mul(seed.z.mul(0.6).add(0.7));
    const streakOffset = streakDir
        .mul(streakLength)
        .add(vec2(streakDir.y.negate(), streakDir.x).mul(corner.x.mul(streakSize.y)));
    // Depth: far streaks behind the playfield, the nearest pass in front of the rider (z -9 .. +6).
    streakMaterial.positionNode = vec3(streakCell.add(streakOffset), seed.z.mul(streakBox.z).sub(9));
    streakMaterial.colorNode = streakColor;
    streakMaterial.opacityNode = float(1)
        .sub(abs(corner.y.mul(2)))
        .mul(streakOpacity)
        .mul(seed.x.mul(0.5).add(0.5))
        .mul(seed.z.mul(0.5).add(0.5));
    const streaks = new three.Mesh(streakGeometry, streakMaterial);
    streaks.name = 'Journey_weather_streaks';
    streaks.frustumCulled = false;
    streaks.visible = false;

    // Banks: large soft ellipses drifting low over the dunes, behind the playfield.
    const bankGeometry = quadGeometry(three, bankCapacity, 31);
    const bankMaterial = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
    });
    const bankBox = uniform(new three.Vector2(66, 3.5));
    const bankScroll = WEATHER_PARTICLES.bankClasses.map(() => uniform(0));
    const bankY = uniform(-4);
    const bankSize = uniform(new three.Vector2(16, 3));
    const bankColor = uniform(new three.Color(0xe8e6ea));
    const bankOpacity = uniform(0);
    const bankPhase = mix(bankScroll[0], bankScroll[1], step(0.5, seed.z));
    const bankX = fract(seed.x.add(bankPhase)).sub(0.5).mul(bankBox.x);
    const bankScale = bankSize.mul(seed.z.mul(0.6).add(0.7));
    bankMaterial.positionNode = vec3(
        bankX.add(corner.x.mul(bankScale.x)),
        bankY.add(seed.y.mul(bankBox.y)).add(corner.y.mul(bankScale.y)),
        seed.z.mul(11).sub(6)
    );
    const radius = clamp(float(1).sub(corner.dot(corner).mul(4)), 0, 1);
    bankMaterial.colorNode = bankColor;
    bankMaterial.opacityNode = radius.mul(radius).mul(bankOpacity).mul(seed.y.mul(0.4).add(0.6));
    const banks = new three.Mesh(bankGeometry, bankMaterial);
    banks.name = 'Journey_weather_banks';
    banks.frustumCulled = false;
    banks.visible = false;

    let time = 0,
        bankGround = NaN,
        disposed = false;
    let streakLimit = streakCapacity,
        bankLimit = bankCapacity;

    function setLimits(streakCount: number, bankCount: number) {
        streakLimit = streakCount >= 1 ? Math.min(streakCapacity, Math.floor(streakCount)) : streakCapacity;
        bankLimit = bankCount >= 1 ? Math.min(bankCapacity, Math.floor(bankCount)) : bankCapacity;
    }

    function hide(mesh: Mesh, geometry: BufferGeometry) {
        if (!mesh.visible) return;
        mesh.visible = false;
        geometry.setDrawRange(0, 0);
    }

    function updateStreaks(frame: WeatherFrame, fx: WeatherFx) {
        const thin = fx.thin,
            weather = frame.weather;
        const gust = weather?.gust ?? 0;
        const rain = fx.drizzle * thin;
        const sand = fx.sandstorm * thin;
        // Breeze: a few sand wisps on the gusts, desert and canyon only.
        const wisp = fx.breeze * fx.dusty * gust * 0.25;
        const amount = Math.max(rain, sand, wisp);
        const count = weatherCount(streakLimit, amount);
        if (count === 0) {
            hide(streaks, streakGeometry);
            return;
        }
        const sandShare = (sand + wisp) / Math.max(1e-6, rain + sand + wisp);
        const headwind = weather?.headwind ?? 0;
        const vx = lerp(-1.5 - 3 * headwind, -15 - 6 * gust, sandShare);
        const vy = lerp(-13, -1.4, sandShare);
        const speed = Math.hypot(vx, vy) || 1;
        streakDir.value.set(vx / speed, vy / speed);
        streakSize.value.set(lerp(0.85, 1.5, sandShare), lerp(0.04, 0.05, sandShare));
        streakColor.value.copy(frame.colors.rain).lerp(frame.colors.dust, sandShare);
        streakOpacity.value = lerp(0.34, 0.42, sandShare) * (0.55 + 0.45 * Math.min(1, amount));
        const boxX = frame.viewW + 6,
            boxY = frame.viewH + 6;
        streakBox.value.set(boxX, boxY, 15);
        const classes = WEATHER_PARTICLES.streakClasses;
        for (let k = 0; k < classes.length; k++) {
            streakScroll[k].value.set(
                scrollPhase(vx, time, frame.camX, classes[k], boxX),
                scrollPhase(vy, time, frame.camY, classes[k], boxY)
            );
        }
        streaks.position.set(frame.camX, frame.camY, 0);
        streakGeometry.setDrawRange(0, count * 6);
        streaks.visible = true;
    }

    function updateBanks(frame: WeatherFrame, fx: WeatherFx) {
        const thin = fx.thin;
        const mist = fx.mist * thin,
            sand = fx.sandstorm * thin,
            rain = fx.drizzle * thin * 0.5;
        const amount = Math.min(1, mist + sand + rain);
        if (amount < 0.01) {
            hide(banks, bankGeometry);
            return;
        }
        const total = mist + sand + rain;
        const sandShare = sand / total,
            rainShare = rain / total,
            mistShare = mist / total;
        bankSize.value.set(
            16 * mistShare + 20 * sandShare + 18 * rainShare,
            3 * mistShare + 3.6 * sandShare + 3.2 * rainShare
        );
        bankOpacity.value = Math.min(0.3, mist * 0.26 + sand * 0.3 + rain * 0.28);
        bankColor.value.copy(frame.colors.haze);
        const vx = -(0.5 * mistShare + 4 * sandShare + 1.2 * rainShare);
        const boxX = frame.viewW + 34;
        bankBox.value.set(boxX, 3.5);
        const classes = WEATHER_PARTICLES.bankClasses;
        for (let k = 0; k < classes.length; k++)
            bankScroll[k].value = scrollPhase(vx, time, frame.camX, classes[k], boxX);
        const ground = Number.isFinite(frame.ground) ? frame.ground : frame.camY - 4;
        // Low over the dunes, eased so skyway jumps do not drag the banks along.
        bankGround = Number.isFinite(bankGround)
            ? bankGround + (ground - bankGround) * Math.min(1, frame.delta * 1.5)
            : ground;
        bankY.value = bankGround - frame.camY - 0.6;
        // Object z -10 (vertices -16 .. -5): sorted behind the playfield's transparents.
        banks.position.set(frame.camX, frame.camY, -10);
        bankGeometry.setDrawRange(0, bankLimit * 6);
        banks.visible = true;
    }

    function update(frame: WeatherFrame | null | undefined) {
        if (disposed) return;
        const fx = frame?.fx;
        if (!fx) {
            hide(streaks, streakGeometry);
            hide(banks, bankGeometry);
            return;
        }
        time += Math.max(0, frame.delta || 0);
        updateStreaks(frame, fx);
        updateBanks(frame, fx);
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const mesh of [streaks, banks]) {
            mesh.parent?.remove(mesh);
            mesh.dispatchEvent?.({ type: 'dispose' });
        }
        streakGeometry.dispose();
        bankGeometry.dispose();
        streakMaterial.dispose();
        bankMaterial.dispose();
    }

    return {
        streaks,
        banks,
        meshes: [banks, streaks],
        update,
        setLimits,
        dispose,
        get time() {
            return time;
        },
        get limits() {
            return { streaks: streakLimit, banks: bankLimit };
        },
    };
}

// ---------------------------------------------------------------------------
// Horizons 3.0 V4 (VfxAgent): pooled event bursts. One plain Mesh of merged
// quads, i.e. one draw call while anything is alive and 0 draws when idle
// (visible false and an empty draw range, ISS-032). The CPU writes the live
// quads compacted at the front each frame. The layout is: position (anchored at
// the caller's anchor for float32 precision), fxColor rgba (colours may exceed 1
// so sparks reach the bloom), fxShape (0 soft disc, 1 thin ring, 2 hard chip) and
// a static fxCorner. Spawning never allocates: presets are frozen tables, and
// colour overrides are reused {r,g,b}. When the pool is full, the oldest slot of
// the tier limit is overwritten.
//   life (s), size0 → size1 (u, ease-out), stretch (length / width), gravity
//   (u/s², negative rises), drag (1/s), alpha, shape, colour, align (1 = the long
//   axis follows the velocity).
const preset = (
    values: Omit<BurstPreset, 'stretch' | 'gravity' | 'drag' | 'shape' | 'align'> & Partial<BurstPreset>
): Readonly<BurstPreset> => Object.freeze({ stretch: 1, gravity: 0, drag: 0, shape: 0, align: 0, ...values });
export const BURST = Object.freeze({
    dust: preset({
        life: 0.55,
        size0: 0.32,
        size1: 0.95,
        gravity: -0.5,
        drag: 2.4,
        alpha: 0.5,
        r: 0.93,
        g: 0.8,
        b: 0.62,
    }),
    // R2 grind chips (formerly Feedback's 24-slot InstancedMesh), pale stone gold.
    grindSpark: preset({
        life: 0.3,
        size0: 0.15,
        size1: 0.02,
        gravity: 9,
        alpha: 0.9,
        shape: 2,
        r: 1.0,
        g: 0.8,
        b: 0.52,
    }),
    spark: preset({
        life: 0.3,
        size0: 0.1,
        size1: 0.03,
        stretch: 3.4,
        gravity: 7,
        drag: 0.6,
        alpha: 1,
        r: 2.4,
        g: 1.9,
        b: 1.1,
        align: 1,
    }),
    crestRing: preset({ life: 0.26, size0: 0.35, size1: 1.35, shape: 1, alpha: 0.85, r: 2.0, g: 1.6, b: 0.95 }),
    speedLine: preset({
        life: 0.3,
        size0: 0.08,
        size1: 0.05,
        stretch: 13,
        drag: 1.2,
        alpha: 0.55,
        r: 1.05,
        g: 1.0,
        b: 0.92,
        align: 1,
    }),
    flash: preset({ life: 0.16, size0: 0.15, size1: 0.1, alpha: 0.95, r: 2.2, g: 2.2, b: 2.2 }),
    chip: preset({
        life: 0.7,
        size0: 0.13,
        size1: 0.08,
        gravity: 12,
        drag: 0.4,
        alpha: 1,
        shape: 2,
        r: 0.36,
        g: 0.27,
        b: 0.2,
    }),
    debris: preset({
        life: 0.7,
        size0: 0.45,
        size1: 1.35,
        gravity: -0.3,
        drag: 2.8,
        alpha: 0.46,
        r: 0.62,
        g: 0.5,
        b: 0.4,
    }),
    grain: preset({
        life: 1.3,
        size0: 0.08,
        size1: 0.05,
        gravity: 2.4,
        drag: 0.3,
        alpha: 0.62,
        r: 0.9,
        g: 0.78,
        b: 0.6,
    }),
    lift: preset({
        life: 1.1,
        size0: 0.28,
        size1: 0.8,
        gravity: -1.1,
        drag: 0.8,
        alpha: 0.36,
        r: 0.72,
        g: 0.55,
        b: 0.38,
    }),
    flowRing: preset({ life: 0.55, size0: 0.7, size1: 3.6, shape: 1, alpha: 0.7, r: 2.2, g: 1.5, b: 0.7 }),
    flowGlow: preset({ life: 0.35, size0: 0.9, size1: 2.0, alpha: 0.32, r: 2.0, g: 1.4, b: 0.7 }),
});

export function createBurstPool(three: ThreeLib, capacity = 64) {
    const cap = Math.max(1, Math.floor(capacity));
    const geometry = new three.BufferGeometry();
    const positions = new Float32Array(cap * 12);
    const colors = new Float32Array(cap * 16);
    const shapes = new Float32Array(cap * 4);
    const corners = new Float32Array(cap * 8);
    const indices = new Uint16Array(cap * 6);
    const cx = [-1, 1, 1, -1],
        cy = [-1, -1, 1, 1];
    for (let q = 0; q < cap; q++) {
        for (let v = 0; v < 4; v++) {
            corners[q * 8 + v * 2] = cx[v];
            corners[q * 8 + v * 2 + 1] = cy[v];
        }
        const o = q * 6,
            b = q * 4;
        indices[o] = b;
        indices[o + 1] = b + 1;
        indices[o + 2] = b + 2;
        indices[o + 3] = b;
        indices[o + 4] = b + 2;
        indices[o + 5] = b + 3;
    }
    const dynamic = <T extends BufferAttribute>(bufferAttribute: T): T => {
        if (three.DynamicDrawUsage !== undefined) bufferAttribute.setUsage?.(three.DynamicDrawUsage);
        return bufferAttribute;
    };
    const positionAttribute = dynamic(new three.BufferAttribute(positions, 3));
    const colorAttribute = dynamic(new three.BufferAttribute(colors, 4));
    const shapeAttribute = dynamic(new three.BufferAttribute(shapes, 1));
    geometry.setAttribute('position', positionAttribute);
    geometry.setAttribute('fxColor', colorAttribute);
    geometry.setAttribute('fxShape', shapeAttribute);
    geometry.setAttribute('fxCorner', new three.BufferAttribute(corners, 2));
    geometry.setIndex(new three.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const material = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
    });
    const corner = attribute('fxCorner', 'vec2'),
        color = attribute('fxColor', 'vec4'),
        shape = attribute('fxShape', 'float');
    const radius = length(corner);
    const soft = smoothstep(1, 0.1, radius);
    const ring = smoothstep(0.6, 0.82, radius).mul(smoothstep(1, 0.86, radius));
    const hard = smoothstep(1, 0.72, radius);
    material.colorNode = color.xyz;
    material.opacityNode = color.w.mul(mix(mix(soft, ring, step(0.5, shape)), hard, step(1.5, shape)));
    const mesh = new three.Mesh(geometry, material);
    mesh.name = 'JourneyBursts';
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 2;

    // Per-slot state (typed arrays, no objects).
    const px = new Float64Array(cap),
        py = new Float64Array(cap),
        pz = new Float32Array(cap);
    const vx = new Float32Array(cap),
        vy = new Float32Array(cap);
    const age = new Float32Array(cap),
        life = new Float32Array(cap);
    const size0 = new Float32Array(cap),
        size1 = new Float32Array(cap),
        stretch = new Float32Array(cap);
    const gravity = new Float32Array(cap),
        drag = new Float32Array(cap),
        alpha = new Float32Array(cap);
    const red = new Float32Array(cap),
        green = new Float32Array(cap),
        blue = new Float32Array(cap);
    const kind = new Float32Array(cap),
        align = new Uint8Array(cap),
        cosA = new Float32Array(cap),
        sinA = new Float32Array(cap);
    const counters = new Int32Array(3); // [next, live, limit]
    counters[2] = cap;
    let disposed = false;

    function setLimit(count: number) {
        counters[2] = count >= 1 ? Math.min(cap, Math.floor(count)) : cap;
        if (counters[0] >= counters[2]) counters[0] = 0;
    }

    // spawn(preset, x, y, z, vx, vy, scale = 1, stretch = NaN (preset), color = null {r,g,b}, angle = 0)
    function spawn(
        p: BurstPreset | null | undefined,
        x: number,
        y: number,
        z: number,
        velocityX = 0,
        velocityY = 0,
        scale = 1,
        stretchOverride = NaN,
        tint: RgbColor | null = null,
        angle = 0
    ) {
        if (disposed || !p) return -1;
        const slot = counters[0];
        counters[0] = (slot + 1) % counters[2];
        px[slot] = x;
        py[slot] = y;
        pz[slot] = z;
        vx[slot] = velocityX;
        vy[slot] = velocityY;
        age[slot] = 0;
        life[slot] = p.life;
        size0[slot] = p.size0 * scale;
        size1[slot] = p.size1 * scale;
        stretch[slot] = stretchOverride > 0 ? stretchOverride : p.stretch;
        gravity[slot] = p.gravity;
        drag[slot] = p.drag;
        alpha[slot] = p.alpha;
        red[slot] = tint ? tint.r : p.r;
        green[slot] = tint ? tint.g : p.g;
        blue[slot] = tint ? tint.b : p.b;
        kind[slot] = p.shape;
        align[slot] = p.align;
        cosA[slot] = Math.cos(angle);
        sinA[slot] = Math.sin(angle);
        return slot;
    }

    function update(delta: number, anchorX: number, anchorY: number) {
        if (disposed) return 0;
        const dt = delta > 0 ? delta : 0;
        let n = 0;
        for (let i = 0; i < cap; i++) {
            if (age[i] >= life[i]) continue;
            age[i] += dt;
            if (age[i] >= life[i]) continue;
            vy[i] -= gravity[i] * dt;
            if (drag[i] > 0) {
                const damp = 1 / (1 + drag[i] * dt);
                vx[i] *= damp;
                vy[i] *= damp;
            }
            px[i] += vx[i] * dt;
            py[i] += vy[i] * dt;
            const k = age[i] / life[i];
            const ease = 1 - (1 - k) * (1 - k);
            const size = size0[i] + (size1[i] - size0[i]) * ease;
            const a = alpha[i] * Math.min(1, k / 0.12) * (1 - k);
            let ux = cosA[i],
                uy = sinA[i];
            if (align[i]) {
                const speed = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]); // Math.hypot boxes its args (not inlined)
                if (speed > 1e-4) {
                    ux = vx[i] / speed;
                    uy = vy[i] / speed;
                }
            }
            const hw = size * 0.5,
                hl = hw * stretch[i];
            const x = px[i] - anchorX,
                y = py[i] - anchorY,
                z = pz[i];
            const lx = ux * hl,
                ly = uy * hl,
                wx = -uy * hw,
                wy = ux * hw;
            const o = n * 12;
            positions[o] = x - lx - wx;
            positions[o + 1] = y - ly - wy;
            positions[o + 2] = z;
            positions[o + 3] = x + lx - wx;
            positions[o + 4] = y + ly - wy;
            positions[o + 5] = z;
            positions[o + 6] = x + lx + wx;
            positions[o + 7] = y + ly + wy;
            positions[o + 8] = z;
            positions[o + 9] = x - lx + wx;
            positions[o + 10] = y - ly + wy;
            positions[o + 11] = z;
            const c = n * 16;
            for (let v = 0; v < 4; v++) {
                colors[c + v * 4] = red[i];
                colors[c + v * 4 + 1] = green[i];
                colors[c + v * 4 + 2] = blue[i];
                colors[c + v * 4 + 3] = a;
                shapes[n * 4 + v] = kind[i];
            }
            n++;
        }
        const was = counters[1];
        counters[1] = n;
        if (n === 0) {
            if (was !== 0 || mesh.visible) {
                mesh.visible = false;
                geometry.setDrawRange(0, 0);
            }
            return 0;
        }
        mesh.position.set(anchorX, anchorY, 0);
        geometry.setDrawRange(0, n * 6);
        mesh.visible = true;
        positionAttribute.needsUpdate = true;
        colorAttribute.needsUpdate = true;
        shapeAttribute.needsUpdate = true;
        return n;
    }

    function clear() {
        age.fill(0);
        life.fill(0);
        counters[0] = 0;
        counters[1] = 0;
        mesh.visible = false;
        geometry.setDrawRange(0, 0);
    }

    function dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        mesh.parent?.remove(mesh);
        mesh.dispatchEvent?.({ type: 'dispose' });
        geometry.dispose();
        material.dispose();
    }

    return {
        mesh,
        spawn,
        update,
        clear,
        setLimit,
        dispose,
        get live() {
            return counters[1];
        },
        get limit() {
            return counters[2];
        },
        get capacity() {
            return cap;
        },
    };
}

// ---------------------------------------------------------------------------
// V4 Flow ribbon and aura: one additive plain Mesh, i.e. one draw call while
// Flow shows and 0 when it is off. A ring of recent rider positions (spaced
// ≥ RIBBON.spacing u, aged out after RIBBON.life s) becomes a tapered strip.
// The first quad is the warm aura behind the rider. Attribute `rib` = (alpha,
// cornerX, cornerY, mode): mode 0 ribbon (soft across the width), 1 aura (soft disc).
export const RIBBON = Object.freeze({ spacing: 0.28, life: 0.5, z: 0.45, auraZ: 0.4, auraSize: 1.25 });

export function createFlowRibbon(three: ThreeLib, capacity = 40) {
    const cap = Math.max(3, Math.floor(capacity));
    const vertexCount = 4 + cap * 2;
    const positions = new Float32Array(vertexCount * 3);
    const rib = new Float32Array(vertexCount * 4);
    const indices = new Uint16Array(6 + (cap - 1) * 6);
    indices.set([0, 1, 2, 0, 2, 3], 0);
    for (let s = 0; s < cap - 1; s++) {
        const a = 4 + s * 2,
            o = 6 + s * 6;
        indices[o] = a;
        indices[o + 1] = a + 1;
        indices[o + 2] = a + 3;
        indices[o + 3] = a;
        indices[o + 4] = a + 3;
        indices[o + 5] = a + 2;
    }
    const auraCorners = [-1, -1, 1, -1, 1, 1, -1, 1];
    for (let v = 0; v < 4; v++) {
        rib[v * 4 + 1] = auraCorners[v * 2];
        rib[v * 4 + 2] = auraCorners[v * 2 + 1];
        rib[v * 4 + 3] = 1;
    }
    for (let p = 0; p < cap; p++) {
        rib[(4 + p * 2) * 4 + 2] = -1;
        rib[(5 + p * 2) * 4 + 2] = 1;
    }
    const geometry = new three.BufferGeometry();
    const positionAttribute = new three.BufferAttribute(positions, 3);
    const ribAttribute = new three.BufferAttribute(rib, 4);
    if (three.DynamicDrawUsage !== undefined) {
        positionAttribute.setUsage?.(three.DynamicDrawUsage);
        ribAttribute.setUsage?.(three.DynamicDrawUsage);
    }
    geometry.setAttribute('position', positionAttribute);
    geometry.setAttribute('rib', ribAttribute);
    geometry.setIndex(new three.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const tint = uniform(new three.Color(1.25, 0.78, 0.36));
    const data = attribute('rib', 'vec4');
    const across = float(1).sub(data.z.mul(data.z));
    const disc = smoothstep(1, 0, length(vec2(data.y, data.z)));
    const material = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
        blending: three.AdditiveBlending,
    });
    material.colorNode = tint;
    material.opacityNode = data.x.mul(mix(across, disc.mul(disc), data.w));
    const mesh = new three.Mesh(geometry, material);
    mesh.name = 'JourneyFlowRibbon';
    mesh.frustumCulled = false;
    mesh.visible = false;

    const hx = new Float64Array(cap),
        hy = new Float64Array(cap),
        hage = new Float32Array(cap);
    // Live rider position staged in a typed array: mixing the tagged arguments with
    // the typed-array history reads made V8 box one double per frame (~10 B).
    const live = new Float64Array(2);
    const state = new Int32Array(3); // [head (newest slot), count, limit]
    state[2] = cap;
    let disposed = false;

    function setLimit(count: number) {
        state[2] = count >= 3 ? Math.min(cap, Math.floor(count)) : cap;
    }

    // update(delta, x, y, ribbonAlpha, halfWidth, auraAlpha): pushes (x, y) while
    // ribbonAlpha > 0, ages the points and rewrites the strip. Returns the live point count.
    function update(
        delta: number,
        riderX: number,
        riderY: number,
        ribbonAlpha: number,
        halfWidth: number,
        auraAlpha: number
    ) {
        if (disposed) return 0;
        live[0] = riderX;
        live[1] = riderY;
        const x = live[0],
            y = live[1];
        // Integer anchor (small offsets, and Smi arguments to position.set).
        const ax = Math.round(x),
            ay = Math.round(y);
        const dt = delta > 0 ? delta : 0;
        const limit = state[2];
        let count = Math.min(state[1], limit);
        for (let i = 0; i < count; i++) hage[(state[0] - i + cap) % cap] += dt;
        while (count > 0 && hage[(state[0] - count + 1 + cap) % cap] >= RIBBON.life) count--;
        if (ribbonAlpha > 0.004) {
            const head = state[0];
            const mx = x - hx[head],
                my = y - hy[head];
            const moved = count === 0 || mx * mx + my * my >= RIBBON.spacing * RIBBON.spacing;
            if (moved) {
                const slot = count === 0 ? head : (head + 1) % cap;
                hx[slot] = x;
                hy[slot] = y;
                hage[slot] = 0;
                state[0] = slot;
                count = Math.min(limit, count + 1);
            }
        }
        state[1] = count;
        const aura = auraAlpha > 0.004;
        const segments = count >= 2 && ribbonAlpha > 0.004 ? count : 0;
        if (!aura && segments === 0) {
            if (mesh.visible) {
                mesh.visible = false;
                geometry.setDrawRange(0, 0);
            }
            return count;
        }
        mesh.position.set(ax, ay, RIBBON.z);
        // Aura quad (vertices 0..3).
        const size = RIBBON.auraSize + halfWidth * 2;
        for (let v = 0; v < 4; v++) {
            positions[v * 3] = x - ax + AURA_X[v] * size;
            positions[v * 3 + 1] = y - ay + AURA_Y[v] * size - 0.05;
            positions[v * 3 + 2] = RIBBON.auraZ - RIBBON.z;
            rib[v * 4] = auraAlpha;
        }
        // Strip: point 0 = the rider (live head), then the history newest → oldest.
        for (let i = 0; i < segments; i++) {
            const slot = (state[0] - i + cap) % cap;
            const px = i === 0 ? x : hx[slot],
                py = i === 0 ? y : hy[slot];
            const prev = (slot + 1) % cap,
                next = (slot - 1 + cap) % cap;
            const fromX = i === 0 ? x : hx[prev],
                fromY = i === 0 ? y : hy[prev];
            const bx = i === segments - 1 ? px : hx[next],
                by = i === segments - 1 ? py : hy[next];
            let dx = fromX - bx,
                dy = fromY - by;
            const len = Math.sqrt(dx * dx + dy * dy);
            if (len > 1e-5) {
                dx /= len;
                dy /= len;
            } else {
                dx = 1;
                dy = 0;
            }
            const k = i / Math.max(1, segments - 1);
            const fade = (1 - hage[slot] / RIBBON.life) * (1 - k);
            const width = halfWidth * (1 - k * 0.8);
            const a = (4 + i * 2) * 3,
                b = a + 3;
            positions[a] = px - fromX - dy * width;
            positions[a + 1] = py - fromY + dx * width;
            positions[a + 2] = 0;
            positions[b] = px - fromX + dy * width;
            positions[b + 1] = py - fromY - dx * width;
            positions[b + 2] = 0;
            rib[(4 + i * 2) * 4] = ribbonAlpha * fade;
            rib[(5 + i * 2) * 4] = ribbonAlpha * fade;
        }
        const start = aura ? 0 : 6;
        const drawn = (aura ? 6 : 0) + Math.max(0, segments - 1) * 6;
        geometry.setDrawRange(start, drawn);
        mesh.visible = drawn > 0;
        positionAttribute.needsUpdate = true;
        ribAttribute.needsUpdate = true;
        return count;
    }

    function clear() {
        state[1] = 0;
        hage.fill(0);
        mesh.visible = false;
        geometry.setDrawRange(0, 0);
    }

    function dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        mesh.parent?.remove(mesh);
        mesh.dispatchEvent?.({ type: 'dispose' });
        geometry.dispose();
        material.dispose();
    }

    return {
        mesh,
        tint,
        update,
        clear,
        setLimit,
        dispose,
        get points() {
            return state[1];
        },
        get capacity() {
            return cap;
        },
    };
}
const AURA_X = Object.freeze([-1, 1, 1, -1]),
    AURA_Y = Object.freeze([-1, -1, 1, 1]);
