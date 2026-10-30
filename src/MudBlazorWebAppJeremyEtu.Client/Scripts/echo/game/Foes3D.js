// @ts-check
// Lit 3D enemies and projectiles for the Echos game. Everything is built in code (lathe/sphere
// geometry painted with vertex colours, merged per moving part) and animated from the simulation
// data only: the lead moves `root`, these rigs only pose their insides.
//
// Conventions: a creature looks along local +Z (toward the camera) and turns by a yaw of
// `facing * spread` so it reads in three-quarter view; `root` origin is the centre of the feet.
// Resource policy: geometries (and the shot materials) live in a module cache with reference
// counting. `dispose()` releases only this instance (its cloned materials, its share of the cache);
// the shared resources are freed when the last user is gone. `disposeFoes3DCache()` frees the
// whole cache at once (hot reload, tests, end of session).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * @typedef {{ armUp: number, armDown: number, lean: number, drop: number, stretch: number, eyes: number, glow: number, closed: number, limp: number }} Pose
 * @typedef {'armUp' | 'armDown' | 'lean' | 'drop' | 'stretch' | 'closed' | 'limp'} PoseKey
 * @typedef {(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color) => number | void} Painter
 * @typedef {(c: THREE.Color, x: number, y: number, z: number, nx: number, ny: number, nz: number) => void} RampExtra
 * @typedef {{ x: number, facing: number, hurtAt: number, guardAt: number, alive: boolean, exposed: number, telegraph: number, hp: number, phase: string }} Foe3DInput
 * @typedef {{ time?: number, reduced?: boolean } | null | undefined} Foe3DState
 * @typedef {{ vx: number }} Shot3DInput
 * @typedef {(foe: Foe3DInput, state: Foe3DState, dt: number) => void} FoeUpdate
 * @typedef {{ root: THREE.Group, update: FoeUpdate, dispose: () => void, reduced: boolean }} Foe3DHandle
 * @typedef {{ root: THREE.Group, update: (shot: Shot3DInput, state: Foe3DState, dt: number) => void, dispose: () => void, reduced: boolean }} Shot3DHandle
 * @typedef {{ value: Record<string, unknown>, refs: number }} CacheEntry
 * @typedef {ReturnType<typeof createRig>} Rig
 */

export const FOE_BOXES = Object.freeze({
    ronceur: Object.freeze({ w: 0.88, h: 1.35 }),
    carapace: Object.freeze({ w: 1.0, h: 1.4 }),
    tireur: Object.freeze({ w: 0.9, h: 1.35 }),
    luciole: Object.freeze({ w: 0.8, h: 0.9 }),
    gardien: Object.freeze({ w: 2.4, h: 3.1 })
});
export const FOE3D_KINDS = Object.freeze(Object.keys(FOE_BOXES));
export const SHOT3D_KINDS = Object.freeze(['seed', 'wave']);

