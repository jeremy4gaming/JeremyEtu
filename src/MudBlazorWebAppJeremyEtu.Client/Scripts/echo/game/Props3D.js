// @ts-check
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// Lit 3D level props: pickups, spring, checkpoint, goal arch, thorns, updraft, alert badge and hub painting frames.
// Everything is generated here (merged geometry with vertex colours + a per-vertex `glow` weight, canvas masks, two tiny
// shaders). Shared geometry, materials and textures live in a lazy cache freed by disposePropsCache().
/**
 * @typedef {(x: number, y: number, z: number, nx: number, ny: number, nz: number) => number[]} Paint
 * @typedef {{ color?: string, bottom?: string, glow?: number, glowTop?: number, matrix?: THREE.Matrix4 | null, flat?: boolean, crease?: number, paint?: Paint | null }} PartOptions
 * @typedef {{ y: number, r: number, x?: number, z?: number, rot?: number, sx?: number, sz?: number, color?: string, glow?: number }} LoftRing
 * @typedef {{ glow: number, color: number[], centre: number[], points: number[][] }} PreparedRing
 * @typedef {{ point: number[], color: number[], glow: number }} LoftVertex
 * @typedef {{ x: number, z: number, height: number, lean: number, rot: number, front: boolean, radius: number }} Crystal
 * @typedef {{ width: number, peak: number, crystals: Crystal[] }} ThornLayoutData
 * @typedef {{ id?: string | number, x: number, y: number, w?: number, h?: number }} Hazard
 * @typedef {{ id?: string | number, x: number, y: number, kind?: string, collected?: boolean }} Pickup
 * @typedef {{ x: number, y: number, w?: number, at?: number }} SpringData
 * @typedef {{ x: number, y: number }} CheckpointData
 * @typedef {{ id?: string | number, x: number, y: number, w: number, h: number }} UpdraftData
 * @typedef {{ x: number, y: number, w?: number, h?: number, floor?: number, plaque?: boolean, title?: string, label?: string }} PortalData
 * @typedef {{ time?: number, reduced?: boolean, checkpoint?: { x: number } }} PropState
 * @typedef {{ reduced?: boolean }} PropArgs
 * @typedef {{ geometry: THREE.BufferGeometry, base: Float32Array }} ClothData
 * @typedef {{ pickup: Pickup, phase: number, goneAt: number | null }} PickupEntry
 */
const TAU = Math.PI * 2;
export const PROP_Z = Object.freeze({ pickup: 3.1, thorns: 2.65, spring: 3.3, checkpoint: 0.35, arch: 0.8, updraft: 3, badge: 4.4, portal: 0.2 });

// ---- Pure helpers (no WebGL, covered by tests/props3d.test.mjs) ----
/**
 * @param {number} value
 * @param {number} low
 * @param {number} high
 * @returns {number}
 */
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
/**
 * @param {number} a
 * @param {number} b
 * @param {number} x
 * @returns {number}
 */
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
const mixNumber = (a, b, t) => a + (b - a) * t;

/**
 * @param {unknown} value
 * @returns {number}
 */
export function hashSeed(value) {
    let hash = 2166136261;
    for (const char of String(value)) { hash ^= /** @type {number} */ (char.codePointAt(0)); hash = Math.imul(hash, 16777619); }
    return hash >>> 0;
}

/**
 * @param {number} seed
 * @returns {() => number}
 */
export function createRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Spring pad: quick squash, overshoot stretch, settle (about 0.34 s). Reduced motion keeps one gentle dip.
export const SPRING_DURATION = 0.34;
/**
 * @param {number} age
 * @param {boolean} [reduced]
 * @param {{ y: number, xz: number }} [out]
 * @returns {{ y: number, xz: number }}
 */
export function springSquash(age, reduced = false, out = { y: 1, xz: 1 }) {
    out.y = 1; out.xz = 1;
    if (!(age >= 0) || age >= SPRING_DURATION) return out;
    let y;
    if (reduced) y = 1 - 0.3 * Math.sin(Math.min(1, age / 0.3) * Math.PI);
    else if (age < 0.07) y = 1 - 0.5 * smoothstep(0, 1, age / 0.07);
    else if (age < 0.19) { const t = (age - 0.07) / 0.12; y = 0.5 + 0.78 * (1 - (1 - t) ** 2); }
    else y = 1.28 - 0.28 * smoothstep(0, 1, (age - 0.19) / 0.15);
    out.y = y; out.xz = 1 + (1 - y) * 0.42;
    return out;
}

// A collected pickup swells a little, then shrinks to nothing within 0.22 s.
/**
 * @param {number} age
 * @returns {number}
 */
export function pickupPop(age) {
    if (!(age >= 0)) return age === -Infinity ? 0 : 1;
    if (age < 0.07) return 1 + 0.35 * (age / 0.07);
    if (age >= 0.22) return 0;
    return 1.35 * (1 - (age - 0.07) / 0.15);
}

// Deterministic thorn crystals for a hazard { id, x, y, w, h }: positions are relative to the hazard's left edge.
/**
 * @param {Hazard} hazard
 * @returns {ThornLayoutData}
 */
export function thornLayout(hazard) {
    const random = createRandom(hashSeed(hazard.id ?? `${hazard.x}/${hazard.y}`));
    const width = Math.max(0.4, hazard.w ?? 1.2); const peak = (hazard.h ?? 0.55) + 0.2;
    const count = clamp(Math.round(width / 0.26), 3, 10);
    /** @type {Crystal[]} */
    const crystals = [];
    for (let index = 0; index < count; index++) {
        const u = (index + 0.5) / count; const envelope = 1 - Math.abs(u * 2 - 1) ** 1.6 * 0.42;
        crystals.push({ x: u * width + (random() - 0.5) * 0.05, z: (random() - 0.5) * 0.14 - 0.04, height: peak * envelope * (0.8 + random() * 0.2), lean: (u - 0.5) * 0.55 + (random() - 0.5) * 0.18, rot: random(), front: false, radius: 0 });
    }
    const tallest = crystals.reduce((best, item) => item.height > best.height ? item : best, crystals[0]);
    const scale = peak / tallest.height; for (const item of crystals) item.height *= scale;
    for (let index = 0; index < Math.floor(count / 2); index++) crystals.push({ x: ((index + 0.5) / Math.floor(count / 2)) * width + (random() - 0.5) * 0.1, z: 0.13 + random() * 0.05, height: peak * (0.34 + random() * 0.18), lean: (random() - 0.5) * 0.7, rot: random(), front: true, radius: 0 });
    for (const item of crystals) item.radius = 0.075 + item.height * 0.09;
    return { width, peak, crystals };
}

/**
 * @param {number} t
 */
const easeOutBack = t => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
/**
 * @param {PropArgs | null | undefined} args
 * @param {PropState | null | undefined} state
 * @param {boolean} own
 * @returns {boolean}
 */
const isReduced = (args, state, own) => args?.reduced ?? state?.reduced ?? own;

// ---- Palette ----
const PAL = Object.freeze({
    amber: '#ffb92e', amberLight: '#ffd24f', amberDeep: '#e0861b',
    mint: '#a8f0d0', mintLight: '#f4fff0', mintDeep: '#5fd0a8', leaf: '#6fc46a', leafDeep: '#3f8f55',
    coral: '#ff6b52', coralLight: '#ff9a7e', coralDeep: '#a73a30', plum: '#4c2733', plumLight: '#6f3b47',
    cream: '#fff0cc', creamDeep: '#d8b995', gold: '#e3b254', goldLight: '#ffd986', goldDeep: '#a97a2f',
    wood: '#8a5a33', woodLight: '#b47c49', woodDark: '#4a2c1a', rope: '#b99a6a',
    sage: '#7f9f7a', stone: '#d4c395', stoneDeep: '#a08c62', moss: '#6f9a58', lantern: '#ffe49a'
});

// ---- Geometry building ----
const colorScratch = new THREE.Color();
/**
 * @param {THREE.ColorRepresentation} value
 * @returns {number[]}
 */
const rgb = value => { colorScratch.set(value); return [colorScratch.r, colorScratch.g, colorScratch.b]; };
/**
 * @param {number[]} a
 * @param {number[]} b
 * @param {number} t
 * @returns {number[]}
 */
const mixRgb = (a, b, t) => [mixNumber(a[0], b[0], t), mixNumber(a[1], b[1], t), mixNumber(a[2], b[2], t)];
/**
 * @param {number} [x]
 * @param {number} [y]
 * @param {number} [z]
 * @param {number} [rx]
 * @param {number} [ry]
 * @param {number} [rz]
 * @param {number} [sx]
 * @param {number} [sy]
 * @param {number} [sz]
 * @returns {THREE.Matrix4}
 */
export function xform(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}
/**
 * @param {THREE.Matrix4} a
 * @param {THREE.Matrix4} b
 */
const times = (a, b) => a.clone().multiply(b);
const KEEP = ['position', 'normal', 'color', 'glow'];

// Turns any three.js geometry into a non-indexed { position, normal, color, glow } part. `paint(x, y, z, nx, ny, nz)` may
// return [r, g, b, glow] per vertex (linear), otherwise colour is a bottom -> top gradient and glow a bottom -> top ramp.
/**
 * @param {THREE.BufferGeometry} source
 * @param {PartOptions} [options]
 * @returns {THREE.BufferGeometry}
 */
function part(source, { color = '#ffffff', bottom = color, glow = 0, glowTop = glow, matrix = null, flat = false, crease = 0, paint = null } = {}) {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    source.dispose();
    for (const name of Object.keys(geometry.attributes)) if (!KEEP.includes(name)) geometry.deleteAttribute(name);
    geometry.clearGroups();
    if (matrix) geometry.applyMatrix4(matrix);
    if (crease) toCreasedNormals(geometry, crease);
    else if (flat || !geometry.attributes.normal) geometry.computeVertexNormals();
    if (!geometry.attributes.color) {
        const position = geometry.attributes.position; const normal = geometry.attributes.normal; const count = position.count;
        let low = Infinity; let high = -Infinity;
        for (let index = 0; index < count; index++) { const y = position.getY(index); low = Math.min(low, y); high = Math.max(high, y); }
        const span = Math.max(1e-6, high - low); const top = rgb(color); const base = rgb(bottom);
        const colors = new Float32Array(count * 3); const glows = new Float32Array(count);
        for (let index = 0; index < count; index++) {
            const t = (position.getY(index) - low) / span;
            let shade; let weight;
            if (paint) { const result = paint(position.getX(index), position.getY(index), position.getZ(index), normal.getX(index), normal.getY(index), normal.getZ(index)); shade = result; weight = result[3]; }
            else { shade = mixRgb(base, top, t); weight = mixNumber(glow, glowTop, t); }
            colors[index * 3] = shade[0]; colors[index * 3 + 1] = shade[1]; colors[index * 3 + 2] = shade[2]; glows[index] = weight;
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3)); geometry.setAttribute('glow', new THREE.BufferAttribute(glows, 1));
    }
    return geometry;
}

/**
 * @param {THREE.BufferGeometry[]} parts
 */
function merge(parts) {
    const merged = mergeGeometries(parts, false);
    for (const item of parts) item.dispose();
    merged.computeBoundingBox(); merged.computeBoundingSphere();
    return merged;
}

// Lofted faceted solid around the Y axis: rings are bottom -> top { y, r, x, z, rot, sx, sz, color, glow }; r = 0 makes an apex.
/**
 * @param {LoftRing[]} rings
 * @param {number} sides
 * @param {{ capTop?: boolean, capBottom?: boolean, facet?: number }} [options]
 * @returns {THREE.BufferGeometry}
 */
export function loft(rings, sides, { capTop = false, capBottom = false, facet = 0 } = {}) {
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const colors = [];
    /** @type {number[]} */
    const glows = [];
    /** @type {PreparedRing[]} */
    const prepared = rings.map(info => ({
        glow: info.glow ?? 0, color: rgb(info.color ?? '#ffffff'), centre: [info.x ?? 0, info.y, info.z ?? 0],
        points: Array.from({ length: sides }, (_, index) => { const angle = (index + (info.rot ?? 0)) / sides * TAU; return [(info.x ?? 0) + Math.cos(angle) * info.r * (info.sx ?? 1), info.y, (info.z ?? 0) + Math.sin(angle) * info.r * (info.sz ?? 1)]; })
    }));
/**
 * @param {PreparedRing} ring
 * @param {number} index
 * @returns {LoftVertex}
 */
    const vertex = (ring, index) => ({ point: ring.points[index % sides], color: ring.color, glow: ring.glow });
/**
 * @param {LoftVertex} a
 * @param {LoftVertex} b
 * @param {LoftVertex} c
 */
    const triangle = (a, b, c) => {
        const ux = b.point[0] - a.point[0]; const uy = b.point[1] - a.point[1]; const uz = b.point[2] - a.point[2]; const vx = c.point[0] - a.point[0]; const vy = c.point[1] - a.point[1]; const vz = c.point[2] - a.point[2];
        const cx = uy * vz - uz * vy; const cy = uz * vx - ux * vz; const cz = ux * vy - uy * vx;
        if (cx * cx + cy * cy + cz * cz < 1e-14) return;
        for (const item of [a, b, c]) { positions.push(...item.point); colors.push(...item.color); glows.push(item.glow); }
    };
    for (let level = 0; level < prepared.length - 1; level++) {
        const low = prepared[level]; const high = prepared[level + 1];
        for (let index = 0; index < sides; index++) {
            const f = index % 2 ? 1 - facet : 1 + facet * 0.5;
            /** @type {(item: LoftVertex) => LoftVertex} */
            const tint = item => ({ ...item, color: item.color.map(channel => channel * f) });
            const b0 = tint(vertex(low, index)); const b1 = tint(vertex(low, index + 1)); const t0 = tint(vertex(high, index)); const t1 = tint(vertex(high, index + 1));
            triangle(b0, t1, b1); triangle(b0, t0, t1);
        }
    }
/**
 * @param {PreparedRing} ring
 * @param {boolean} up
 */
    const fan = (ring, up) => {
        const centre = { point: ring.centre, color: ring.color, glow: ring.glow };
        for (let index = 0; index < sides; index++) { const a = vertex(ring, index); const b = vertex(ring, index + 1); if (up) triangle(centre, b, a); else triangle(centre, a, b); }
    };
    if (capTop) fan(prepared[prepared.length - 1], true);
    if (capBottom) fan(prepared[0], false);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('glow', new THREE.Float32BufferAttribute(glows, 1));
    return geometry;
}

/**
 * @param {number[][]} points
 * @param {number} radius
 * @param {number} [segments]
 * @param {number} [radial]
 */
const tube = (points, radius, segments = 20, radial = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point))), segments, radius, radial, false);
/**
 * @param {number} rx
 * @param {number} ry
 * @param {number} rz
 * @param {number} [widthSegments]
 * @param {number} [heightSegments]
 */
const ellipsoid = (rx, ry, rz, widthSegments = 8, heightSegments = 5) => new THREE.SphereGeometry(1, widthSegments, heightSegments).scale(rx, ry, rz);

// ---- Shared cache ----
/** @type {Record<'geometry' | 'material' | 'texture', Map<string, { dispose(): void }>>} */
const cache = { geometry: new Map(), material: new Map(), texture: new Map() };
/**
 * @template {THREE.BufferGeometry | THREE.Material | THREE.Texture} T
 * @param {'geometry' | 'material' | 'texture'} kind
 * @param {string} key
 * @param {() => T} make
 * @returns {T}
 */
function shared(kind, key, make) {
    let value = /** @type {T | undefined} */ (cache[kind].get(key));
    if (!value) { value = make(); cache[kind].set(key, value); }
    return value;
}

export function disposePropsCache() {
    for (const map of Object.values(cache)) { for (const value of map.values()) value.dispose(); map.clear(); }
}

// MeshStandardMaterial with vertex colours; emissive = vertex colour x per-vertex `glow` x emissiveIntensity (one draw call
// can hold lit surfaces and self-lit parts).
/**
 * @param {THREE.MeshStandardMaterialParameters} [options]
 */
function glowMaterial(options = {}) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, emissive: '#ffffff', emissiveIntensity: 1, ...options });
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow * diffuseColor.rgb;');
    };
    material.customProgramCacheKey = () => 'props3d-glow';
    return material;
}
const matte = () => shared('material', 'matte', () => glowMaterial({ roughness: 0.74, emissiveIntensity: 0 }));

/**
 * @param {number} width
 * @param {number} height
 * @param {(ctx: CanvasRenderingContext2D, w: number, h: number) => void} draw
 */