const TAU = Math.PI * 2;
/** @param {number} value */
const clamp01 = value => Math.max(0, Math.min(1, value));
/** @type {(a: number, b: number, t: number) => number} */
const lerp = (a, b, t) => a + (b - a) * t;
/** @type {(a: number, b: number, value: number) => number} */
const smooth = (a, b, value) => { const t = clamp01((value - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---- pure helpers (unit tested) -----------------------------------------------------------------
/** @type {(current: number, target: number, rate: number, dt: number) => number} */
export const damp = (current, target, rate, dt) => target + (current - target) * Math.exp(-rate * Math.max(0, dt));
// 1 right after `at`, falling linearly to 0 after `span` seconds; 0 before `at` or when never set.
/**
 * @param {number} time
 * @param {number} at
 * @param {number} [span]
 */
export function flashLevel(time, at, span = 0.15) { const age = time - at; return at >= 0 && age >= 0 && age < span ? 1 - age / span : 0; }
// 0..1 eyelid closure: one quick blink every 3.6 s, offset per creature.
/**
 * @param {number} t
 * @param {number} [seed]
 */
export function blinkAmount(t, seed = 0) { const p = ((t + seed * 1.37) % 3.6 + 3.6) % 3.6; return p < 3.4 ? 0 : Math.sin(Math.PI * (p - 3.4) / 0.2); }
// Body yaw: the creature turns toward the way it faces.
/** @type {(facing: number, spread: number) => number} */
export const yawFor = (facing, spread) => (facing < 0 ? -1 : 1) * spread;
// How far a shooter is into its wind-up (0 at the start, 1 when it fires).
/** @type {(remaining: number, total: number) => number} */
export const windUp = (remaining, total) => total > 0 ? clamp01(1 - remaining / total) : 0;
// Target pose of the root golem per phase (angles in radians, offsets in metres); shared, never mutated.
/** @type {Readonly<Record<string, Readonly<Pose>>>} */
const POSES = Object.freeze({
    idle: Object.freeze({ armUp: 0, armDown: 0, lean: 0.1, drop: -0.04, stretch: 1, eyes: 0.28, glow: 0, closed: 0, limp: 0 }),
    walk: Object.freeze({ armUp: 0, armDown: 0, lean: 0.04, drop: 0, stretch: 1, eyes: 1, glow: 0, closed: 0, limp: 0 }),
    rage: Object.freeze({ armUp: 0, armDown: 0, lean: 0.06, drop: 0, stretch: 1, eyes: 1.25, glow: 0.2, closed: 0, limp: 0 }),
    telegraph: Object.freeze({ armUp: 1, armDown: 0, lean: -0.16, drop: 0.04, stretch: 1.05, eyes: 1.6, glow: 1, closed: 0, limp: 0 }),
    slam: Object.freeze({ armUp: 0, armDown: 1, lean: 0.3, drop: -0.2, stretch: 0.94, eyes: 1.2, glow: 0.5, closed: 0, limp: 0 }),
    stun: Object.freeze({ armUp: 0, armDown: 0, lean: 0.34, drop: -0.34, stretch: 0.93, eyes: 0, glow: 0, closed: 1, limp: 1 })
});
/** @type {(phase: string, enraged?: boolean) => Readonly<Pose>} */
export const gardienPose = (phase, enraged = false) => (phase === 'walk' && enraged ? POSES.rage : POSES[phase] ?? POSES.idle);

// ---- geometry kit -------------------------------------------------------------------------------
const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * @param {[number, number][]} points
 * @param {number} seg
 */
function lathe(points, seg) { return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
// Revolved solid along +Y from y=0 to len, radius(u) for u in 0..1 (0 at both poles for a closed shape).
/**
 * @param {number} len
 * @param {(u: number) => number} radius
 * @param {number} [seg]
 * @param {number} [rings]
 */
function revolve(len, radius, seg = 16, rings = 10) {
    /** @type {[number, number][]} */
    const points = []; for (let i = 0; i <= rings; i++) { const u = i / rings; points.push([Math.max(0, radius(u)), u * len]); }
    return lathe(points, seg);
}
// Unit-sphere sampled by angle (even rings), optionally pumpkin-ridged around the vertical axis.
/**
 * @param {number} rx
 * @param {number} ry
 * @param {number} rz
 * @param {{ seg?: number, rings?: number, ridge?: number, amp?: number, bumpy?: number }} [options]
 */
function ellipsoid(rx, ry, rz, { seg = 14, rings = 9, ridge = 0, amp = 0, bumpy = 0 } = {}) {
    /** @type {[number, number][]} */
    const points = []; for (let i = 0; i <= rings; i++) { const a = Math.PI * i / rings; points.push([Math.sin(a), -Math.cos(a)]); }
    const geo = lathe(points, seg);
    if (ridge || bumpy) mutate(geo, p => {
        const k = 1 + (ridge ? amp * Math.cos(ridge * Math.atan2(p.z, p.x)) : 0) + bumpy * Math.sin(p.x * 9 + p.y * 7) * Math.sin(p.z * 8 - p.y * 5);
        const edge = Math.sqrt(Math.max(0, 1 - p.y * p.y)); p.x *= 1 + (k - 1) * edge; p.z *= 1 + (k - 1) * edge;
    });
    return geo.scale(rx, ry, rz);
}
// Rounded limb/cylinder from y=0 (radius r0) to y=len (radius r1).
/**
 * @param {number} len
 * @param {number} r0
 * @param {number} r1
 * @param {number} [seg]
 * @param {number} [rings]
 */
function limb(len, r0, r1, seg = 12, rings = 6) {
    const cap = Math.min(r0, r1) * 0.9 / len;
    return revolve(len, u => lerp(r0, r1, u) * (u < cap ? Math.sqrt(Math.max(0, 1 - ((cap - u) / cap) ** 2)) : u > 1 - cap ? Math.sqrt(Math.max(0, 1 - ((u - 1 + cap) / cap) ** 2)) : 1), seg, rings);
}
// A pointed leaf growing along +Y from the origin: lens-shaped, a little bent along +X.
/**
 * @param {number} len
 * @param {number} width
 * @param {number} thick
 * @param {number} [bend]
 * @param {number} [seg]
 * @param {number} [rings]
 */
function leaf(len, width, thick, bend = 0.1, seg = 8, rings = 8) {
    const geo = revolve(len, u => Math.sin(Math.PI * Math.pow(u, 0.78)) * 0.5, seg, rings);
    mutate(geo, p => { const u = p.y / len; p.x *= width; p.z *= thick / 0.5 * 0.5; p.x += bend * len * u * u; });
    return geo;
}
// A small cone with its base at the origin pointing +Y.
/** @type {(radius: number, height: number, seg?: number) => THREE.ConeGeometry} */
const spike = (radius, height, seg = 6) => new THREE.ConeGeometry(radius, height, seg, 1).translate(0, height / 2, 0);
// Orient a +Y-pointing geometry along `dir` and move it to `pos`.
/**
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Vector3} dir
 * @param {THREE.Vector3} pos
 */
function aim(geo, dir, pos) { _q.setFromUnitVectors(Y_AXIS, _v.copy(dir).normalize()); return geo.applyQuaternion(_q).translate(pos.x, pos.y, pos.z); }
/**
 * @template {THREE.BufferGeometry} G
 * @param {G} geo
 * @param {(p: THREE.Vector3) => void} fn
 * @returns {G}
 */
function mutate(geo, fn) {
    const position = geo.attributes.position; const p = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) { p.fromBufferAttribute(position, i); fn(p); position.setXYZ(i, p.x, p.y, p.z); }
    return geo;
}
// Weld seams and recompute smooth normals; only positions survive, colours are painted afterwards.
/** @param {THREE.BufferGeometry} source */
function clean(source) {
    source.deleteAttribute('uv'); source.deleteAttribute('normal');
    const welded = mergeVertices(source, 1e-4); welded.computeVertexNormals(); source.dispose(); return welded;
}
/**
 * @param {THREE.BufferGeometry} geo
 * @param {Painter} painter
 * @param {boolean} [alpha]
 */
function paint(geo, painter, alpha = false) {
    const position = geo.attributes.position; const normal = geo.attributes.normal; const size = alpha ? 4 : 3;
    const data = new Float32Array(position.count * size);
    for (let i = 0; i < position.count; i++) {
        _c.setRGB(1, 1, 1);
        const a = painter(position.getX(i), position.getY(i), position.getZ(i), normal.getX(i), normal.getY(i), normal.getZ(i), _c);
        data[i * size] = _c.r; data[i * size + 1] = _c.g; data[i * size + 2] = _c.b; if (alpha) data[i * size + 3] = a ?? 1;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(data, size)); return geo;
}
/** @type {(geo: THREE.BufferGeometry, painter: Painter, alpha?: boolean) => THREE.BufferGeometry} */
const solid = (geo, painter, alpha = false) => paint(clean(geo), painter, alpha);
// Vertical colour ramp with a soft baked shade on downward faces (a cheap ambient occlusion).
/**
 * @param {THREE.ColorRepresentation} low
 * @param {THREE.ColorRepresentation} high
 * @param {number} y0
 * @param {number} y1
 * @param {number} [bake]
 * @param {RampExtra | null} [extra]
 * @returns {Painter}
 */
function ramp(low, high, y0, y1, bake = 0.3, extra = null) {
    const lo = new THREE.Color(low); const hi = new THREE.Color(high); const span = (y1 - y0) || 1;
    return (x, y, z, nx, ny, nz, c) => {
        c.copy(lo).lerp(hi, clamp01((y - y0) / span)).multiplyScalar(1 - bake * (0.5 - 0.5 * ny));
        if (extra) extra(c, x, y, z, nx, ny, nz);
    };
}
/** @type {(hex: THREE.ColorRepresentation, bake?: number) => Painter} */
const flat = (hex, bake = 0.25) => ramp(hex, hex, 0, 1, bake);
/** @param {THREE.BufferGeometry[]} parts */
function merge(parts) {
    const list = parts.map(part => part.index ? part.toNonIndexed() : part);
    const merged = mergeGeometries(list, false); for (const part of parts) part.dispose(); for (const part of list) part.dispose(); return merged;
}
/** @param {THREE.BufferGeometry} geo */
const triangles = geo => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

// Glossy cartoon eyes (unlit, so they always glow): sclera + iris + pupil + highlight. One geometry per pair.
/** @param {{ x: number, y?: number, z?: number, r: number, sclera?: string, iris?: string | null, pupil?: string, pupilScale?: number, tilt?: number, look?: number }} options */
function eyePair({ x, y = 0, z = 0, r, sclera = '#ffe19b', iris = null, pupil = '#2b2430', pupilScale = 1, tilt = 0, look = 0 }) {
    const parts = [];
    for (const side of [-1, 1]) {
        const cx = side * x; const rot = side * tilt;
        /** @type {(geo: THREE.BufferGeometry, dx: number, dy: number, dz: number) => THREE.BufferGeometry} */
        const at = (geo, dx, dy, dz) => geo.rotateZ(rot).translate(cx + dx, y + dy, z + dz);
        parts.push(solid(at(ellipsoid(r, r * 1.2, r * 0.8, { seg: 10, rings: 7 }), 0, 0, 0), flat(sclera, 0)));
        let zz = r * 0.5;
        if (iris) { parts.push(solid(at(ellipsoid(r * 0.72, r * 0.9, r * 0.45, { seg: 8, rings: 6 }), look * r * 0.18, -r * 0.08, zz), flat(iris, 0))); zz += r * 0.18; }
        parts.push(solid(at(ellipsoid(r * 0.4 * pupilScale, r * 0.68 * pupilScale, r * 0.32, { seg: 8, rings: 5 }), look * r * 0.3, -r * 0.1, zz + r * 0.14), flat(pupil, 0)));
        parts.push(solid(at(ellipsoid(r * 0.2, r * 0.22, r * 0.12, { seg: 6, rings: 4 }), r * 0.26 + look * r * 0.1, r * 0.42, zz + r * 0.3), flat('#ffffff', 0)));
    }
    return merge(parts);
}
// Soft additive glow disc facing +Z (alpha falls off from the centre), painted in one colour.
/**
 * @param {number} radius
 * @param {THREE.ColorRepresentation} hex
 * @param {number} [power]
 * @param {number} [seg]
 */
function glowDisc(radius, hex, power = 2, seg = 24) {
    const geo = new THREE.RingGeometry(0, radius, seg, 5); const color = new THREE.Color(hex);
    return solid(geo, (x, y, z, nx, ny, nz, c) => { c.copy(color); return Math.pow(1 - clamp01(Math.hypot(x, y) / radius), power); }, true);
}
// Small floating diamonds that orbit when a creature is dazed.
/**
 * @param {number} count
 * @param {number} radius
 * @param {number} size
 * @param {string} [hex]
 */
function sparkGeometry(count, radius, size, hex = '#ffe19b') {
    const parts = [];
    for (let i = 0; i < count; i++) {
        const a = i / count * TAU;
        parts.push(solid(new THREE.OctahedronGeometry(size, 0).scale(0.8, 1.25, 0.8).translate(Math.cos(a) * radius, Math.sin(i * 2.1) * size * 0.8, Math.sin(a) * radius), flat(hex, 0)));
    }
    return merge(parts);
}
// ---- resource cache ----------------------------------------------------------------------------
/** @type {Map<string, CacheEntry>} */
const cache = new Map();
/**
 * @template {Record<string, unknown>} T
 * @param {string} key
 * @param {() => T} build
 * @returns {{ value: T, refs: number }}
 */
function acquire(key, build) {
    let entry = cache.get(key);
    if (!entry) { entry = { value: build(), refs: 0 }; cache.set(key, entry); }
    entry.refs++; return /** @type {{ value: T, refs: number }} */ (entry);
}
/** @param {Record<string, unknown>} value */
const disposeValue = value => { for (const item of Object.values(value)) if (item && typeof item === 'object' && 'dispose' in item && typeof item.dispose === 'function') item.dispose(); };
/**
 * @param {string} key
 * @param {CacheEntry} entry
 */
function release(key, entry) {
    entry.refs--;
    if (entry.refs <= 0 && cache.get(key) === entry) { disposeValue(entry.value); cache.delete(key); }
}
// Frees every cached geometry/material at once. Instances created before the call keep working
// (three.js re-uploads on demand) but should be disposed by their owner as usual.
export function disposeFoes3DCache() { for (const entry of cache.values()) disposeValue(entry.value); cache.clear(); }
export function foes3DCacheSize() { return cache.size; }

// ---- rig plumbing -------------------------------------------------------------------------------
// The light rig has a dark ground hemisphere, so small creatures would turn black underneath. Every
// lit material therefore adds a soft albedo-proportional fill plus a faint cool fresnel rim to its
// emissive term; the injected code is constant, so all instances share one GPU program.
const FILL = 'totalEmissiveRadiance += diffuseColor.rgb * 0.3 + vec3(0.36, 0.62, 0.78) * 0.2 * pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4);';
/** @param {THREE.MeshStandardMaterialParameters} [extra] */
function litMaterial(extra = {}) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, ...extra });
    material.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FILL}`); };
    material.customProgramCacheKey = () => 'foe3d-lit-1';
    return material;
}

const TINT_HURT = [1, 0.2, 0.1];

/**
 * @template {Record<string, unknown>} T
 * @param {string} kind
 * @param {string} key
 * @param {() => T} build
 */
function createRig(kind, key, build) {
    const entry = acquire(key, build); const g = entry.value;
    const root = new THREE.Group(); root.name = `foe3d-${kind}`;
    const pivot = new THREE.Group(); root.add(pivot);
    /** @type {Set<THREE.Material>} */
    const owned = new Set();
    /** @type {THREE.MeshStandardMaterial[]} */
    const lit = [];
    /** @type {<M extends THREE.Material>(material: M) => M} */
    const own = material => { owned.add(material); return material; };
    // Per-instance lit material (cloned parameters, so the GPU program is shared) that can be tinted.
    /** @param {THREE.MeshStandardMaterialParameters} [extra] */
    const body = (extra = {}) => { const m = own(litMaterial(extra)); lit.push(m); return m; };
    /** @param {THREE.MeshBasicMaterialParameters} [extra] */
    const basic = (extra = {}) => own(new THREE.MeshBasicMaterial({ vertexColors: true, ...extra }));
    /** @param {THREE.MeshBasicMaterialParameters} [extra] */
    const glow = (extra = {}) => own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, ...extra }));
/**
     * @template {THREE.Material} M
     * @param {THREE.BufferGeometry} geo
     * @param {M} material
     * @param {THREE.Object3D} [parent]
     * @param {boolean} [cast]
     */
    const mesh = (geo, material, parent = pivot, cast = true) => { const m = new THREE.Mesh(geo, material); m.castShadow = cast; parent.add(m); return m; };
    // Effects (glows, sparks, rings) are not part of the creature's body and are ignored by the box checks.
/**
     * @template {THREE.Material} M
     * @param {THREE.BufferGeometry} geo
     * @param {M} material
     * @param {THREE.Object3D} [parent]
     */
    const fx = (geo, material, parent = pivot) => { const m = mesh(geo, material, parent, false); m.userData.fx = true; return m; };
    const rig = { kind, root, pivot, g, lit, own, body, basic, glow, mesh, fx, reduced: false, disposed: false, release() { if (rig.disposed) return; rig.disposed = true; for (const m of owned) m.dispose(); root.removeFromParent(); release(key, entry); }, state: { t: 0, ready: false, lastX: 0, since: 0, speed: 0, yaw: 0, dir: -1, offset: 0 }, frame: { time: 0, speed: 0, facing: 1, hurt: 0, guard: 0, calm: true } };
    return rig;
}
// Emissive tint (hurt/guard flashes, telegraph glow) and a washed-out grey for dazed foes.
/**
 * @param {THREE.MeshStandardMaterial[]} list
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} grey
 * @param {number} [hurt]
 */
function applyTint(list, r, g, b, grey, hurt = 0) {
    const base = 1 - 0.34 * grey;
    for (const m of list) { m.emissive.setRGB(r + 0.2 * grey, g + 0.21 * grey, b + 0.3 * grey); m.color.setRGB(base - 0.3 * hurt, (base - 0.5 * hurt) * 1.0, (base - 0.5 * hurt) * 1.04); }
}
// Public handle shared by the rigs; `reduced` (reduced motion) can be toggled at any time.
/**
 * @param {Rig} rig
 * @param {FoeUpdate} update
 */
function handle(rig, update) {
    return { root: rig.root, update, dispose: rig.release, set reduced(value) { rig.reduced = !!value; }, get reduced() { return rig.reduced; } };
}
/**
 * @param {Rig} rig
 * @param {Foe3DInput} foe
 * @param {Foe3DState} state
 * @param {number} dt
 * @param {number} spread
 * @param {boolean} [tracksMotion]
 */
function begin(rig, foe, state, dt, spread, tracksMotion = false) {
    const s = rig.state; const f = rig.frame; const time = state?.time ?? 0; const x = foe.x ?? 0;
    if (!s.ready) { s.offset = Math.abs(x) * 1.7 % TAU; s.lastX = x; s.dir = foe.facing < 0 ? -1 : 1; }
    s.t += dt;
    if (tracksMotion) {
        // The sim steps at a fixed rate while frames may come faster: measure speed between actual position changes.
        s.since += dt;
        if (x !== s.lastX) { const v = (x - s.lastX) / Math.max(s.since, 1e-3); s.speed = Math.min(8, Math.abs(v)); if (s.speed > 0.3) s.dir = v < 0 ? -1 : 1; s.lastX = x; s.since = 0; }
        else if (s.since > 0.12) s.speed = 0;
    }
    const facing = tracksMotion ? s.dir : (foe.facing < 0 ? -1 : 1);
    const target = yawFor(facing, spread); s.yaw = s.ready ? damp(s.yaw, target, 11, dt) : target; s.ready = true;
    rig.pivot.rotation.y = s.yaw;
    f.time = time; f.speed = s.speed; f.facing = facing; f.hurt = flashLevel(time, foe.hurtAt, 0.2); f.guard = flashLevel(time, foe.guardAt, 0.15); f.calm = !(rig.reduced || state?.reduced);
    return f;
}

// ---- Ronceur / Carapace (the walkers) -----------------------------------------------------------
/**
 * @param {string} stub
 * @param {string} foot
 */
function legGeometry(stub, foot) {
    return merge([
        solid(limb(0.15, 0.08, 0.09, 10, 4).translate(0, -0.15, 0), flat(stub, 0.3)),
        solid(ellipsoid(0.11, 0.062, 0.145, { seg: 10, rings: 6 }).translate(0, -0.138, 0.05), flat(foot, 0.3))
    ]);
}
/** @param {string} kind */
function walkerGeometry(kind) {
    const armored = kind === 'carapace';
    const shellPaint = armored
        ? ramp('#1d3850', '#4a7596', 0.22, 0.8, 0.2)
        : ramp('#203e5e', '#5b88ad', 0.2, 0.92, 0.2, (c, x, y, z) => { const ridge = 0.5 + 0.5 * Math.cos(7 * Math.atan2(z, x)); c.multiplyScalar(0.8 + 0.28 * ridge); });
    const parts = [
        solid(ellipsoid(armored ? 0.45 : 0.41, armored ? 0.31 : 0.36, armored ? 0.37 : 0.38, { seg: 28, rings: 12, ridge: armored ? 0 : 7, amp: 0.05 }).translate(0, armored ? 0.5 : 0.54, 0), shellPaint)
    ];
    const faceY = armored ? 0.46 : 0.5;
    parts.push(solid(ellipsoid(0.27, 0.2, 0.16, { seg: 14, rings: 8 }).translate(0, faceY, armored ? 0.27 : 0.3), flat(armored ? '#101f30' : '#152538', 0.2)));
    const browY = faceY + 0.17; const browZ = armored ? 0.38 : 0.4;
    for (const side of [-1, 1]) parts.push(solid(new THREE.CapsuleGeometry(0.026, 0.1, 3, 6).rotateZ(Math.PI / 2 + side * 0.42).translate(side * 0.15, browY, browZ), flat('#102030', 0.1)));
    if (!armored) parts.push(solid(new THREE.TorusGeometry(0.062, 0.013, 5, 10, Math.PI).translate(0, faceY - 0.12, 0.43), flat('#0b1822', 0.1)));
    else parts.push(solid(ellipsoid(0.2, 0.09, 0.2, { seg: 10, rings: 6 }).translate(0, 0.77, 0), flat('#e59a78', 0.3)));
    return {
        body: merge(parts),
        eyes: eyePair({ x: 0.14, y: 0, z: 0, r: armored ? 0.07 : 0.074, tilt: armored ? 0 : 0, pupilScale: 1 }),
        leg: legGeometry(armored ? '#3e5a6a' : '#46657c', armored ? '#223648' : '#253d52'),
        crest: merge(armored ? [0, 1, 2].map(i => solid(leaf(0.26, 0.09, 0.03, (i - 1) * -0.1).rotateZ((i - 1) * 0.5), ramp('#c46b55', '#ffc293', 0, 0.26, 0.2))) : [0, 1, 2, 3, 4].map(i => {
            const spread = (i - 2); const len = 0.46 - Math.abs(spread) * 0.07;
            return solid(leaf(len, 0.075, 0.03, spread * -0.1).rotateZ(spread * 0.4).rotateX(-0.1 + Math.abs(spread) * 0.05), ramp('#9a3f4c', '#ffb27f', 0, 0.46, 0.2));
        })),
        stars: sparkGeometry(3, 0.3, 0.05),
        plate: armored ? plateGeometry() : null
    };
}
// The guard plate: a domed shell with a gold rim and studs, sitting over the front of the creature.
function plateGeometry() {
    const radius = 0.45; const height = 0.52;
    const dome = revolve(height, u => radius * Math.pow(Math.max(0, 1 - u * u), 0.5) * (1 - 0.1 * u), 30, 10);
    mutate(dome, p => { const k = 1 + 0.035 * Math.cos(8 * Math.atan2(p.z, p.x)) * (1 - p.y / height); p.x *= k; p.z *= k; });
    const plate = ramp('#2c525e', '#78a09a', 0, height, 0.22, (c, x, y, z) => { const rib = 0.5 + 0.5 * Math.cos(8 * Math.atan2(z, x)); c.multiplyScalar(0.84 + 0.2 * rib); });
    const parts = [solid(dome, plate)];
    parts.push(solid(new THREE.TorusGeometry(radius * 1.02, 0.045, 6, 30).rotateX(Math.PI / 2).translate(0, 0.015, 0), flat('#f0c660', 0.15)));
    for (let i = 0; i < 12; i++) {
        const a = i / 12 * TAU; const y = 0.13; const r = radius * Math.sqrt(1 - (y / height) ** 2) * 1.0;
        parts.push(solid(new THREE.SphereGeometry(0.04, 6, 4).translate(Math.cos(a) * r, y, Math.sin(a) * r), flat('#ffd678', 0.05)));
    }
    parts.push(solid(new THREE.TorusGeometry(radius * 0.62, 0.02, 4, 24).rotateX(Math.PI / 2).translate(0, height * 0.6, 0), flat('#f0c660', 0.15)));
    return merge(parts);
}

/**
 * @param {string} kind
 * @returns {Foe3DHandle}
 */
function createWalker(kind) {
    const armored = kind === 'carapace';
    const rig = createRig(kind, `walker/${kind}`, () => walkerGeometry(kind)); const { g, pivot } = rig;
    const bodyMat = rig.body({ roughness: 0.56 }); const legMat = rig.body({ roughness: 0.7 }); const crestMat = rig.body({ roughness: 0.5 });
    const eyeMat = rig.basic();
    const rock = new THREE.Group(); rock.position.y = 0.22; pivot.add(rock);
    const shell = rig.mesh(g.body, bodyMat, rock); shell.position.y = -0.22;
    const eyesMesh = rig.mesh(g.eyes, eyeMat, rock, false); const eyeY = armored ? 0.46 : 0.56; eyesMesh.position.set(0, eyeY - 0.22, armored ? 0.37 : 0.42);
    const crest = rig.mesh(g.crest, crestMat, rock, false); crest.position.set(0, (armored ? 1.06 : 0.84) - 0.22, armored ? 0.05 : -0.02);
    const legs = [-1, 1].map(side => { const m = rig.mesh(g.leg, legMat, pivot); m.position.set(side * (armored ? 0.2 : 0.19), 0.2, 0.02); return m; });
    /** @type {THREE.MeshStandardMaterial | null} */ let plateMat = null; /** @type {THREE.Group | null} */ let plateGroup = null;
    if (armored) {
        // The crest rides on the plate so that it wobbles with it.
        plateMat = rig.body({ roughness: 0.42 });
        plateGroup = new THREE.Group(); plateGroup.position.set(0, 0.3, 0.03); rock.add(plateGroup);
        rig.mesh(/** @type {THREE.BufferGeometry} */ (g.plate), plateMat, plateGroup);
        plateGroup.add(crest); crest.position.set(0, 0.5, 0);
    }
    const stars = rig.fx(g.stars, rig.basic(), rock); stars.visible = false; stars.position.y = (armored ? 1.24 : 1.08) - 0.22;
    const s = Object.assign(rig.state, { walk: 0, phase: 0, dazed: 0 });
    /** @type {FoeUpdate} */
    const update = (foe, state, dt) => {
        if (rig.disposed) return;
        const f = begin(rig, foe, state, dt, 0.72, true);
        const alive = foe.alive !== false; const dazed = alive && foe.exposed > 0;
        s.dazed = damp(s.dazed, dazed ? 1 : 0, dazed ? 16 : 8, dt);
        s.walk = damp(s.walk, alive && !dazed && f.speed > 0.2 ? 1 : 0, 9, dt); if (f.calm || s.walk > 0.02) s.phase += dt * 7.4 * s.walk;
        const step = Math.sin(s.phase) * s.walk; const bounce = Math.abs(Math.sin(s.phase)) * s.walk;
        const t = rig.state.t + rig.state.offset; const pulse = f.calm ? Math.sin(t * 2.6) : 0;
        const pop = f.hurt * 0.1;
        rock.position.y = 0.22 + bounce * 0.05; rock.rotation.z = step * 0.07 + (dazed && f.calm ? Math.sin(t * 24) * 0.05 * s.dazed : 0);
        rock.scale.set(1 + 0.02 * pulse + pop - bounce * 0.025, 1 - 0.026 * pulse - pop * 0.5 + bounce * 0.03, 1 + 0.02 * pulse + pop);
        crest.rotation.z = (f.calm ? Math.sin(t * 3.1) * 0.06 : 0) - step * 0.12;
        for (let i = 0; i < 2; i++) { const side = i ? 1 : -1; const swing = Math.sin(s.phase + (i ? Math.PI : 0)) * s.walk; legs[i].rotation.x = swing * 0.22; legs[i].position.z = 0.02 + swing * 0.1; legs[i].position.y = 0.2 + Math.max(0, swing) * 0.07; legs[i].position.x = side * (armored ? 0.2 : 0.19); }
        // Dazed/defeated eyes droop; a blink squeezes them shut.
        const closed = alive ? Math.max(f.calm ? blinkAmount(rig.state.t, s.offset) : 0, s.dazed * 0.45) : 0.9;
        eyesMesh.scale.y = 1 - closed * 0.9;
        let r = 0; let gr = 0; let b = 0;
        if (f.hurt > 0) { r += TINT_HURT[0] * f.hurt * 0.75; gr += TINT_HURT[1] * f.hurt * 0.75; b += TINT_HURT[2] * f.hurt * 0.75; }
        applyTint(rig.lit, r, gr, b, 0, f.hurt);
        if (armored && plateGroup && plateMat) {
            // Guarded hits flash the plate white; a dazed Carapace loses its colour and wobbles its plate off-centre.
            const wobble = f.calm ? Math.sin(t * 30) : 0.4; const w = s.dazed;
            plateGroup.position.set(0.03 * wobble * w, 0.3 + 0.07 * w + Math.abs(wobble) * 0.02 * w, 0.03 + 0.05 * w);
            plateGroup.rotation.set(0.1 * wobble * w - 0.1 * w, 0, 0.16 * wobble * w - 0.04 * (1 - w));
            const gl = f.guard * 0.95; const dull = s.dazed;
            plateMat.emissive.setRGB(gl + dull * 0.18, gl + dull * 0.2, gl + dull * 0.3); plateMat.color.setScalar(1 - dull * 0.4).multiply(_c.setRGB(1, 1, 1.05));
            bodyMat.color.setScalar(1 - dull * 0.3); bodyMat.emissive.setRGB(r + dull * 0.1, gr + dull * 0.12, b + dull * 0.2);
            crestMat.color.copy(plateMat.color);
        } else applyTint(rig.lit, r, gr, b, s.dazed, f.hurt);
        stars.visible = s.dazed > 0.4; if (stars.visible) stars.rotation.y = rig.state.t * 4.5;
    };
    return handle(rig, update);
}

// ---- Tireur ---------------------------------------------------------------------------------------
function tireurGeometry() {
    const stemCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.07, 0.17, 0.02), new THREE.Vector3(0.05, 0.34, 0), new THREE.Vector3(0, 0.54, 0)]);
    const base = [
        solid(new THREE.TubeGeometry(stemCurve, 8, 0.07, 6, false), ramp('#2c5a47', '#4f8a5a', 0, 0.54, 0.3))
    ];
    for (const [angle, len, tilt] of [[-1.15, 0.4, 0.22], [1.1, 0.44, -0.18], [-0.45, 0.32, 0.5], [0.55, 0.34, 0.45]]) {
        base.push(solid(leaf(len, 0.09, 0.03, angle < 0 ? 0.15 : -0.15).rotateX(tilt).rotateZ(angle).translate(0, 0.06, 0), ramp('#2f6a4e', '#b9d87c', 0, len, 0.3)));
    }
    // Bulb origin is the stem top (0, 0.5, 0): everything below is relative to it.
    const bulbR = 0.31; const by = 0.3; const bz = -0.12;
    const bulb = [
        solid(ellipsoid(bulbR, bulbR * 1.04, bulbR, { seg: 20, rings: 12, bumpy: 0.02 }).translate(0, by, bz), ramp('#6a2d44', '#f4a98d', by - bulbR, by + bulbR, 0.42, (c, x, y, z, nx, ny, nz) => { c.lerp(_c.set('#d8605a'), 0.35 * (1 - Math.abs(ny))); }))
    ];
    for (let i = 0; i < 9; i++) {
        const a = i * 2.4; const y = 0.55 - i * 0.14; const dir = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y) - 0.15).normalize();
        if (dir.z > 0.3) continue;
        bulb.push(solid(aim(spike(0.03, 0.1, 5), dir, new THREE.Vector3(dir.x * bulbR * 0.97, by + dir.y * bulbR * 0.97, bz + dir.z * bulbR * 0.97)), ramp('#a8554c', '#f6d49a', 0, 0.1, 0.1)));
    }
    for (const [dx, dy] of [[-0.2, 0.3], [0.18, 0.28], [-0.05, 0.42], [0.22, 0.06], [-0.24, 0.04]]) {
        const z = bz + bulbR * Math.sqrt(Math.max(0.05, 1 - (dx / bulbR) ** 2 - (dy / bulbR) ** 2));
        bulb.push(solid(ellipsoid(0.04, 0.04, 0.015, { seg: 6, rings: 4 }).translate(dx, by + dy, z - 0.002), flat('#f3c88e', 0.1)));
    }
    // Trumpet nozzle along +Z, flaring toward its mouth.
    const mouthZ = 0.37; const ny = 0.4; const nozzleLen = mouthZ - 0.02;
    const horn = revolve(nozzleLen, u => 0.085 + 0.085 * Math.pow(u, 2.1), 16, 6);
    const hornPaint = ramp('#6d2538', '#c4566a', 0, nozzleLen, 0.3);
    const nozzle = [
        solid(horn.rotateX(Math.PI / 2).translate(0, ny, 0.02), (x, y, z, nx2, ny2, nz2, c) => { hornPaint(x, z, 0, nx2, ny2, nz2, c); }),
        solid(new THREE.TorusGeometry(0.17, 0.028, 6, 18).translate(0, ny, mouthZ), flat('#f2c68a', 0.1)),
        solid(new THREE.CircleGeometry(0.16, 14).translate(0, ny, mouthZ - 0.06), flat('#1d1019', 0))
    ];
    return {
        base: merge(base), bulb: merge(bulb), nozzle: merge(nozzle),
        eyes: eyePair({ x: 0.125, y: 0, z: 0, r: 0.078, pupilScale: 1.1, tilt: 0.12 }),
        glow: glowDisc(0.34, '#ffb347', 1.6), halo: glowDisc(0.62, '#ff9a3c', 2.2),
        mouth: new THREE.Vector3(0, 0.5 + ny, mouthZ + 0.02)
    };
}

/** @returns {Foe3DHandle} */
function createTireur() {
    const rig = createRig('tireur', 'tireur', tireurGeometry); const { g, pivot } = rig;
    const baseMat = rig.body({ roughness: 0.7 }); const bulbMat = rig.body({ roughness: 0.42 }); const nozzleMat = rig.body({ roughness: 0.45 });
    rig.mesh(g.base, baseMat, pivot);
    const head = new THREE.Group(); head.position.y = 0.5; pivot.add(head);
    rig.mesh(g.bulb, bulbMat, head); rig.mesh(g.nozzle, nozzleMat, head);
    const eyesMesh = rig.mesh(g.eyes, rig.basic(), head, false); eyesMesh.position.set(0, 0.2, 0.082);
    const flare = rig.fx(g.glow, rig.glow(), rig.root); const halo = rig.fx(g.halo, rig.glow(), rig.root);
    flare.visible = halo.visible = false; flare.renderOrder = halo.renderOrder = 4;
    const s = Object.assign(rig.state, { prev: 0, total: 0.6, recoil: 0 });
    const baseOnly = [baseMat];
    /** @type {FoeUpdate} */
    const update = (foe, state, dt) => {
        if (rig.disposed) return;
        const f = begin(rig, foe, state, dt, 0.95, false);
        const t = rig.state.t + rig.state.offset; const alive = foe.alive !== false;
        const tele = alive && foe.telegraph > 0 ? foe.telegraph : 0;
        if (tele > s.total) s.total = tele;
        if (s.prev > 0 && tele <= 0 && alive) s.recoil = 0.32;
        s.prev = tele; s.recoil = Math.max(0, s.recoil - dt);
        const wind = tele > 0 ? windUp(tele, s.total) : 0; const recoil = s.recoil / 0.32;
        const calm = f.calm; const throb = calm ? Math.sin(t * 46) : 0;
        const inflate = 1 + 0.34 * smooth(0, 0.7, wind) + (calm ? 0.05 * throb * wind : 0) + (calm ? 0.03 * Math.sin(t * 2.6) * (1 - wind) : 0) + f.hurt * 0.08;
        const kick = recoil * recoil;
        head.scale.set(inflate * (1 + 0.1 * kick), inflate * (1 - 0.12 * kick), inflate * (1 - 0.1 * kick));
        head.rotation.z = (calm ? Math.sin(t * 1.7) * 0.05 * (1 - wind) : 0) + wind * 0.2 + kick * 0.3;
        head.rotation.x = -kick * 0.12;
        head.position.set((calm ? Math.sin(t * 60) * 0.012 * wind : 0), 0.5 - kick * 0.05, -0.2 * kick - wind * 0.05);
        const closed = alive ? (calm ? blinkAmount(rig.state.t, s.offset) : 0) : 0.9;
        eyesMesh.scale.set(1 + 0.22 * wind, (1 + 0.22 * wind) * (1 - closed * 0.9), 1);
        // The wind-up is the only thing that glows amber: bulb and trumpet heat up before the shot.
        const heat = smooth(0, 0.9, wind) * (calm ? 0.78 + 0.22 * throb : 1) + kick * 0.9;
        const hr = f.hurt * 0.75;
        applyTint(baseOnly, TINT_HURT[0] * hr, TINT_HURT[1] * hr, TINT_HURT[2] * hr, 0);
        bulbMat.color.setRGB(1 - 0.15 * heat, 1 - 0.45 * heat, 1 - 0.7 * heat); nozzleMat.color.copy(bulbMat.color);
        bulbMat.emissive.setRGB(heat * 0.7 + TINT_HURT[0] * hr, heat * 0.24 + TINT_HURT[1] * hr, heat * 0.02 + TINT_HURT[2] * hr);
        nozzleMat.emissive.setRGB(heat * 0.6 + TINT_HURT[0] * hr, heat * 0.2 + TINT_HURT[1] * hr, heat * 0.02 + TINT_HURT[2] * hr);
        // The muzzle glow sits at the trumpet mouth and ignores the body yaw (it is a camera-facing disc).
        const shown = wind > 0.02 || kick > 0.05; flare.visible = halo.visible = shown;
        if (shown) {
            const sin = Math.sin(s.yaw); const cos = Math.cos(s.yaw); const m = g.mouth;
            const mx = m.z * sin; const mz = m.z * cos; const strength = Math.max(smooth(0, 1, wind), kick);
            flare.position.set(mx, m.y, mz + 0.05); halo.position.set(mx * 0.4, m.y - 0.12, mz * 0.4 - 0.05);
            const size = 0.55 + strength * 0.7 + kick * 0.4; flare.scale.setScalar(size); halo.scale.setScalar(0.6 + strength * 0.8);
            flare.material.opacity = Math.min(1, strength * 1.1); halo.material.opacity = strength * 0.65;
        }
        rig.root.userData.wind = wind;
    };
    return handle(rig, update);
}

// ---- Luciole --------------------------------------------------------------------------------------
function lucioleGeometry() {
    const orbY = 0.42; const orbR = 0.27;
    const parts = [solid(ellipsoid(orbR, orbR * 1.04, orbR, { seg: 20, rings: 12 }).translate(0, orbY, 0), ramp('#6e2f34', '#e8a04c', orbY - orbR, orbY + orbR, 0.3, (c, x, y, z, nx, ny, nz) => { c.lerp(_c.set('#d9782f'), 0.35 * (1 - Math.abs(ny))); }))];
    const count = 26;
    for (let i = 0; i < count; i++) {
        const y = 1 - 2 * (i + 0.5) / count; const r = Math.sqrt(1 - y * y); const a = i * 2.39996;
        const dir = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        if (dir.z > 0.55) continue;
        parts.push(solid(aim(spike(0.036, 0.115, 5), dir, new THREE.Vector3(dir.x * orbR * 0.94, orbY + dir.y * orbR * 0.94, dir.z * orbR * 0.94)), ramp('#5a2440', '#f0b768', 0, 0.115, 0.1)));
    }
    const eye = merge([
        solid(ellipsoid(0.155, 0.165, 0.11, { seg: 14, rings: 9 }), flat('#fff6d2', 0)),
        solid(ellipsoid(0.11, 0.12, 0.06, { seg: 10, rings: 7 }).translate(0, -0.005, 0.07), flat('#e8913f', 0)),
        solid(ellipsoid(0.066, 0.085, 0.04, { seg: 8, rings: 6 }).translate(0, -0.01, 0.115), flat('#2c2833', 0)),
        solid(ellipsoid(0.026, 0.03, 0.02, { seg: 6, rings: 4 }).translate(0.04, 0.05, 0.14), flat('#ffffff', 0))
    ]);
    /** @type {(len: number, width: number, tilt: number, dx: number, dy: number) => THREE.BufferGeometry} */
    const wing = (len, width, tilt, dx, dy) => solid(leaf(len, width, 0.012, 0.06, 8, 7).rotateZ(tilt).rotateX(-0.12).translate(dx, dy, 0), (x, y, z, nx, ny, nz, c) => { c.set('#e6fff4').lerp(_c.set('#7fd8d0'), clamp01(Math.hypot(x, y) / 0.34)); return 0.85 - 0.3 * clamp01(Math.hypot(x, y) / 0.34); }, true);
    /** @param {number} side */
    const wings = side => merge([wing(0.34, 0.22, side * -0.2, 0, 0), wing(0.26, 0.17, side * -1.1, 0, -0.02)]);
    return { body: merge(parts), eye, wingL: wings(-1), wingR: wings(1), halo: glowDisc(0.52, '#ffc65c', 2.3) };
}

/** @returns {Foe3DHandle} */
function createLuciole() {
    const rig = createRig('luciole', 'luciole', lucioleGeometry); const { g, pivot } = rig;
    const bodyMat = rig.body({ roughness: 0.5 }); bodyMat.emissive.setRGB(0.2, 0.09, 0.02);
    const wingMat = rig.own(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.3, emissive: new THREE.Color('#5a9a90'), emissiveIntensity: 0.35 }));
    const haloMat = rig.glow(); haloMat.opacity = 0.5;
    const hover = new THREE.Group(); pivot.add(hover);
    rig.mesh(g.body, bodyMat, hover);
    const eyeMesh = rig.mesh(g.eye, rig.basic(), hover, false); eyeMesh.position.set(0, 0.44, 0.2);
    const wingL = new THREE.Group(); wingL.position.set(-0.08, 0.62, -0.06); const wingR = new THREE.Group(); wingR.position.set(0.08, 0.62, -0.06); hover.add(wingL, wingR);
    rig.mesh(g.wingL, wingMat, wingL, false); rig.mesh(g.wingR, wingMat, wingR, false);
    const halo = rig.fx(g.halo, haloMat, rig.root); halo.position.set(0, 0.43, -0.25); halo.renderOrder = 3;
    wingL.children[0].renderOrder = wingR.children[0].renderOrder = 5;
    const s = Object.assign(rig.state, { flap: 0 });
    /** @type {FoeUpdate} */
    const update = (foe, state, dt) => {
        if (rig.disposed) return;
        const f = begin(rig, foe, state, dt, 0.8, false);
        const t = rig.state.t + rig.state.offset; const alive = foe.alive !== false; const calm = f.calm;
        s.flap += dt * (alive ? 46 : 0);
        const beat = calm && alive ? Math.sin(s.flap) : 0.2;
        wingL.rotation.z = 0.5 + beat * 0.42; wingR.rotation.z = -0.5 - beat * 0.42;
        hover.position.y = calm ? Math.sin(t * 3.2) * 0.035 : 0;
        hover.rotation.z = calm ? Math.sin(t * 1.9) * 0.06 : 0;
        const squash = 1 + f.hurt * 0.1; hover.scale.set(squash, 1 - f.hurt * 0.06, squash);
        const closed = alive ? (calm ? blinkAmount(rig.state.t, s.offset) : 0) : 0.9;
        eyeMesh.scale.y = 1 - closed * 0.88;
        const glowPulse = calm ? 0.2 + 0.07 * Math.sin(t * 4.4) : 0.2; const hr = f.hurt * 0.8;
        bodyMat.emissive.setRGB(glowPulse + TINT_HURT[0] * hr, glowPulse * 0.45 + TINT_HURT[1] * hr, glowPulse * 0.1 + TINT_HURT[2] * hr);
        haloMat.opacity = 0.42 + (calm ? 0.12 * Math.sin(t * 4.4) : 0) + hr * 0.3;
    };
    return handle(rig, update);
}

// ---- Gardien-racine -------------------------------------------------------------------------------
const MOSS_DARK = new THREE.Color('#3f6f38'); const MOSS_LIGHT = new THREE.Color('#79a64a'); const MOSS_TMP = new THREE.Color();
/** @type {(low: THREE.ColorRepresentation, high: THREE.ColorRepresentation, mossAmount?: number) => Painter} */
const barkPaint = (low, high, mossAmount = 1) => {
    const lo = new THREE.Color(low); const hi = new THREE.Color(high);
    return (x, y, z, nx, ny, nz, c) => {
        const groove = 0.5 + 0.5 * Math.cos(9 * Math.atan2(z * 1.3, x) + 2.2 * Math.sin(y * 1.7));
        c.copy(lo).lerp(hi, clamp01(0.1 + groove * 0.7 + (y - 1) * 0.05)).multiplyScalar(1 - 0.3 * (0.5 - 0.5 * ny));
        if (mossAmount <= 0) return;
        const patch = Math.sin(x * 3.7 + y * 2.1) * Math.sin(z * 4.3 - y * 3.1) + 0.5 * Math.sin(x * 9 + z * 7);
        const growth = smooth(0.6, 0.92, ny * 0.65 + patch * 0.45) * mossAmount;
        if (growth > 0) c.lerp(MOSS_TMP.copy(MOSS_DARK).lerp(MOSS_LIGHT, clamp01(ny)), growth * 0.92);
    };
};
function gardienGeometry() {
    const wood = barkPaint('#221810', '#6b4a2e');
    const woodDark = barkPaint('#221810', '#5c4129', 0.3);
    const torso = revolve(1.35, u => (0.5 + 0.34 * Math.sin(Math.min(1, u * 1.9) * Math.PI * 0.5) - 0.0) * (u > 0.62 ? 1 - 0.55 * smooth(0.62, 1, u) : 1) * (u > 0.94 ? Math.sqrt(Math.max(0, (1 - u) / 0.06)) : 1) + (u < 0.06 ? -0.2 * (0.06 - u) / 0.06 : 0), 24, 12);
    mutate(torso, p => { const k = 1 + 0.055 * Math.cos(9 * Math.atan2(p.z, p.x) + 2.2 * Math.sin(p.y * 1.7)); p.x *= k; p.z *= k * 0.78; p.y += 0.85; });
    const body = [solid(torso, wood)];
    // Root belt, chest knot and mossy shoulder pads break up the barrel.
    body.push(solid(new THREE.TorusGeometry(0.66, 0.085, 6, 22).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, 1.12, 0), barkPaint('#1c140e', '#523823', 0)));
    body.push(solid(ellipsoid(0.2, 0.16, 0.11, { seg: 10, rings: 6 }).translate(0.2, 1.62, 0.52), woodDark));
    body.push(solid(ellipsoid(0.15, 0.14, 0.1, { seg: 10, rings: 6 }).translate(-0.28, 1.35, 0.5), woodDark));
    for (const side of [-1, 1]) body.push(solid(ellipsoid(0.36, 0.13, 0.3, { seg: 12, rings: 6, bumpy: 0.1 }).translate(side * 0.62, 2.04, 0.02), flat('#4d7d3a', 0.3)));
    body.push(solid(ellipsoid(0.3, 0.12, 0.18, { seg: 10, rings: 6, bumpy: 0.1 }).translate(-0.18, 1.0, 0.44), flat('#4d7d3a', 0.3)));
    // Head (own mesh so it can nod): origin at the head centre.
    const head = [solid(ellipsoid(0.47, 0.42, 0.43, { seg: 16, rings: 10, bumpy: 0.03 }), barkPaint('#2a1f15', '#6a4c31', 0.3)), solid(ellipsoid(0.34, 0.26, 0.12, { seg: 12, rings: 7 }).translate(0, -0.04, 0.34), flat('#1c140d', 0.2))];
    for (const side of [-1, 1]) head.push(solid(new THREE.CapsuleGeometry(0.06, 0.26, 2, 6).rotateZ(Math.PI / 2 + side * 0.28).translate(side * 0.2, 0.13, 0.4), barkPaint('#201710', '#6b4c30', 0)));
    head.push(solid(aim(spike(0.07, 0.17, 6), new THREE.Vector3(0, -0.25, 1), new THREE.Vector3(0, -0.08, 0.42)), flat('#4a3722', 0.2)));
    head.push(solid(ellipsoid(0.3, 0.025, 0.012, { seg: 10, rings: 4 }).translate(0, -0.22, 0.43), flat('#0e0905', 0)));
    head.push(solid(ellipsoid(0.22, 0.09, 0.2, { seg: 10, rings: 6, bumpy: 0.1 }).translate(-0.12, 0.38, 0.0), flat('#4d7d3a', 0.3)));
    /** @type {THREE.BufferGeometry[]} */
    const crown = []; const angles = [-1.0, -0.6, -0.2, 0.2, 0.6, 1.0]; const lens = [0.34, 0.44, 0.5, 0.5, 0.44, 0.34];
    angles.forEach((a, i) => crown.push(solid(leaf(lens[i], 0.1, 0.035, a * -0.14, 7, 6).rotateZ(a).rotateX(i % 2 ? 0.14 : -0.1), ramp('#255c36', '#86c156', 0, lens[i], 0.25))));
    const limbPaint = barkPaint('#241a12', '#6b4a2e', 0.5);
    const upper = merge([solid(limb(0.62, 0.2, 0.26, 12, 6).translate(0, -0.62, 0), limbPaint), solid(new THREE.SphereGeometry(0.28, 10, 7).translate(0, 0, 0), limbPaint)]);
    const fore = merge([solid(limb(0.62, 0.3, 0.22, 12, 6).translate(0, -0.62, 0), limbPaint), solid(new THREE.SphereGeometry(0.23, 10, 6).translate(0, 0, 0), limbPaint)]);
    const fistParts = [solid(ellipsoid(0.31, 0.28, 0.3, { seg: 12, rings: 8, bumpy: 0.05 }).translate(0, -0.78, 0.02), barkPaint('#2a1e14', '#7a5835', 0.1))];
    for (let i = -1; i <= 1; i++) fistParts.push(solid(aim(spike(0.075, 0.26, 6), new THREE.Vector3(i * 0.25, -1, 0.5), new THREE.Vector3(i * 0.18, -0.95, 0.17)), flat('#53402a', 0.2)));
    const leg = merge([
        solid(limb(0.95, 0.27, 0.34, 12, 6).translate(0, -0.95, 0), barkPaint('#1e150e', '#5c4129', 0.1)),
        solid(ellipsoid(0.42, 0.17, 0.5, { seg: 12, rings: 7 }).translate(0, -0.88, 0.1), flat('#251a11', 0.4)),
        ...[-1, 0, 1].map(i => solid(aim(spike(0.075, 0.24, 6), new THREE.Vector3(i * 0.3, 0, 1), new THREE.Vector3(i * 0.2, -0.93, 0.5)), flat('#3a2a1a', 0.3)))
    ]);
    return {
        torso: merge(body), head: merge(head), crown: merge(crown), upper, fore, fist: merge(fistParts), leg,
        eyes: merge([0, 0].map((_, i) => { const side = i ? 1 : -1; return merge([solid(ellipsoid(0.135, 0.1, 0.05, { seg: 10, rings: 6 }).rotateZ(side * -0.22).translate(side * 0.2, 0, 0), flat('#ffc965', 0)), solid(ellipsoid(0.026, 0.065, 0.02, { seg: 6, rings: 4 }).translate(side * 0.2, 0, 0.04), flat('#2a1f14', 0))]); })),
        closed: merge([-1, 1].map(side => solid(new THREE.TorusGeometry(0.12, 0.022, 4, 8, Math.PI).rotateZ(Math.PI).translate(side * 0.2, -0.01, 0), flat('#d6b970', 0)))),
        stars: sparkGeometry(4, 0.62, 0.11),
        halo: glowDisc(1.7, '#ffa23c', 2.0, 20),
        ring: ringGeometry()
    };
}
function ringGeometry() {
    const geo = new THREE.RingGeometry(0.65, 1, 24, 2, 0, Math.PI); const color = new THREE.Color('#ffc060');
    return solid(geo, (x, y, z, nx, ny, nz, c) => { c.copy(color); const r = Math.hypot(x, y); return Math.sin(clamp01((r - 0.65) / 0.35) * Math.PI) * 0.9; }, true);
}

/** @type {readonly PoseKey[]} */
const POSE_KEYS = Object.freeze(['armUp', 'armDown', 'lean', 'drop', 'stretch', 'closed', 'limp']);
/** @returns {Foe3DHandle} */
function createGardien() {
    const rig = createRig('gardien', 'gardien', gardienGeometry); const { g, pivot } = rig;
    const barkMat = rig.body({ roughness: 0.88 }); const limbMat = rig.body({ roughness: 0.88 });
    const eyeMat = rig.basic({ toneMapped: false }); const closedMat = rig.basic(); const starMat = rig.basic();
    const haloMat = rig.glow(); const ringMat = rig.glow({ side: THREE.DoubleSide });
    const sway = new THREE.Group(); pivot.add(sway);
    rig.mesh(g.torso, barkMat, sway);
    const head = new THREE.Group(); head.position.set(0, 2.36, 0.08); sway.add(head);
    rig.mesh(g.head, barkMat, head);
    const crown = rig.mesh(g.crown, limbMat, head, false); crown.position.set(0, 0.34, -0.06);
    const eyes = rig.mesh(g.eyes, eyeMat, head, false); eyes.position.set(0, 0.07, 0.43); const closed = rig.mesh(g.closed, closedMat, head, false); closed.position.set(0, 0.06, 0.43); closed.visible = false;
    const stars = rig.fx(g.stars, starMat, rig.root); stars.visible = false;
    const arms = [-1, 1].map(side => {
        const shoulder = new THREE.Group(); shoulder.position.set(side * 0.74, 1.95, 0.02); sway.add(shoulder);
        rig.mesh(g.upper, limbMat, shoulder);
        const elbow = new THREE.Group(); elbow.position.y = -0.62; shoulder.add(elbow);
        rig.mesh(g.fore, limbMat, elbow); rig.mesh(g.fist, limbMat, elbow);
        return { shoulder, elbow, side };
    });
    const legs = [-1, 1].map(side => { const hip = new THREE.Group(); hip.position.set(side * 0.5, 1.05, 0); pivot.add(hip); rig.mesh(g.leg, limbMat, hip); return { hip, side }; });
    const halo = rig.fx(g.halo, haloMat, rig.root); halo.position.set(0, 2.0, -0.4); halo.visible = false; halo.renderOrder = 2;
    const ring = [-1, 1].map(side => { const m = rig.fx(g.ring, ringMat, rig.root); m.position.set(side * 0.9, 0.08, 0.7); m.visible = false; m.renderOrder = 6; return m; });
    const s = Object.assign(rig.state, { armUp: 0, armDown: 0, lean: 0, drop: 0, stretch: 1, eyeGlow: 0.3, glowAmt: 0, closed: 0, limp: 0, step: 0, walk: 0, phase: '', impact: 0 });
    /** @type {FoeUpdate} */
    const update = (foe, state, dt) => {
        if (rig.disposed) return;
        const f = begin(rig, foe, state, dt, 0.3, false);
        const alive = foe.alive !== false; const phase = alive ? (foe.phase ?? 'idle') : 'stun';
        const enraged = alive && foe.hp > 0 && foe.hp <= 2; const calm = f.calm;
        if (phase !== s.phase) { if (phase === 'slam') s.impact = 0.32; s.phase = phase; }
        s.impact = Math.max(0, s.impact - dt);
        const target = gardienPose(phase, enraged); const fast = phase === 'slam' ? 34 : phase === 'telegraph' ? 13 : 9;
        for (const key of POSE_KEYS) s[key] = damp(s[key], target[key], key === 'armDown' ? 42 : fast, dt);
        s.eyeGlow = damp(s.eyeGlow, target.eyes, 14, dt); s.glowAmt = damp(s.glowAmt, target.glow, 12, dt);
        const t = rig.state.t + rig.state.offset;
        const walking = phase === 'walk' && alive; s.walk = damp(s.walk, walking ? 1 : 0, 8, dt);
        if (calm || s.walk > 0.02) s.step += dt * (enraged ? 6.6 : 5) * s.walk;
        const dir = f.facing; const stepSin = Math.sin(s.step) * s.walk; const bob = Math.abs(Math.cos(s.step)) * s.walk;
        const breath = calm ? Math.sin(t * 1.9) : 0; const tremble = calm && phase === 'telegraph' ? Math.sin(t * 58) * 0.018 : 0;
        // Body: bob and lean, slump when stunned, rear back when winding up.
        sway.position.set(tremble + (calm ? Math.sin(s.step) * 0.04 * dir * s.walk : 0), s.drop - bob * 0.09 + breath * 0.012, 0);
        sway.rotation.set(s.lean + (calm ? breath * 0.012 : 0), 0, calm ? -stepSin * 0.045 * dir + s.limp * 0.1 * dir : s.limp * 0.1 * dir);
        sway.scale.set(1, s.stretch * (1 + (calm ? breath * 0.01 : 0)), 1);
        // Head droops and tilts when stunned; crown flutters.
        head.rotation.set(s.limp * 0.34 + (phase === 'idle' ? 0.14 : 0), 0, s.limp * 0.3 * dir + (calm ? stepSin * 0.03 : 0));
        head.position.y = 2.36 - s.limp * 0.07;
        crown.rotation.z = calm ? Math.sin(t * (enraged ? 4.2 : 2.3)) * 0.05 + stepSin * 0.05 : 0;
        // Arms: up for the wind-up, smashed forward-down for the slam, limp when stunned, swinging when walking.
        for (const arm of arms) {
            const side = arm.side; const swing = calm ? -stepSin * 0.34 * side : 0; const sag = calm ? Math.sin(t * 1.7 + side) * 0.03 : 0;
            arm.shoulder.rotation.z = side * (0.07 + s.armUp * 2.75 + s.armDown * 0.2 + s.limp * 0.12);
            arm.shoulder.rotation.x = -s.armDown * 0.78 - s.armUp * 0.1 + swing * (1 - s.armUp) + sag * s.limp;
            arm.elbow.rotation.z = side * (s.armUp * 0.85 + s.armDown * 0.06 + 0.12 * (1 - s.armUp));
            arm.elbow.rotation.x = -(0.16 - s.armDown * 0.08 + s.armUp * 0.1 + s.limp * 0.14);
        }
        for (let i = 0; i < 2; i++) {
            const leg = legs[i]; const side = leg.side; const phaseOffset = i ? Math.PI : 0;
            const swingLeg = Math.sin(s.step + phaseOffset) * s.walk; const lift = Math.max(0, swingLeg);
            leg.hip.rotation.z = dir * -Math.cos(s.step + phaseOffset) * 0.26 * s.walk + side * s.limp * 0.18;
            leg.hip.position.set(side * (0.5 + s.limp * 0.06) + dir * Math.sin(s.step + phaseOffset) * 0.06 * s.walk, 1.05 + lift * 0.2 + s.drop * 0.2 - s.limp * 0.04, 0);
            leg.hip.rotation.x = s.armDown * 0.1;
        }
        // Eyes: dim when dormant, blaze during the wind-up, closed when stunned; stars circle the head.
        const blaze = phase === 'telegraph' ? (calm ? 0.88 + 0.12 * Math.sin(t * 32) : 1) : 1;
        const hot = enraged ? 1 : 0; const eg = s.eyeGlow * blaze;
        eyeMat.color.setRGB(Math.min(2.2, 0.9 + eg * 0.55), Math.min(1.6, 0.3 + eg * 0.45 - hot * 0.2), 0.05 + Math.max(0, eg - 1) * 0.5);
        const open = 1 - s.closed; eyes.visible = open > 0.45; eyes.scale.set(1 + (eg - 1) * 0.28, Math.max(0.1, open) * (1 + (eg - 1) * 0.35), 1); closed.visible = !eyes.visible;
        closedMat.color.setRGB(0.9, 0.78, 0.4);
        const hurt = f.hurt; const tele = s.glowAmt;
        const warm = tele * (calm ? 0.8 + 0.2 * Math.sin(t * 30) : 1) * 0.05 + f.guard * 0.9;
        applyTint(rig.lit, warm * 1.0 + TINT_HURT[0] * hurt * 0.6, warm * 0.52 + TINT_HURT[1] * hurt * 0.6, warm * 0.12 + TINT_HURT[2] * hurt * 0.6, 0);
        if (hurt > 0 && calm) sway.position.x += Math.sin(t * 90) * 0.03 * hurt;
        // Wind-up halo behind the golem and a ground flash when the fists land.
        halo.visible = tele > 0.06; if (halo.visible) { haloMat.opacity = tele * (calm ? 0.8 + 0.15 * Math.sin(t * 24) : 0.85); halo.scale.setScalar(1 + (calm ? 0.05 * Math.sin(t * 20) : 0) + tele * 0.12); }
        const impact = s.impact / 0.32;
        for (const m of ring) { m.visible = impact > 0.01; if (m.visible) { const grow = 1 - impact; m.scale.set(0.5 + grow * 2.1, 0.3 + grow * 0.9, 1); ringMat.opacity = impact; } }
        const dazed = s.limp > 0.5 && alive; stars.visible = dazed; if (dazed) { stars.position.set(0, 2.95 + s.drop - s.limp * 0.12, 0.1); stars.rotation.y = rig.state.t * 3.4; }
    };
    return handle(rig, update);
}

// ---- Foe factory --------------------------------------------------------------------------------
/** @type {Record<string, () => Foe3DHandle>} */
const BUILDERS = { ronceur: () => createWalker('ronceur'), carapace: () => createWalker('carapace'), tireur: createTireur, luciole: createLuciole, gardien: createGardien };

/** @param {string} kind */
export function createFoe3D(kind) {
    const build = BUILDERS[kind] ?? BUILDERS.ronceur;
    return build();
}
// Triangles drawn by one instance of a foe or shot (for budgets and tests).
/** @param {THREE.Object3D} object3d */
export function countTriangles(object3d) { let count = 0; object3d.traverse(child => { const mesh = /** @type {THREE.Mesh} */ (child); if (mesh.isMesh) count += triangles(mesh.geometry); }); return count; }

// ---- Shots --------------------------------------------------------------------------------------
// Shots share their geometry AND their materials (nothing is tinted per shot), all ref-counted.
/** @type {(opacity: number) => THREE.MeshBasicMaterial} */
const glowMaterial = opacity => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity });
function seedGeometry() {
    const coreR = 0.115; const parts = [solid(ellipsoid(coreR, coreR, coreR, { seg: 14, rings: 9 }), ramp('#7a1f3c', '#e45a52', -coreR, coreR, 0.25))];
    /** @type {[number, number, number][]} */
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0.3], [0.7, -0.7, 0.3], [-0.7, -0.7, 0], [0.5, 0.2, 0.8], [-0.5, -0.2, -0.8]];
    for (const d of dirs) { const dir = new THREE.Vector3(...d).normalize(); parts.push(solid(aim(spike(0.036, 0.1, 5), dir, dir.clone().multiplyScalar(coreR * 0.88)), ramp('#5a1c38', '#ffd88e', 0, 0.1, 0.05))); }
    parts.push(solid(ellipsoid(0.04, 0.04, 0.03, { seg: 8, rings: 6 }).translate(-0.04, 0.05, 0.1), flat('#ffe8b0', 0)));
    const tail = new THREE.PlaneGeometry(1, 1, 8, 2);
    mutate(tail, p => { const u = p.x + 0.5; p.x = -0.1 - u * 0.85; p.y *= 0.3 * (1 - u * 0.9); });
    return {
        body: merge(parts),
        halo: glowDisc(0.34, '#ff8a3c', 1.7, 20),
        tail: solid(tail, (x, y, z, nx, ny, nz, c) => { c.set('#ff9a46'); const u = clamp01((-x - 0.1) / 0.85); return smooth(0, 0.14, u) * Math.pow(1 - u, 1.4) * 0.95; }, true),
        coreMat: litMaterial({ roughness: 0.4, emissive: new THREE.Color('#d0402a'), emissiveIntensity: 0.55 }),
        glowMat: glowMaterial(0.9)
    };
}
// A crescent profile, x in [-0.5, 0.5], y in [-0.35, 0.35]: low and long behind, a tall curled prow in front.
/**
 * @param {number} [scale]
 * @param {number} [ox]
 */
function crescent(scale = 1, ox = 0) {
    const shape = new THREE.Shape(); const k = scale;
    /** @param {number} v */
    const x = v => ox + v * k;
    /** @param {number} v */
    const y = v => -0.35 + (v + 0.35) * k;
    shape.moveTo(x(-0.5), y(-0.35)); shape.lineTo(x(0.5), y(-0.35));
    shape.quadraticCurveTo(x(0.56), y(0.0), x(0.36), y(0.36));
    shape.quadraticCurveTo(x(0.2), y(0.1), x(-0.06), y(0.0));
    shape.quadraticCurveTo(x(-0.3), y(-0.1), x(-0.5), y(-0.3));
    shape.closePath(); return shape;
}
function waveGeometry() {
    const bevel = { bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.035, bevelSegments: 2, curveSegments: 14 };
    const outer = new THREE.ExtrudeGeometry(crescent(1), { depth: 0.4, ...bevel }).translate(0, 0, -0.2);
    const inner = new THREE.ExtrudeGeometry(crescent(0.66, 0.1), { depth: 0.5, ...bevel }).translate(0, 0, -0.25);
    const outline = clean(outer.clone());
    const shell = solid(outer, ramp('#9a3a24', '#f08a3a', -0.35, 0.36, 0.25, (c, x, y, z, nx, ny, nz) => { c.lerp(MOSS_TMP.set('#ffb25a'), 0.55 * smooth(0.0, 0.5, x)); if (nz > 0.5) c.multiplyScalar(1.12); }));
    const core = solid(inner, ramp('#ffb455', '#fff3cf', -0.35, 0.3, 0.1));
    /** @type {THREE.BufferGeometry[]} */
    const teeth = [];
    // Root-like spikes along the back of the crest (a point on the curve from the prow tip toward the tail).
    for (let i = 0; i < 5; i++) {
        const t = 0.1 + i * 0.19; const a = (1 - t) ** 2; const b = 2 * (1 - t) * t; const c = t * t;
        const x = a * 0.36 + b * 0.2 + c * -0.06; const y = a * 0.36 + b * 0.1;
        teeth.push(solid(aim(spike(0.05, 0.17, 5), new THREE.Vector3(0.25, 1, 0), new THREE.Vector3(x, y - 0.02, ((i % 3) - 1) * 0.07)), ramp('#ffc866', '#fff7dc', 0, 0.17, 0.05)));
    }
    const tail = new THREE.PlaneGeometry(1, 1, 8, 2);
    mutate(tail, p => { const u = p.x + 0.5; p.x = -0.45 - u * 0.9; p.y = -0.35 + (p.y + 0.5) * 0.5 * (1 - u * 0.75); });
    return {
        body: merge([shell, core, ...teeth]), outline,
        halo: glowDisc(0.7, '#ff9a3c', 1.8, 24),
        tail: solid(tail, (x, y, z, nx, ny, nz, c) => { c.set('#ffb85a'); const u = clamp01((-x - 0.45) / 0.9); return smooth(0, 0.12, u) * Math.pow(1 - u, 1.4) * 0.85; }, true),
        bodyMat: litMaterial({ roughness: 0.5, emissive: new THREE.Color('#e0702a'), emissiveIntensity: 0.4 }),
        outlineMat: new THREE.MeshBasicMaterial({ color: '#4a1d12', side: THREE.BackSide }),
        glowMat: glowMaterial(0.9)
    };
}

/**
 * @param {string} kind
 * @returns {Shot3DHandle}
 */
export function createShot3D(kind) {
    const wave = kind === 'wave';
    const key = wave ? 'shot/wave' : 'shot/seed'; /** @type {CacheEntry} */
    const entry = wave ? acquire(key, waveGeometry) : acquire(key, seedGeometry);
    const root = new THREE.Group(); root.name = `shot3d-${wave ? 'wave' : 'seed'}`;
    const spin = new THREE.Group(); root.add(spin);
/**
     * @param {THREE.BufferGeometry} geo
     * @param {THREE.Material} mat
     * @param {THREE.Object3D} parent
     * @param {boolean} [cast]
     * @param {boolean} [effect]
     */
    const add = (geo, mat, parent, cast = false, effect = false) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.userData.fx = effect; parent.add(m); return m; };
    let t = 0; let disposed = false; let reduced = false;
    /** @type {Shot3DHandle['update']} */
    let update;
    if (wave) {
        const g = /** @type {ReturnType<typeof waveGeometry>} */ (entry.value);
        const body = add(g.body, g.bodyMat, spin, true); const outline = add(g.outline, g.outlineMat, spin); outline.scale.set(1.06, 1.08, 1.1); outline.position.y = 0.028;
        const tail = add(g.tail, g.glowMat, spin, false, true); tail.renderOrder = 5; const halo = add(g.halo, g.glowMat, root, false, true); halo.position.set(-0.1, -0.05, -0.3); halo.renderOrder = 4; halo.scale.set(1.3, 0.8, 1);
        update = (shot, state, dt) => {
            if (disposed) return; t += dt;
            // Mirrored through a half turn about Y so the crest always leans into the direction of travel.
            root.rotation.y = shot.vx < 0 ? Math.PI : 0;
            const live = reduced || state?.reduced ? 0 : 1; const pulse = Math.sin(t * 18) * live;
            spin.scale.set(1, 1 + 0.045 * pulse, 1); body.rotation.z = outline.rotation.z = 0.02 * Math.sin(t * 11) * live;
            tail.scale.set(1 + 0.12 * pulse, 1, 1);
        };
    } else {
        const g = /** @type {ReturnType<typeof seedGeometry>} */ (entry.value);
        const core = add(g.body, g.coreMat, spin, true); const tail = add(g.tail, g.glowMat, root, false, true); tail.renderOrder = 5; const halo = add(g.halo, g.glowMat, root, false, true); halo.renderOrder = 4; halo.position.z = -0.1;
        update = (shot, state, dt) => {
            if (disposed) return; t += dt;
            const live = reduced || state?.reduced ? 0 : 1;
            root.rotation.y = shot.vx < 0 ? Math.PI : 0;
            spin.rotation.set(t * 5.1 * live, 0, -t * 9.2 * live);
            halo.scale.setScalar(1 + 0.09 * Math.sin(t * 16) * live); core.scale.setScalar(1);
        };
    }
    const dispose = () => { if (disposed) return; disposed = true; root.removeFromParent(); release(key, entry); };
    return { root, update, dispose, get reduced() { return reduced; }, set reduced(value) { reduced = !!value; } };
}