function canvasTexture(width, height, draw) {    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    draw(/** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')), width, height);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 2;
    return texture;
}
const softTexture = () => shared('texture', 'soft', () => canvasTexture(128, 128, (ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)'); gradient.addColorStop(0.22, 'rgba(255,255,255,0.62)'); gradient.addColorStop(0.55, 'rgba(255,255,255,0.16)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h);
}));
const starTexture = () => shared('texture', 'star', () => canvasTexture(128, 128, (ctx, w, h) => {
    const c = w / 2; const core = ctx.createRadialGradient(c, c, 0, c, c, c * 0.5);
    core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(0.3, 'rgba(255,255,255,0.45)'); core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const horizontal of [true, false]) {
        const gradient = horizontal ? ctx.createLinearGradient(0, c, w, c) : ctx.createLinearGradient(c, 0, c, h);
        gradient.addColorStop(0, 'rgba(255,255,255,0)'); gradient.addColorStop(0.5, 'rgba(255,255,255,1)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gradient; ctx.beginPath();
        if (horizontal) { ctx.moveTo(2, c); ctx.lineTo(c, c - 5); ctx.lineTo(w - 2, c); ctx.lineTo(c, c + 5); } else { ctx.moveTo(c, 2); ctx.lineTo(c + 5, c); ctx.lineTo(c, h - 2); ctx.lineTo(c - 5, c); }
        ctx.closePath(); ctx.fill();
    }
}));
const columnTexture = () => shared('texture', 'column', () => canvasTexture(64, 128, (ctx, w, h) => {
    const image = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const u = (x / (w - 1)) * 2 - 1; const v = y / (h - 1); const side = Math.max(0, 1 - Math.abs(u) ** 1.6) ** 1.5; const ends = smoothstep(0, 0.2, 1 - v) * smoothstep(0, 0.12, v);
        const index = (y * w + x) * 4; image.data[index] = image.data[index + 1] = image.data[index + 2] = 255; image.data[index + 3] = Math.round(clamp(side * ends * (0.55 + 0.45 * v), 0, 1) * 255);
    }
    ctx.putImageData(image, 0, 0);
}));
const unitPlane = () => shared('geometry', 'plane', () => new THREE.PlaneGeometry(1, 1));
/**
 * @param {THREE.ColorRepresentation} color
 * @param {number} [opacity]
 */
const sunSprite = (color, opacity = 1) => new THREE.MeshBasicMaterial({ map: softTexture(), color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
const sparkleMaterial = () => shared('material', 'sparkle', () => new THREE.MeshBasicMaterial({ map: starTexture(), color: new THREE.Color().setRGB(1.5, 1.2, 0.7), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));

// ---- Geometry factories (cached by the factories below, exported through GEOMETRY for tests) ----
/**
 * @param {number} [scale]
 * @returns {(LoftRing & { glow: number })[]}
 */
const gemRings = (scale = 1) => [
    { y: -0.2 * scale, r: 0, color: PAL.amberDeep, glow: 0.2 },
    { y: -0.075 * scale, r: 0.125 * scale, color: PAL.amberDeep, glow: 0.22 },
    { y: -0.005 * scale, r: 0.165 * scale, color: PAL.amber, glow: 0.35 },
    { y: 0.055 * scale, r: 0.165 * scale, color: PAL.amberLight, glow: 0.5 },
    { y: 0.135 * scale, r: 0.105 * scale, rot: 0.5, color: PAL.amberLight, glow: 0.6 },
    { y: 0.2 * scale, r: 0, color: '#ffe9a0', glow: 0.8 }
];
const shardGeometry = () => merge([part(loft(gemRings(), 6, { facet: 0.2 }), { matrix: xform(0, 0, 0, 0, 0, 0, 1, 1, 0.85), flat: true })]);

function orbGeometry() {
    // A seed: round belly, tapering to a soft point where the sprout comes out.
    /** @type {THREE.Vector2[]} */
    const profile = [];
    for (let step = 0; step <= 18; step++) {
        const phi = step / 18 * Math.PI; const up = -Math.cos(phi); const squeeze = 1 - 0.32 * Math.max(0, up) ** 1.5;
        profile.push(new THREE.Vector2(Math.max(0.0005, 0.27 * Math.sin(phi) * squeeze), -0.27 * Math.cos(phi) * (up > 0 ? 1.2 : 1)));
    }
    /** @type {Paint} */
    const shade = (x, y) => { const t = clamp((y + 0.27) / 0.6, 0, 1); return [...mixRgb(rgb('#22a083'), rgb('#bff8de'), smoothstep(0.05, 1, t)), mixNumber(0.16, 0.5, t)]; };
    const parts = [part(new THREE.LatheGeometry(profile, 20), { paint: shade })];
    parts.push(part(ellipsoid(0.11, 0.02, 0.05, 8, 4), { color: '#8bd36f', glow: 0.4, matrix: xform(-0.085, 0.37, 0, 0, 0, 0.5) }), part(ellipsoid(0.11, 0.02, 0.05, 8, 4), { color: '#8bd36f', glow: 0.4, matrix: xform(0.085, 0.38, 0, 0, 0, -0.45) }));
    parts.push(part(new THREE.CylinderGeometry(0.012, 0.018, 0.09, 5), { color: PAL.leafDeep, glow: 0.2, matrix: xform(0, 0.33, 0) }));
    parts.push(part(new THREE.TorusGeometry(0.2, 0.014, 5, 24), { color: PAL.goldLight, glow: 0.55, matrix: xform(0, 0.02, 0, Math.PI / 2, 0, 0) }));
    return merge(parts);
}

// Hanging / standing lantern: origin at the bottom, loop at y = 0.375. Returns parts so callers can place them in a merge.
/**
 * @param {THREE.Matrix4} [matrix]
 * @param {string} [glass]
 * @returns {THREE.BufferGeometry[]}
 */
function lanternParts(matrix = new THREE.Matrix4(), glass = PAL.lantern) {
    const parts = [part(loft([{ y: 0, r: 0.07, color: PAL.goldLight, glow: 0.9 }, { y: 0.045, r: 0.115, color: glass, glow: 1 }, { y: 0.2, r: 0.115, color: glass, glow: 1 }, { y: 0.245, r: 0.07, color: PAL.goldLight, glow: 0.9 }], 6, { capTop: true }), { matrix, flat: true })];
    parts.push(part(loft([{ y: 0.245, r: 0.152, color: PAL.goldDeep }, { y: 0.31, r: 0.09, color: PAL.gold }, { y: 0.352, r: 0.02, color: PAL.goldLight }], 6), { matrix, flat: true }));
    parts.push(part(loft([{ y: -0.04, r: 0.018, color: PAL.goldDeep }, { y: 0, r: 0.105, color: PAL.gold }], 6, { capTop: true }), { matrix, flat: true }));
    for (let index = 0; index < 6; index++) { const angle = index / 6 * TAU; parts.push(part(new THREE.CylinderGeometry(0.011, 0.011, 0.215, 4), { color: PAL.gold, glow: 0.1, matrix: times(matrix, xform(Math.cos(angle) * 0.12, 0.122, Math.sin(angle) * 0.12)) })); }
    parts.push(part(new THREE.TorusGeometry(0.03, 0.009, 4, 10), { color: PAL.goldLight, matrix: times(matrix, xform(0, 0.372, 0)) }));
    return parts;
}
const hangingLanternGeometry = () => {
    const matrix = xform(0, -0.84, 0);
    return merge([...lanternParts(matrix), part(new THREE.CylinderGeometry(0.009, 0.009, 0.46, 4), { color: PAL.rope, matrix: xform(0, -0.235, 0) })]);
};

function springStemGeometry() {
    /** @type {Paint} */
    const wood = (x, y) => { const t = clamp(y / 0.4, 0, 1); return [...mixRgb(rgb(PAL.woodDark), rgb(PAL.woodLight), t * 0.9 + 0.1), 0]; };
    const profile = [[0.001, 0], [0.28, 0], [0.245, 0.05], [0.185, 0.12], [0.16, 0.24], [0.17, 0.4]].map(([x, y]) => new THREE.Vector2(x, y));
    const parts = [part(new THREE.LatheGeometry(profile, 14), { paint: (x, y, z, nx, ny, nz) => wood(x, y, z, nx, ny, nz) })];
    for (const y of [0.1, 0.19]) parts.push(part(new THREE.TorusGeometry(0.135 - (y - 0.1) * 0.35, 0.02, 5, 14), { color: PAL.woodDark, matrix: xform(0, y, 0, Math.PI / 2, 0, 0) }));
    for (const [angle, tilt, length] of [[0.15, 0.5, 0.26], [Math.PI - 0.2, -0.55, 0.24], [0.95, 0.65, 0.2], [Math.PI - 0.9, -0.65, 0.19]]) {
        parts.push(part(ellipsoid(length, 0.03, 0.09, 7, 4), { color: '#8bd36f', bottom: PAL.leaf, matrix: xform(Math.cos(angle) * 0.3, 0.1, Math.sin(angle) * 0.3, 0, -angle, tilt) }));
    }
    return merge(parts);
}

const CAP = Object.freeze({ radius: 0.8, height: 0.38, base: 0.05, rest: 0.29 });
function springCapGeometry() {
    const { radius, height, base } = CAP; const profile = [new THREE.Vector2(0.001, 0.1), new THREE.Vector2(0.25, 0.07), new THREE.Vector2(0.55, 0.035), new THREE.Vector2(radius * 0.97, 0.0), new THREE.Vector2(radius * 1.0, 0.02)];
    for (let step = 0; step <= 12; step++) { const phi = (1 - step / 12) * Math.PI / 2; profile.push(new THREE.Vector2(Math.max(0.001, radius * Math.sin(phi) ** 0.9), base + height * Math.cos(phi) ** 0.85)); }
    const rim = rgb(PAL.coralLight); const top = rgb('#f2523f'); const under = rgb(PAL.creamDeep); const underDeep = rgb('#b9937a');
    /** @type {Paint} */
    const shade = (x, y, z, nx, ny, nz) => {
        if (ny < -0.35) return [...mixRgb(underDeep, under, smoothstep(0, 0.75, Math.hypot(x, z) / radius)), 0.05];
        return [...mixRgb(rim, top, smoothstep(0.02, 0.28, y)), 0.1];
    };
    const parts = [part(new THREE.LatheGeometry(profile, 28), { paint: shade })];
    for (const [phi, theta, size] of [[0, 0, 0.17], [0.5, 0.5, 0.125], [0.58, 2.35, 0.14], [0.85, 4.1, 0.11], [0.95, 5.4, 0.105], [1.05, 1.45, 0.12], [0.32, 3.5, 0.09], [0.72, 5.9, 0.09]]) {
        const px = radius * Math.sin(phi) * Math.cos(theta); const py = base + height * Math.cos(phi); const pz = radius * Math.sin(phi) * Math.sin(theta);
        const normal = new THREE.Vector3(px / (radius * radius), (py - base) / (height * height), pz / (radius * radius)).normalize();
        const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
        const matrix = new THREE.Matrix4().compose(new THREE.Vector3(px, py - 0.004, pz), quaternion, new THREE.Vector3(size, size * 0.3, size));
        parts.push(part(new THREE.SphereGeometry(1, 9, 5), { color: PAL.cream, bottom: PAL.creamDeep, glow: 0.12, matrix }));
    }
    parts.push(part(new THREE.TorusGeometry(radius * 0.94, 0.07, 7, 40), { color: '#ffb59a', bottom: '#ef8f74', glow: 0.1, matrix: xform(0, 0.055, 0, Math.PI / 2, 0, 0) }));
    return merge(parts);
}

function checkpointPostGeometry() {
    const parts = [];
    parts.push(part(loft([{ y: -0.08, r: 0.38, color: '#7b8a72' }, { y: 0.02, r: 0.36, color: '#98a58a' }, { y: 0.15, r: 0.29, color: '#a9b595' }, { y: 0.17, r: 0.27, color: PAL.moss }], 8, { capTop: true }), { flat: true }));
    parts.push(part(loft([
        { y: 0.12, r: 0.2, color: PAL.woodDark }, { y: 0.4, r: 0.185, color: PAL.wood }, { y: 0.44, r: 0.25, color: PAL.woodDark }, { y: 0.54, r: 0.25, color: PAL.wood }, { y: 0.58, r: 0.17, color: PAL.wood },
        { y: 1.28, r: 0.155, color: PAL.woodLight }, { y: 1.32, r: 0.21, color: PAL.wood }, { y: 1.4, r: 0.21, color: PAL.woodLight }, { y: 1.44, r: 0.15, color: PAL.woodLight },
        { y: 2.22, r: 0.14, color: PAL.woodLight }, { y: 2.28, r: 0.23, color: PAL.wood }, { y: 2.4, r: 0.23, color: PAL.woodLight }, { y: 2.46, r: 0.12, color: PAL.wood }, { y: 2.52, r: 0.1, color: PAL.woodDark }
    ], 8, { capTop: true }), { flat: true }));
    for (const side of [-1, 1]) {
        parts.push(part(ellipsoid(0.3, 0.03, 0.09, 8, 4), { color: PAL.leaf, bottom: PAL.leafDeep, matrix: xform(side * 0.28, 0.82, 0, 0, 0, side * 0.62) }));
        parts.push(part(ellipsoid(0.22, 0.025, 0.07, 8, 4), { color: PAL.moss, bottom: PAL.leafDeep, matrix: xform(side * 0.24, 0.62, 0.02, 0, 0.3, side * 0.95) }));
    }
    parts.push(...lanternParts(xform(0, 2.52, 0, 0, 0, 0, 1.4)));
    for (const y of [2.34, 1.66]) parts.push(part(new THREE.TorusGeometry(0.17, 0.028, 5, 12), { color: PAL.goldDeep, glow: 0.05, matrix: xform(0.0, y, 0, Math.PI / 2, 0, 0) }));
    return merge(parts);
}

// Goal arch: 3 m wide x 3.6 m tall opening standing on y = 0 (pillars reach below it so uneven ground hides the feet).
export const ARCH = Object.freeze({ half: 1.5, spring: 2.1, band: 0.75, depth: 0.7, bottom: -0.55 });
// Inverted-U outline between two concentric arches (outer, inner half-widths), open at the bottom. ExtrudeGeometry bevels grow
// the solid by `bevelSize`, so callers pass outlines already compensated (outer - bevel, inner + bevel).
/**
 * @param {number} outer
 * @param {number} inner
 * @param {number} [bottom]
 */
function archShape(outer, inner, bottom = ARCH.bottom) {
    const { spring } = ARCH; const shape = new THREE.Shape();
    shape.moveTo(-outer, bottom); shape.lineTo(-outer, spring); shape.absarc(0, spring, outer, Math.PI, 0, true); shape.lineTo(outer, bottom);
    shape.lineTo(inner, bottom); shape.lineTo(inner, spring); shape.absarc(0, spring, inner, 0, Math.PI, false); shape.lineTo(-inner, bottom); shape.lineTo(-outer, bottom);
    return shape;
}
function archRingGeometry() {
    const { half, band, depth } = ARCH; const options = { depth, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 22, steps: 1 };
    /** @type {(z: number) => THREE.Matrix4} */
    const centred = z => xform(0, 0, z);
    const parts = [part(new THREE.ExtrudeGeometry(archShape(half + band - 0.06, half + 0.06), options), { color: '#e2dbbf', bottom: '#948d6e', matrix: centred(-depth / 2), crease: Math.PI / 4 })];
/**
 * @param {number} outer
 * @param {number} inner
 * @param {number} thickness
 */
    const trim = (outer, inner, thickness) => part(new THREE.ExtrudeGeometry(archShape(outer - 0.025, inner + 0.025), { ...options, depth: thickness, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 1 }), { color: '#ffd067', bottom: '#c88a22', glow: 0.22, matrix: centred(-thickness / 2), crease: Math.PI / 4 });
    parts.push(trim(half + 0.13, half, 0.94), trim(half + band + 0.03, half + band - 0.12, 0.9));
    for (const side of [-1, 1]) {
        parts.push(part(new THREE.BoxGeometry(0.92, 1.05, 0.98), { color: '#b3aa88', bottom: '#7d765a', matrix: xform(side * 1.97, -0.1, 0), flat: true }));
        parts.push(part(new THREE.BoxGeometry(0.84, 0.15, 0.86), { color: '#f2ecd2', bottom: '#d3cba9', matrix: xform(side * 1.91, ARCH.spring, 0), flat: true }));
    }
    const mid = half + band / 2;
    for (let step = 0; step <= 12; step++) { const angle = step / 12 * Math.PI; parts.push(part(new THREE.IcosahedronGeometry(0.07, 0), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.3, matrix: xform(Math.cos(angle) * mid, ARCH.spring + Math.sin(angle) * mid, 0.43, 0, 0, 0, 1, 1, 0.55), flat: true })); }
    for (const side of [-1, 1]) for (let step = 0; step < 4; step++) parts.push(part(new THREE.IcosahedronGeometry(0.07, 0), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.3, matrix: xform(side * mid, 0.5 + step * 0.4, 0.43, 0, 0, 0, 1, 1, 0.55), flat: true }));
    const apex = ARCH.spring + half + band;
    parts.push(part(ellipsoid(0.13, 0.62, 0.07), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.3, matrix: xform(0, apex + 0.3, 0.0) }));
    for (const side of [-1, 1]) parts.push(part(ellipsoid(0.11, 0.42, 0.07), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.3, matrix: xform(side * 0.42, apex + 0.12, 0, 0, 0, -side * 0.78) }));
    parts.push(part(loft([{ y: -0.205, r: 0, color: PAL.amberDeep, glow: 0.6 }, ...gemRings().slice(1)].map(ring => ({ ...ring, glow: Math.max(ring.glow, 0.65) })), 6, { capTop: true }), { matrix: xform(0, ARCH.spring + mid, 0.52, 0, 0, 0, 1.55, 1.55, 0.9), flat: true }));
    for (const side of [-1, 1]) {
        const vine = tube([[side * 2.12, -0.1, 0.46], [side * 1.7, 0.45, 0.5], [side * 2.2, 1.0, 0.46], [side * 1.75, 1.55, 0.5], [side * 2.15, 2.1, 0.46]], 0.04, 24, 5);
        parts.push(part(vine, { color: PAL.moss, bottom: PAL.leafDeep, glow: 0 }));
        for (const [x, y, tilt] of [[1.78, 0.5, 0.5], [2.2, 1.0, -0.5], [1.8, 1.5, 0.6], [2.12, 2.0, -0.4], [2.2, 0.15, 0.3]]) parts.push(part(ellipsoid(0.22, 0.04, 0.1, 7, 4), { color: '#8bd36f', bottom: PAL.leafDeep, matrix: xform(side * x, y, 0.5, 0, 0, side * tilt + 0.4) }));
    }
    return merge(parts);
}

/**
 * @param {ThornLayoutData} layout
 */
function thornGeometry(layout) {
    const parts = []; const random = createRandom(hashSeed(`rock/${layout.width}`));
    const rocks = Math.max(3, Math.round(layout.width / 0.4));
    for (let index = 0; index < rocks; index++) {
        const x = (index + 0.5) / rocks * layout.width; const size = layout.width / rocks;
        parts.push(part(new THREE.IcosahedronGeometry(1, 0), { color: PAL.plumLight, bottom: '#2f1a24', flat: true, matrix: xform(x, 0.02, (random() - 0.5) * 0.12, random() * 0.25, random() * 3, random() * 0.25, size * 0.62, 0.11 + random() * 0.05, size * 0.5 + 0.05) }));
    }
    for (const crystal of layout.crystals) {
        const { height, radius, lean, rot } = crystal;
        /** @type {(y: number) => number} */
        const sh = y => lean * y;
        const rings = [
            { y: 0, r: radius * 1.2, rot, color: PAL.coralDeep, glow: 0 },
            { y: height * 0.22, r: radius * 1.05, rot: rot + 0.08, x: sh(height * 0.22), color: '#c8473a', glow: 0.02 },
            { y: height * 0.58, r: radius * 0.8, rot: rot + 0.16, x: sh(height * 0.58), color: PAL.coral, glow: 0.18 },
            { y: height * 0.84, r: radius * 0.46, rot: rot + 0.24, x: sh(height * 0.84) * 1.1, color: PAL.coralLight, glow: 0.65 },
            { y: height, r: 0, x: sh(height) * 1.25, color: '#ffd1b0', glow: 1 }
        ];
        parts.push(part(loft(rings, 5), { matrix: xform(crystal.x, 0, crystal.z), flat: true }));
    }
    return merge(parts);
}

function badgeGeometry() {
    const parts = [];
    const dome = [[0.345, 0.0], [0.325, 0.055], [0.28, 0.075], [0.001, 0.075]].map(([x, y]) => new THREE.Vector2(x, y));
    /** @type {Paint} */
    const face = (x, y, z, nx, ny) => [...mixRgb(rgb('#c42d1e'), rgb('#f0553b'), smoothstep(-0.32, 0.32, y)), 0.06];
    parts.push(part(new THREE.LatheGeometry(dome, 28), { paint: face, matrix: xform(0, 0, -0.04, Math.PI / 2, 0, 0) }));
    parts.push(part(new THREE.TorusGeometry(0.345, 0.04, 8, 36), { color: PAL.cream, bottom: PAL.creamDeep, glow: 0.4, matrix: xform(0, 0, 0.0) }));
    parts.push(part(loft([{ y: -0.16, r: 0.04, color: PAL.cream, glow: 0.9 }, { y: 0.17, r: 0.075, color: PAL.cream, glow: 0.9 }], 6, { capTop: true, capBottom: true }), { matrix: xform(0, 0.05, 0.085, 0, 0, 0, 1, 1, 0.55), flat: true }));
    parts.push(part(new THREE.SphereGeometry(0.055, 10, 6), { color: PAL.cream, glow: 0.9, matrix: xform(0, -0.205, 0.085, 0, 0, 0, 1, 1, 0.6) }));
    parts.push(part(loft([{ y: -0.54, r: 0, color: '#d9382a', glow: 0.1 }, { y: -0.3, r: 0.13, color: '#d9382a', glow: 0.1 }], 3, { capTop: true }), { matrix: xform(0, 0, -0.01, 0, 0, 0, 1.2, 1, 0.55), flat: true }));
    return merge(parts);
}

// Hub painting frame (carved dark wood + thin gold inner frame), local origin = painting centre, front = +Z.
const FRAME = Object.freeze({ wood: 0.4, gold: 0.09, depth: 0.5, backZ: 1.28, paintZ: 1.3 });
/**
 * @template {THREE.Path} T
 * @param {T} shape
 * @param {number} w
 * @param {number} h
 * @param {number} r
 * @returns {T}
 */
function roundedRect(shape, w, h, r) {
    const x = -w / 2; const y = -h / 2;
    shape.moveTo(x + r, y); shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r); shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r); shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
    return shape;
}
/**
 * @param {number} outerW
 * @param {number} outerH
 * @param {number} innerW
 * @param {number} innerH
 * @param {number} radius
 */
const framed = (outerW, outerH, innerW, innerH, radius) => { const shape = roundedRect(new THREE.Shape(), outerW, outerH, radius); shape.holes.push(roundedRect(new THREE.Path(), innerW, innerH, Math.min(0.04, radius))); return shape; };

/**
 * @param {number} w
 * @param {number} h
 * @param {number} [floorY]
 * @param {number} [pedestalZ]
 */
function frameGeometry(w, h, floorY = -3.4, pedestalZ = -0.58) {
    const wood = FRAME.wood; const gold = FRAME.gold; const outerW = w + (wood + gold) * 2; const outerH = h + (wood + gold) * 2;
    const base = { bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 5, steps: 1 };
    const parts = [];
    parts.push(part(new THREE.ExtrudeGeometry(framed(outerW, outerH, w + gold * 2 + 0.28, h + gold * 2 + 0.28, 0.22), { ...base, depth: 0.3 }), { color: '#5a3820', bottom: PAL.woodDark, matrix: xform(0, 0, 0), crease: Math.PI / 4 }));
    parts.push(part(new THREE.ExtrudeGeometry(framed(w + gold * 2 + 0.3, h + gold * 2 + 0.3, w + gold * 2 + 0.02, h + gold * 2 + 0.02, 0.05), { ...base, depth: 0.46, bevelThickness: 0.035, bevelSize: 0.035 }), { color: '#8d5c34', bottom: '#6a4225', matrix: xform(0, 0, 0), crease: Math.PI / 4 }));
    parts.push(part(new THREE.ExtrudeGeometry(framed(w + gold * 2, h + gold * 2, w, h, 0.03), { ...base, depth: FRAME.depth, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 }), { color: PAL.goldLight, bottom: PAL.goldDeep, glow: 0.14, matrix: xform(0, 0, 0), crease: Math.PI / 4 }));
    const frontZ = 0.39; const hx = outerW / 2 - 0.26; const hy = outerH / 2 - 0.26;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        parts.push(part(new THREE.SphereGeometry(0.1, 8, 5), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.3, matrix: xform(sx * hx, sy * hy, frontZ, 0, 0, 0, 1, 1, 0.7) }));
        for (let petal = 0; petal < 6; petal++) { const angle = petal / 6 * TAU; parts.push(part(ellipsoid(0.11, 0.05, 0.04, 6, 4), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.2, matrix: xform(sx * hx + Math.cos(angle) * 0.14, sy * hy + Math.sin(angle) * 0.14, frontZ - 0.03, 0, 0, angle) })); }
    }
    const top = outerH / 2;
    for (const side of [-1, 1]) {
        parts.push(part(ellipsoid(0.62, 0.1, 0.11, 8, 5), { color: PAL.woodLight, bottom: '#6a4225', matrix: xform(side * 0.72, top + 0.12, 0.14, 0, 0, side * 0.3) }));
        parts.push(part(ellipsoid(0.34, 0.075, 0.09, 8, 5), { color: PAL.leaf, bottom: PAL.leafDeep, matrix: xform(side * 1.45, top + 0.04, 0.14, 0, 0, side * 0.1) }));
    }
    parts.push(part(new THREE.CylinderGeometry(0.27, 0.27, 0.14, 6), { color: PAL.goldLight, bottom: PAL.goldDeep, glow: 0.15, matrix: xform(0, top + 0.1, 0.16, Math.PI / 2, 0, 0), flat: true }));
    parts.push(part(loft(gemRings(1.4), 6, { capTop: true }), { matrix: xform(0, top + 0.12, 0.26, 0, 0, 0, 1, 1, 0.6), flat: true }));
    const apexY = top + 2.7;
    for (const side of [-1, 1]) parts.push(part(tube([[side * (outerW / 2 - 0.26), top - 0.1, 0.4], [side * outerW * 0.3, top + 1.3, 0.2], [0, apexY, 0.02]], 0.028, 22, 5), { color: PAL.rope, bottom: '#8d7248' }));
    parts.push(part(new THREE.TorusGeometry(0.11, 0.028, 5, 14), { color: PAL.goldLight, bottom: PAL.gold, glow: 0.1, matrix: xform(0, apexY + 0.05, 0.02) }));
    parts.push(part(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 10), { color: PAL.gold, bottom: PAL.goldDeep, matrix: xform(0, apexY, -0.1, Math.PI / 2, 0, 0) }));
    parts.push(...pedestalParts(w, floorY, pedestalZ));
    return merge(parts);
}

// Two pedestal lanterns at the sides of a frame; `floorY` is the floor level in the frame's local space.
/**
 * @param {number} w
 * @param {number} floorY
 * @param {number} z
 */
function pedestalParts(w, floorY, z) {
    const parts = []; const reach = w / 2 + 1.45;
    for (const side of [-1, 1]) {
        const x = side * reach;
        parts.push(part(new THREE.BoxGeometry(0.66, 0.16, 0.66), { color: '#8f8a74', bottom: '#6c6a58', matrix: xform(x, floorY + 0.08, z), flat: true }));
        parts.push(part(loft([{ y: 0.16, r: 0.28, color: PAL.woodDark }, { y: 0.5, r: 0.19, color: PAL.wood }, { y: 0.56, r: 0.25, color: PAL.woodDark }, { y: 0.64, r: 0.25, color: PAL.wood }, { y: 0.7, r: 0.17, color: PAL.wood },
            { y: 1.22, r: 0.14, color: PAL.woodLight }, { y: 1.28, r: 0.3, color: PAL.goldDeep }, { y: 1.34, r: 0.3, color: PAL.gold }], 8, { capTop: true }), { matrix: xform(x, floorY, z), flat: true }));
        parts.push(...lanternParts(xform(x, floorY + 1.34, z, 0, 0, 0, 1.9)));
    }
    return parts;
}

// ---- Texture painters that depend on content ----
const bannerTexture = () => shared('texture', 'banner', () => canvasTexture(128, 64, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, w, 0); gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(1, '#eeeeee');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.strokeRect(6, 6, w - 8, h - 12); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.translate(48, 32);
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, 6); ctx.bezierCurveTo(side * 6, -2, side * 22, -8, side * 24, -22); ctx.bezierCurveTo(side * 8, -18, side * 2, -6, 0, 6); ctx.fill(); }
    ctx.fillRect(-1.5, 4, 3, 14);
}));

/**
 * @param {number} w
 * @param {number} h
 * @param {number} floorY
 * @param {number} z
 * @param {number} reach
 */
function haloTexture(w, h, floorY, z, reach) {
    return canvasTexture(256, 224, (ctx, cw, ch) => {
        const image = ctx.createImageData(cw, ch); const data = image.data;
        const spanX = w + 3.6 + reach * 2 + 1.4; const spanY = h + 4.8;
        const frame = [w / 2 + 0.3, h / 2 + 0.3];
        for (let py = 0; py < ch; py++) for (let px = 0; px < cw; px++) {
            const x = (px / (cw - 1) - 0.5) * spanX; const y = (0.5 - py / (ch - 1)) * spanY;
            const dx = Math.max(0, Math.abs(x) - frame[0]); const dy = Math.max(0, Math.abs(y) - frame[1]);
            let value = Math.max(0, 1 - Math.hypot(dx, dy) / 1.9) ** 2;
            for (const side of [-1, 1]) { const lx = x - side * reach; const ly = y - (floorY + 1.34 + 0.4); const lamp = Math.max(0, 1 - Math.hypot(lx, ly) / 1.5); value += lamp * lamp * 0.9; }
            const index = (py * cw + px) * 4; data[index] = data[index + 1] = data[index + 2] = 255; data[index + 3] = Math.round(clamp(value, 0, 1) * 255);
        }
        ctx.putImageData(image, 0, 0);
    });
}

/**
 * @param {string | undefined} title
 * @param {string} [label]
 */
function plaqueTexture(title, label) {
    return canvasTexture(1024, 168, (ctx, w, h) => {
        const wood = ctx.createLinearGradient(0, 0, 0, h); wood.addColorStop(0, '#4b2e1b'); wood.addColorStop(1, '#2a1a10');
        const r = 26; ctx.beginPath(); ctx.moveTo(r, 4); ctx.arcTo(w - 4, 4, w - 4, h - 4, r); ctx.arcTo(w - 4, h - 4, 4, h - 4, r); ctx.arcTo(4, h - 4, 4, 4, r); ctx.arcTo(4, 4, w - 4, 4, r); ctx.closePath();
        ctx.fillStyle = wood; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#e3b254'; ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,225,150,0.4)'; ctx.stroke();
        ctx.textAlign = 'center'; ctx.fillStyle = '#fff0c8'; ctx.font = '600 58px "Space Grotesk", sans-serif'; ctx.fillText(title ?? '', w / 2, label ? 82 : 100, w - 90);
        if (label) { ctx.fillStyle = '#e7d3a0'; ctx.font = '34px "Space Grotesk", sans-serif'; ctx.fillText(label, w / 2, 130, w - 90); }
    });
}

export const GEOMETRY = Object.freeze({ shard: shardGeometry, orb: orbGeometry, lantern: hangingLanternGeometry, springStem: springStemGeometry, springCap: springCapGeometry, checkpointPost: checkpointPostGeometry, archRing: archRingGeometry, thorn: thornGeometry, badge: badgeGeometry, frame: frameGeometry });
/**
 * @param {string} key
 * @param {() => THREE.BufferGeometry} make
 */
const sharedGeometry = (key, make) => shared('geometry', key, make);

// ---- Pickups ----
const AXIS_Y = new THREE.Vector3(0, 1, 0); const AXIS_Z = new THREE.Vector3(0, 0, 1);
const tmpMatrix = new THREE.Matrix4(); const tmpPosition = new THREE.Vector3(); const tmpQuaternion = new THREE.Quaternion(); const tmpScale = new THREE.Vector3(); const tmpQuaternion2 = new THREE.Quaternion();

/**
 * @param {THREE.BufferGeometry} geometry
 * @param {THREE.Material} material
 * @param {number} count
 * @param {number} [order]
 */
function instanced(geometry, material, count, order = 0) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.renderOrder = order;
    return mesh;
}

/**
 * @param {Pickup[]} [pickups]
 */
export function createPickups(pickups = []) {
    const root = new THREE.Group(); root.name = 'Props3D.pickups';
    let reduced = false; let first = true;
    /** @type {PickupEntry[]} */
    let shards = [];
    /** @type {PickupEntry[]} */
    let orbs = [];
    /** @type {Partial<Record<'shards' | 'orbs' | 'motes' | 'halos' | 'sparks', THREE.InstancedMesh>>} */
    let meshes = {};
    /** @type {THREE.InstancedMesh[]} */
    let list = [];
    const own = () => { for (const mesh of list) { root.remove(mesh); mesh.dispose(); } meshes = {}; list = []; };
    /**
     * @param {Pickup} pickup
     * @param {number} index
     * @returns {PickupEntry}
     */
    const entry = (pickup, index) => ({ pickup, phase: hashSeed(pickup.id ?? `${pickup.x}/${pickup.y}/${index}`) % 1000 / 1000 * TAU, goneAt: null });
    /** @param {Pickup[]} source */
    const build = source => {
        own(); first = true;
        shards = []; orbs = [];
        source.forEach((pickup, index) => (pickup.kind === 'memory' ? orbs : shards).push(entry(pickup, index)));
        const total = shards.length + orbs.length;
        const gem = shared('material', 'gem', () => glowMaterial({ roughness: 0.34, emissiveIntensity: 1.5 }));
        const seed = shared('material', 'seed', () => glowMaterial({ roughness: 0.3, emissiveIntensity: 1.5 }));
        const moteMaterial = shared('material', 'mote', () => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(1.3, 2.3, 1.7) }));
        if (shards.length) meshes.shards = instanced(sharedGeometry('shard', shardGeometry), gem, shards.length);
        if (orbs.length) { meshes.orbs = instanced(sharedGeometry('orb', orbGeometry), seed, orbs.length); meshes.motes = instanced(sharedGeometry('mote', () => new THREE.IcosahedronGeometry(0.045, 1)), moteMaterial, orbs.length * 3); }
        if (total) {
            const halos = meshes.halos = instanced(unitPlane(), shared('material', 'halo', () => new THREE.MeshBasicMaterial({ map: softTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })), total, 1);
            meshes.sparks = instanced(unitPlane(), sparkleMaterial(), total, 2);
            const color = new THREE.Color();
            shards.forEach((_, index) => halos.setColorAt(index, color.setRGB(0.9, 0.5, 0.1)));
            orbs.forEach((_, index) => halos.setColorAt(shards.length + index, color.setRGB(0.22, 0.7, 0.55)));
            if (halos.instanceColor) halos.instanceColor.needsUpdate = true;
        }
        list = Object.values(meshes);
        for (const mesh of list) root.add(mesh);
    };
    build(pickups);
    /**
     * @param {PickupEntry} item
     * @param {number} time
     */
    const pop = (item, time) => {
        if (!item.pickup.collected) { item.goneAt = null; return 1; }
        if (item.goneAt === null) item.goneAt = first ? -Infinity : time;
        return pickupPop(time - item.goneAt);
    };
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        // Replace the pickup list (e.g. when an endless course appends chunks).
        /** @param {Pickup[] | null | undefined} next */
        setPickups(next) { build(next ?? []); },
        /**
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(state, dt) {
            const time = state?.time ?? 0; const calm = state?.reduced ?? reduced;
            const { shards: shardMesh, orbs: orbMesh, motes, halos, sparks } = meshes;
            if (shardMesh && halos && sparks) for (let index = 0; index < shards.length; index++) {
                const item = shards[index]; const p = item.pickup; const s = pop(item, time);
                const bob = calm ? 0 : Math.sin(time * 2.2 + item.phase) * 0.06;
                tmpPosition.set(p.x, p.y + bob, PROP_Z.pickup); tmpQuaternion.setFromAxisAngle(AXIS_Y, calm ? 0.5 + item.phase * 0.08 : time * 1.7 + item.phase); tmpScale.setScalar(s);
                shardMesh.setMatrixAt(index, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
                tmpQuaternion.identity(); tmpScale.setScalar(s * (calm ? 0.95 : 0.9 + Math.sin(time * 3 + item.phase) * 0.08) * 0.95);
                tmpPosition.set(p.x, p.y + bob, PROP_Z.pickup - 0.15); halos.setMatrixAt(index, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
                const twinkle = calm ? 0.3 : Math.max(0, Math.sin(time * 2.4 + item.phase * 3)) ** 12;
                tmpQuaternion.setFromAxisAngle(AXIS_Z, calm ? 0.2 : time * 0.8 + item.phase); tmpScale.setScalar(s * (0.06 + twinkle * 0.42));
                tmpPosition.set(p.x + 0.09, p.y + bob + 0.13, PROP_Z.pickup + 0.25); sparks.setMatrixAt(index, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
            }
            if (orbMesh && motes && halos && sparks) for (let index = 0; index < orbs.length; index++) {
                const item = orbs[index]; const p = item.pickup; const s = pop(item, time); const at = shards.length + index;
                const bob = calm ? 0 : Math.sin(time * 1.8 + item.phase) * 0.08; const pulse = calm ? 0 : Math.sin(time * 2.2 + item.phase);
                tmpPosition.set(p.x, p.y + bob, PROP_Z.pickup); tmpQuaternion.setFromAxisAngle(AXIS_Y, calm ? 0.6 : time * 0.7 + item.phase); tmpScale.setScalar(s * (1 + pulse * 0.025));
                orbMesh.setMatrixAt(index, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
                tmpQuaternion.identity(); tmpScale.setScalar(s * (1.25 + pulse * 0.14)); tmpPosition.z = PROP_Z.pickup - 0.2;
                halos.setMatrixAt(at, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
                tmpQuaternion.setFromAxisAngle(AXIS_Z, calm ? 0 : -time * 0.5); tmpScale.setScalar(s * (0.3 + (calm ? 0.2 : Math.max(0, Math.sin(time * 1.3 + item.phase)) ** 6 * 0.55)));
                tmpPosition.set(p.x - 0.1, p.y + bob + 0.12, PROP_Z.pickup + 0.4); sparks.setMatrixAt(at, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
                for (let mote = 0; mote < 3; mote++) {
                    const angle = (calm ? 0 : time * (1.9 + mote * 0.35)) + item.phase + mote * TAU / 3; const radius = 0.48 + mote * 0.03;
                    tmpPosition.set(p.x + Math.cos(angle) * radius, p.y + bob + Math.sin(angle + mote) * 0.17 + (mote - 1) * 0.1, PROP_Z.pickup + Math.sin(angle) * radius * 0.7);
                    tmpQuaternion2.identity(); tmpScale.setScalar(s * (0.85 + Math.sin(angle * 2) * 0.2));
                    motes.setMatrixAt(index * 3 + mote, tmpMatrix.compose(tmpPosition, tmpQuaternion2, tmpScale));
                }
            }
            first = false;
            for (let index = 0; index < list.length; index++) list[index].instanceMatrix.needsUpdate = true;
        },
        dispose() { own(); root.clear(); }
    };
}

// ---- Spring ----
/**
 * @param {SpringData} spring
 */
export function createSpring(spring) {
    const scale = clamp((spring.w ?? 1.6) / 1.6, 0.5, 2); let reduced = false; const pose = { y: 1, xz: 1 };
    const root = new THREE.Group(); root.name = 'Props3D.spring'; root.position.set(spring.x, spring.y, PROP_Z.spring);
    const stem = new THREE.Mesh(sharedGeometry('springStem', springStemGeometry), matte());
    const cap = new THREE.Mesh(sharedGeometry('springCap', springCapGeometry), shared('material', 'gloss', () => glowMaterial({ roughness: 0.42, emissiveIntensity: 0.7 })));
    stem.scale.set(scale, 1, scale); cap.position.y = CAP.rest; cap.scale.set(scale, 1, scale);
    root.add(stem, cap);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        /**
         * @param {(PropArgs & Partial<SpringData>) | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt) {
            const data = args && 'x' in args ? args : spring; const time = state?.time ?? 0; const calm = isReduced(args, state, reduced);
            springSquash(time - (data.at ?? -9), calm, pose); const breathe = calm ? 1 : 1 + Math.sin(time * 2 + spring.x) * 0.012;
            cap.scale.set(scale * pose.xz, pose.y * breathe, scale * pose.xz);
        },
        dispose() { root.clear(); }
    };
}

// ---- Checkpoint ----
const CLOTH = Object.freeze({ length: 1.3, height: 0.8, nx: 10, ny: 4 });
/** @returns {ClothData} */
function clothGeometry() {
    const { length, height, nx, ny } = CLOTH; const count = (nx + 1) * (ny + 1);
    const base = new Float32Array(count * 2); const positions = new Float32Array(count * 3); const uvs = new Float32Array(count * 2);
    /** @type {number[]} */
    const index = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i; const u = i / nx; const v = j / ny - 0.5; const taper = height * (1 - 0.5 * u ** 1.5);
        base[k * 2] = length * u - 0.2 * length * Math.max(0, 1 - Math.abs(v) * 2) * u ** 5; base[k * 2 + 1] = v * taper;
        uvs[k * 2] = u; uvs[k * 2 + 1] = j / ny;
        if (i < nx && j < ny) { const a = k; const b = k + 1; const c = k + nx + 1; const d = c + 1; index.push(a, c, b, b, c, d); }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3)); geometry.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(0.42), 1));
    geometry.setIndex(index);
    return { geometry, base };
}

// Pennant pose: `act` 0 = limp and hanging, 1 = streaming forward and rippling.
/**
 * @param {ClothData} cloth
 * @param {number} act
 * @param {number} time
 * @param {boolean} calm
 */
export function poseCloth(cloth, act, time, calm) {
    const { length, nx, ny } = CLOTH; const position = cloth.geometry.attributes.position; const amp = calm ? 0 : 0.3 + act * 0.7;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i; const x = cloth.base[k * 2]; const y = cloth.base[k * 2 + 1]; const u = x / length;
        const phase = u * 4.4 - time * (3 + act * 2.4); const ripple = Math.sin(phase) * amp * u ** 1.15;
        position.setXYZ(k, x * (1 - Math.abs(ripple) * 0.04), y + Math.sin(phase + 0.8) * 0.07 * amp * u, ripple * 0.17);
    }
    position.needsUpdate = true; cloth.geometry.computeVertexNormals();
}

const FLAG_OFF = new THREE.Color('#7f9f7a'); const FLAG_ON = new THREE.Color('#ffcf55');
/**
 * @param {CheckpointData} cp
 */
export function createCheckpoint(cp) {
    let reduced = false; let lastTime = 0;
    /** @type {number | null} */
    let act = null;
    const root = new THREE.Group(); root.name = 'Props3D.checkpoint'; root.position.set(cp.x, cp.y, PROP_Z.checkpoint);
    const postMaterial = glowMaterial({ roughness: 0.72, emissiveIntensity: 0.08 });
    const post = new THREE.Mesh(sharedGeometry('checkpointPost', checkpointPostGeometry), postMaterial); post.castShadow = true; post.receiveShadow = true;
    const cloth = clothGeometry(); poseCloth(cloth, 0, 0, true);
    const flagMaterial = glowMaterial({ roughness: 0.82, side: THREE.DoubleSide, map: bannerTexture(), color: FLAG_OFF, emissiveIntensity: 0 });
    const flag = new THREE.Mesh(cloth.geometry, flagMaterial); flag.position.set(0.15, 2.0, 0); flag.frustumCulled = false; flag.castShadow = true;
    const halo = new THREE.Mesh(unitPlane(), shared('material', 'warm-halo', () => sunSprite('#ffc45e', 0.6))); halo.position.set(0, 2.82, 0.3); halo.scale.setScalar(0.001); halo.visible = false;
    root.add(post, flag, halo);
    /**
     * @param {number} value
     * @param {number} time
     * @param {boolean} calm
     */
    const apply = (value, time, calm) => {
        flag.rotation.z = -(1 - value) * 1.15; flagMaterial.color.lerpColors(FLAG_OFF, FLAG_ON, value); flagMaterial.emissiveIntensity = value * 0.85;
        postMaterial.emissiveIntensity = 0.08 + value * (2.1 + (calm ? 0 : Math.sin(time * 7 + cp.x) * 0.18));
        halo.visible = value > 0.01; halo.scale.setScalar(Math.max(0.001, value * (2.5 + (calm ? 0 : Math.sin(time * 5 + cp.x) * 0.12))));
        poseCloth(cloth, value, time, calm);
    };
    apply(0, 0, true);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        /**
         * @param {(PropArgs & { x?: number }) | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt = 0) {
            const time = state?.time ?? 0; const calm = isReduced(args, state, reduced); const target = (args?.x ?? cp.x) <= (state?.checkpoint?.x ?? -Infinity) ? 1 : 0;
            act = act === null || calm ? target : act + (target - act) * (1 - Math.exp(-Math.max(0, dt) * 5));
            if (Math.abs(target - act) < 0.003) act = target;
            if (calm && lastTime === time && act === target && (target === 0 || target === 1)) return;
            lastTime = time; apply(act, time, calm);
        },
        dispose() { root.clear(); cloth.geometry.dispose(); flagMaterial.dispose(); postMaterial.dispose(); }
    };
}

// ---- Goal arch ----
const VEIL_VERT = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const VEIL_FRAG = `uniform float uTime; uniform float uOpacity; varying vec2 vUv;
void main() {
    vec2 p = vec2((vUv.x - 0.5) * 3.0, vUv.y * 3.6);
    float d = p.y > 2.1 ? 1.5 - length(vec2(p.x, p.y - 2.1)) : 1.5 - abs(p.x);
    float rim = 1.0 - smoothstep(0.0, 0.55, d);
    float haze = smoothstep(0.0, 1.3, d);
    float shimmer = 0.5 + 0.5 * sin(p.x * 3.2 + sin(p.y * 1.4 - uTime * 0.8) * 1.4 + uTime * 0.6);
    float alpha = (rim * 0.8 + haze * 0.07 * (0.2 + 0.8 * shimmer * shimmer)) * smoothstep(0.0, 0.6, p.y) * step(0.0, d);
    vec3 color = mix(vec3(1.0, 0.62, 0.2), vec3(1.0, 0.86, 0.45), shimmer);
    gl_FragColor = vec4(color * 1.3, alpha * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;
const ARCH_SPARKS = Object.freeze(Array.from({ length: 14 }, (_, index) => {
    const random = createRandom(7000 + index); const angle = (index + random() * 0.6) / 14 * Math.PI * 1.6 - Math.PI * 0.3;
    const radius = 1.2 + random() * 0.95; const onPillar = index % 4 === 0;
    return { x: onPillar ? (index % 8 === 0 ? -1 : 1) * (1.5 + random() * 0.8) : Math.cos(angle) * radius, y: onPillar ? 0.4 + random() * 1.7 : ARCH.spring + Math.sin(angle) * radius * 0.95, z: 0.5 + random() * 0.4, phase: random() * TAU, size: 0.2 + random() * 0.22 };
}));
/**
 * @param {number} x
 * @param {number} [y]
 */
export function createArch(x, y = 0) {
    let reduced = false;
    /** @type {THREE.Group[]} */
    const hangs = [];
    const root = new THREE.Group(); root.name = 'Props3D.arch'; root.position.set(x, y, PROP_Z.arch);
    const ring = new THREE.Mesh(sharedGeometry('archRing', archRingGeometry), shared('material', 'arch-stone', () => glowMaterial({ roughness: 0.6, emissiveIntensity: 1.4 }))); ring.castShadow = true; ring.receiveShadow = true;
    root.add(ring);
    const lanternMaterial = shared('material', 'arch-lantern', () => glowMaterial({ roughness: 0.5, emissiveIntensity: 2.1 }));
    for (const side of [-1, 1]) {
        const pivot = new THREE.Group(); pivot.position.set(side * 0.9, ARCH.spring + Math.sqrt(ARCH.half ** 2 - 0.81), 0.12);
        pivot.add(new THREE.Mesh(sharedGeometry('lantern', hangingLanternGeometry), lanternMaterial)); root.add(pivot); hangs.push(pivot);
    }
    const haloMaterial = sunSprite('#ffbf5a', 0.36);
    const halo = new THREE.Mesh(unitPlane(), haloMaterial); halo.position.set(0, 2.5, -0.7); halo.scale.set(9.5, 8.2, 1);
    const veilMaterial = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.32 } }, vertexShader: VEIL_VERT, fragmentShader: VEIL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const veil = new THREE.Mesh(unitPlane(), veilMaterial); veil.position.set(0, 1.8, 0.02); veil.scale.set(3, 3.6, 1);
    const sparks = instanced(unitPlane(), sparkleMaterial(), ARCH_SPARKS.length, 2); sparks.position.z = 0;
    root.add(halo, veil, sparks);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        /**
         * @param {PropArgs | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt) {
            const time = state?.time ?? 0; const calm = isReduced(args, state, reduced);
            haloMaterial.opacity = calm ? 0.36 : 0.36 + Math.sin(time * 1.3) * 0.05 + Math.sin(time * 3.1 + 1) * 0.02;
            veilMaterial.uniforms.uTime.value = calm ? 2.3 : time; veilMaterial.uniforms.uOpacity.value = calm ? 0.32 : 0.32 + Math.sin(time * 1.1) * 0.05;
            for (let index = 0; index < hangs.length; index++) hangs[index].rotation.z = calm ? 0 : Math.sin(time * 1.2 + index * 1.7) * 0.045;
            for (let index = 0; index < ARCH_SPARKS.length; index++) {
                const spark = ARCH_SPARKS[index]; const twinkle = calm ? 0.25 : Math.max(0, Math.sin(time * 1.6 + spark.phase * 2)) ** 8;
                tmpQuaternion.setFromAxisAngle(AXIS_Z, calm ? 0 : spark.phase + time * 0.3); tmpScale.setScalar(spark.size * (0.15 + twinkle * 0.95)); tmpPosition.set(spark.x, spark.y, spark.z);
                sparks.setMatrixAt(index, tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale));
            }
            sparks.instanceMatrix.needsUpdate = true;
        },
        dispose() { root.clear(); sparks.dispose(); haloMaterial.dispose(); veilMaterial.dispose(); }
    };
}

// ---- Thorns ----
/**
 * @param {Hazard} hazard
 */
export function createThorns(hazard) {
    let reduced = false; const layout = thornLayout(hazard);
    const geometry = thornGeometry(layout);
    const material = shared('material', 'thorn', () => glowMaterial({ roughness: 0.32, emissiveIntensity: 1.25 }));
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(hazard.x, hazard.y, PROP_Z.thorns);
    const root = new THREE.Group(); root.name = 'Props3D.thorns'; root.add(mesh);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        // The tip glow is shared by every thorn cluster: one slow pulse, constant under reduced motion.
        /**
         * @param {PropArgs | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt) { material.emissiveIntensity = isReduced(args, state, reduced) ? 1.25 : 1.25 + Math.sin((state?.time ?? 0) * 3.2) * 0.3; },
        dispose() { root.clear(); geometry.dispose(); }
    };
}

// ---- Updraft ----
const DRAFT_RIBBON_VERT = `uniform float uTime; uniform float uHeight; uniform float uMotion;
attribute vec4 aRibbon; attribute float aWidth;
varying vec2 vUv; varying float vPhase; varying float vSpeed; varying float vTwist;
void main() {
    float t = uTime * aRibbon.z;
    float sway = (sin(position.y * 0.9 + t * 1.6 + aRibbon.y * 6.2831) + sin(position.y * 2.3 - t * 1.1 + aRibbon.y * 17.0) * 0.35) * aRibbon.w * uMotion;
    float twist = 0.45 + 0.55 * abs(cos(position.y * 1.1 + t * 0.9 * uMotion + aRibbon.y * 6.2831));
    vec3 p = position; p.x += sway + aRibbon.x * aWidth * twist;
    vUv = vec2(aRibbon.x, position.y / uHeight); vPhase = aRibbon.y; vSpeed = aRibbon.z; vTwist = twist;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const DRAFT_RIBBON_FRAG = `uniform float uTime; uniform float uOpacity; uniform vec3 uA; uniform vec3 uB;
varying vec2 vUv; varying float vPhase; varying float vSpeed; varying float vTwist;
void main() {
    float body = smoothstep(0.0, 0.75, 1.0 - abs(vUv.x));
    float d = fract(vUv.y * 2.4 - uTime * 0.2 * vSpeed + vPhase);
    float streak = pow(smoothstep(0.0, 0.9, d), 1.6) * (1.0 - smoothstep(0.9, 1.0, d));
    float fade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.76, 1.0, vUv.y));
    float alpha = body * (0.22 + 0.78 * streak) * fade * vTwist;
    vec3 color = mix(uA, uB, clamp(vUv.y * 0.7 + streak * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(color * 1.8, alpha * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;
const DRAFT_MOTE_VERT = `uniform float uTime; uniform float uHeight; uniform float uMotion;
attribute vec2 aCorner; attribute vec4 aMote;
varying vec2 vCorner; varying float vFade; varying float vMix;
void main() {
    float v = fract(aMote.x + uTime * aMote.y / uHeight);
    vec3 p = position; p.y = v * uHeight;
    p.x += (sin(v * 9.0 + aMote.x * 31.0) * 0.3 + sin(uTime * 1.7 + aMote.x * 50.0) * 0.07) * uMotion;
    float size = aMote.z * smoothstep(0.0, 0.1, v) * (1.0 - smoothstep(0.8, 1.0, v));
    float angle = aMote.w + (v * 5.0 + uTime * 0.7) * uMotion;
    vec2 c = aCorner * size; float s = sin(angle); float k = cos(angle);
    p.xy += vec2(c.x * k - c.y * s, c.x * s + c.y * k);
    vCorner = aCorner; vFade = smoothstep(0.0, 0.1, v) * (1.0 - smoothstep(0.8, 1.0, v)); vMix = v;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const DRAFT_MOTE_FRAG = `uniform float uOpacity; uniform vec3 uA; uniform vec3 uB;
varying vec2 vCorner; varying float vFade; varying float vMix;
void main() {
    float width = 0.5 * (1.0 - pow(abs(vCorner.y), 1.7));
    float leaf = 1.0 - smoothstep(width * 0.55, width, abs(vCorner.x));
    float vein = 1.0 - smoothstep(0.0, 0.18, abs(vCorner.x));
    float alpha = leaf * (0.65 + 0.35 * vein) * vFade;
    gl_FragColor = vec4(mix(uA, uB, vMix) * 1.9, alpha * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`;

/**
 * @param {number} w
 * @param {number} h
 * @param {number} seed
 */
function draftGeometries(w, h, seed) {
    const random = createRandom(seed);
    const ribbons = clamp(Math.round(w * 2.4), 4, 12); const segments = Math.max(10, Math.ceil(h * 3.2));
    /** @type {number[]} */
    const positions = [];
    /** @type {number[]} */
    const ribbon = [];
    /** @type {number[]} */
    const widths = [];
    /** @type {number[]} */
    const index = [];
    for (let lane = 0; lane < ribbons; lane++) {
        const x = ((lane + 0.5) / ribbons - 0.5) * w * 0.9; const z = (random() - 0.5) * 0.9; const phase = random(); const speed = 0.7 + random() * 0.7; const amp = 0.1 + random() * 0.16; const width = 0.09 + random() * 0.09;
        const start = positions.length / 3;
        for (let step = 0; step <= segments; step++) for (const side of [-1, 1]) { positions.push(x, step / segments * h, z); ribbon.push(side, phase, speed, amp); widths.push(width); }
        for (let step = 0; step < segments; step++) { const a = start + step * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const ribbonGeometry = new THREE.BufferGeometry();
    ribbonGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); ribbonGeometry.setAttribute('aRibbon', new THREE.Float32BufferAttribute(ribbon, 4)); ribbonGeometry.setAttribute('aWidth', new THREE.Float32BufferAttribute(widths, 1)); ribbonGeometry.setIndex(index);
    const motes = clamp(Math.round(w * h * 0.9), 10, 44);
    /** @type {number[]} */
    const corner = [];
    /** @type {number[]} */
    const mote = [];
    /** @type {number[]} */
    const centre = [];
    /** @type {number[]} */
    const moteIndex = [];
    for (let item = 0; item < motes; item++) {
        const x = (random() - 0.5) * w * 0.92; const z = (random() - 0.5) * 1.0; const data = [random(), 1.1 + random() * 1.3, 0.14 + random() * 0.1, random() * TAU];
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { centre.push(x, 0, z); corner.push(cx, cy); mote.push(...data); }
        const a = item * 4; moteIndex.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
    const moteGeometry = new THREE.BufferGeometry();
    moteGeometry.setAttribute('position', new THREE.Float32BufferAttribute(centre, 3)); moteGeometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2)); moteGeometry.setAttribute('aMote', new THREE.Float32BufferAttribute(mote, 4)); moteGeometry.setIndex(moteIndex);
    for (const geometry of [ribbonGeometry, moteGeometry]) { geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-w / 2 - 1, -0.5, -1), new THREE.Vector3(w / 2 + 1, h + 0.5, 1)); geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, h / 2, 0), Math.hypot(w, h) / 2 + 1); }
    return { ribbonGeometry, moteGeometry };
}

/**
 * @param {UpdraftData} draft
 */
export function createUpdraft(draft) {
    let reduced = false;
    const root = new THREE.Group(); root.name = 'Props3D.updraft'; root.position.set(draft.x + draft.w / 2, draft.y, PROP_Z.updraft);
    const { ribbonGeometry, moteGeometry } = draftGeometries(draft.w, draft.h, hashSeed(draft.id ?? draft.x));
    const uniforms = () => ({ uTime: { value: 0 }, uMotion: { value: 1 }, uHeight: { value: draft.h }, uOpacity: { value: 0.75 }, uA: { value: new THREE.Color('#5fe0c6') }, uB: { value: new THREE.Color('#fff0a6') } });
    /**
     * @param {string} vertexShader
     * @param {string} fragmentShader
     */
    const make = (vertexShader, fragmentShader) => new THREE.ShaderMaterial({ uniforms: uniforms(), vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const ribbonMaterial = make(DRAFT_RIBBON_VERT, DRAFT_RIBBON_FRAG); const moteMaterial = make(DRAFT_MOTE_VERT, DRAFT_MOTE_FRAG); moteMaterial.uniforms.uOpacity.value = 0.95;
    const ribbons = new THREE.Mesh(ribbonGeometry, ribbonMaterial); const motes = new THREE.Mesh(moteGeometry, moteMaterial); motes.renderOrder = 1;
    const haze = new THREE.Mesh(unitPlane(), shared('material', 'draft-haze', () => new THREE.MeshBasicMaterial({ map: columnTexture(), color: new THREE.Color().setRGB(0.2, 0.75, 0.62), opacity: 0.4, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
    haze.scale.set(draft.w * 1.25, draft.h, 1); haze.position.set(0, draft.h / 2, -0.2); haze.renderOrder = -1;
    root.add(haze, ribbons, motes);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        /**
         * @param {PropArgs | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt) {
            const calm = isReduced(args, state, reduced); const time = calm ? 3.7 : (state?.time ?? 0);
            ribbonMaterial.uniforms.uTime.value = moteMaterial.uniforms.uTime.value = time; ribbonMaterial.uniforms.uMotion.value = moteMaterial.uniforms.uMotion.value = calm ? 0 : 1;
            ribbonMaterial.uniforms.uOpacity.value = calm ? 0.7 : 0.7 + Math.sin(time * 2 + draft.x) * 0.08;
        },
        dispose() { root.clear(); ribbonGeometry.dispose(); moteGeometry.dispose(); ribbonMaterial.dispose(); moteMaterial.dispose(); }
    };
}

// ---- Alert badge ----
export function createAlertBadge() {
    let reduced = false; let appear = 0; let last = -Infinity;
    const root = new THREE.Group(); root.name = 'Props3D.badge'; root.visible = false;
    const mesh = new THREE.Mesh(sharedGeometry('badge', badgeGeometry), shared('material', 'badge', () => glowMaterial({ roughness: 0.42, emissiveIntensity: 1.3 }))); root.add(mesh);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        // args = { x, y, z? }: the badge centre. Calling update without a finite x hides it.
        /**
         * @param {(PropArgs & { x: number, y: number, z?: number }) | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt = 0.016) {
            if (!args || !Number.isFinite(args.x) || !Number.isFinite(args.y)) { root.visible = false; return; }
            const time = state?.time ?? 0; const calm = isReduced(args, state, reduced);
            if (!root.visible || time - last > 0.25 || time < last) appear = 0;
            root.visible = true; last = time; appear = Math.min(1, appear + Math.max(0, dt) * 7);
            root.position.set(args.x, args.y + (calm ? 0 : Math.sin(time * 9) * 0.07), args.z ?? PROP_Z.badge);
            root.rotation.z = calm ? 0 : Math.sin(time * 12) * 0.08; root.scale.setScalar(Math.max(0.001, calm ? Math.min(1, appear * 4) : easeOutBack(appear)));
        },
        dispose() { root.clear(); }
    };
}

// ---- Hub painting frame ----
/**
 * @param {PortalData} portal
 */
export function createPortalFrame(portal) {
    const w = portal.w ?? 4.5; const h = portal.h ?? 4.65; let reduced = false; let target = 0; let current = 0;
    const floorY = -(portal.y + h / 2 - (portal.floor ?? 0)); const reach = w / 2 + 1.45;
    const root = new THREE.Group(); root.name = 'Props3D.portal'; root.position.set(portal.x, portal.y + h / 2, PROP_Z.portal);
    const frameMaterial = glowMaterial({ roughness: 0.56, metalness: 0.1, emissiveIntensity: 1.2 });
    const frame = new THREE.Mesh(sharedGeometry(`frame/${w}/${h}/${floorY.toFixed(2)}`, () => frameGeometry(w, h, floorY, 0.7 - FRAME.backZ)), frameMaterial); frame.position.z = FRAME.backZ; frame.castShadow = true; frame.receiveShadow = true;
    const paintMaterial = new THREE.MeshStandardMaterial({ color: '#2f4141', roughness: 0.9, metalness: 0, emissive: '#000000', emissiveIntensity: 0.45 });
    const painting = new THREE.Mesh(unitPlane(), paintMaterial); painting.scale.set(w, h, 1); painting.position.z = FRAME.paintZ; painting.receiveShadow = true;
    const haloMaterial = new THREE.MeshBasicMaterial({ map: shared('texture', `halo/${w}/${h}/${floorY.toFixed(2)}`, () => haloTexture(w, h, floorY, 0, reach)), color: '#ffc972', transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const halo = new THREE.Mesh(unitPlane(), haloMaterial); halo.scale.set(w + 3.6 + reach * 2 + 1.4, h + 4.8, 1); halo.position.z = FRAME.backZ - 0.4;
    root.add(halo, painting, frame);
    /** @type {THREE.CanvasTexture | null} */
    let plaqueMap = null;
    /** @type {THREE.MeshBasicMaterial | null} */
    let plaqueMaterial = null;
    if (portal.plaque !== false && (portal.title || portal.label)) {
        plaqueMap = plaqueTexture(portal.title, portal.label);
        plaqueMaterial = new THREE.MeshBasicMaterial({ map: plaqueMap, transparent: true, toneMapped: false });
        const plaque = new THREE.Mesh(unitPlane(), plaqueMaterial); plaque.scale.set(4.4, 4.4 * 168 / 1024, 1); plaque.position.set(0, -h / 2 - 0.38, FRAME.backZ + FRAME.depth + 0.05); root.add(plaque);
    }
    /**
     * @param {number} value
     * @param {number} time
     * @param {boolean} calm
     */
    const apply = (value, time, calm) => {
        const flicker = calm ? 0 : Math.sin(time * 5.1 + portal.x) * 0.1 + Math.sin(time * 8.7) * 0.05;
        frameMaterial.emissiveIntensity = 1.2 + value * 1.2 + flicker; paintMaterial.emissiveIntensity = 0.42 + value * 0.5;
        haloMaterial.opacity = 0.3 + value * 0.62 + (calm ? 0 : Math.sin(time * 1.8 + portal.x) * (0.03 + value * 0.05));
    };
    apply(0, 0, true);
    return {
        root,
        /** @param {unknown} value */
        setReduced(value) { reduced = !!value; },
        /** @param {THREE.Texture | null | undefined} texture */
        setPainting(texture) {
            paintMaterial.map = texture ?? null; paintMaterial.emissiveMap = texture ?? null;
            paintMaterial.color.set(texture ? '#d8d8d8' : '#2f4141'); paintMaterial.emissive.set(texture ? '#ffffff' : '#000000'); paintMaterial.needsUpdate = true;
        },
        /** @param {unknown} amount */
        setHighlight(amount) { target = clamp(Number(amount) || 0, 0, 1); },
        /**
         * @param {PropArgs | null | undefined} args
         * @param {PropState | null | undefined} state
         * @param {number} [dt]
         */
        update(args, state, dt = 0) {
            const calm = isReduced(args, state, reduced);
            current = calm ? target : current + (target - current) * (1 - Math.exp(-Math.max(0, dt) * 8));
            apply(current, state?.time ?? 0, calm);
        },
        dispose() { root.clear(); frameMaterial.dispose(); paintMaterial.dispose(); haloMaterial.dispose(); plaqueMaterial?.dispose(); plaqueMap?.dispose(); }
    };
}
