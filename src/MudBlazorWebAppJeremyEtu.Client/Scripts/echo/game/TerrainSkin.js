// @ts-check
// Soft hills drawn over the collision rectangles of the ground platforms.
// Collision stays a stack of rectangles; the picture is one continuous organic skin per run:
// steps of <= STEP_SMOOTH metres melt into a ramp, taller steps get rounded corners, run ends
// curve down into a hill flank that fades into the mist. Original Horizons look: warm earth,
// lime grass lip that overhangs, blades and flowers standing on the walking line.
import * as THREE from 'three';

/**
 * @typedef {Object} SkinPlatform
 * @property {string} kind
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {number} h
 * @property {unknown} [motion]
 * @property {unknown} [crumble]
 * @property {unknown} [oneWay]
 */
/** @typedef {{ x: number, y: number, s: number }} ContourPoint */
/** @typedef {{ d: number, c: number[] }} RibbonRow */

export const STEP_SMOOTH = 0.5;
const JOIN_GAP = 0.12;
const SPACING = 0.45;

/** @param {number} a @param {number} [b] */
const hash = (a, b = 0) => { let v = Math.imul((a * 73856093) ^ (b * 19349663) ^ 0x9e3779b9, 2246822519); v ^= v >>> 13; v = Math.imul(v, 3266489917); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
/** @param {number} t */
const smooth = t => t * t * (3 - 2 * t);

// Static ground rectangles, in x order, grouped when they touch. Moving/crumbling/one-way ones are not hills.
/**
 * @param {SkinPlatform[]} platforms
 * @returns {SkinPlatform[][]}
 */
export function groundRuns(platforms) {
    const list = platforms.filter(p => p.kind === 'ground' && !p.motion && !p.crumble && !p.oneWay).sort((a, b) => a.x - b.x);
    /** @type {SkinPlatform[][]} */
    const runs = [];
    for (const platform of list) {
        const run = runs[runs.length - 1]; const last = run?.[run.length - 1];
        if (last && platform.x - (last.x + last.w) <= JOIN_GAP) run.push(platform); else runs.push([platform]);
    }
    return runs;
}

/** @param {SkinPlatform} p */
const topOf = p => p.y + p.h;

// Walking contour of a run: [{x, y, s}] where s in 0..1 marks the rounded outer end (hill flank).
/**
 * @param {SkinPlatform[]} run
 * @returns {ContourPoint[]}
 */
export function runContour(run) {
    /** @type {ContourPoint[]} */
    const raw = [];
    const first = run[0]; const last = run[run.length - 1];
    const r = Math.min(0.9, first.w / 3);
    raw.push({ x: first.x, y: topOf(first) - r * 0.75, s: 1 }, { x: first.x + r * 0.18, y: topOf(first) - r * 0.28, s: 0.55 }, { x: first.x + r * 0.55, y: topOf(first) - r * 0.06, s: 0.15 }, { x: first.x + r, y: topOf(first), s: 0 });
    for (let index = 0; index < run.length - 1; index++) {
        const a = run[index]; const b = run[index + 1]; const joint = b.x; const ya = topOf(a); const yb = topOf(b); const dy = yb - ya;
        if (Math.abs(dy) < 0.005) continue;
        if (Math.abs(dy) <= STEP_SMOOTH + 1e-6) {
            const half = Math.min(1 + Math.abs(dy) * 1.6, 0.45 * Math.min(a.w, b.w));
            raw.push({ x: joint - half, y: ya, s: 0 });
            for (let k = 1; k < 6; k++) raw.push({ x: joint - half + (half * 2 * k) / 6, y: ya + dy * smooth(k / 6), s: 0 });
            raw.push({ x: joint + half, y: yb, s: 0 });
        } else {
            const c = Math.min(0.45, Math.abs(dy) / 3); const up = dy > 0;
            if (up) raw.push({ x: joint - 0.1, y: ya, s: 0 }, { x: joint, y: yb - c, s: 0 }, { x: joint + c * 0.35, y: yb - c * 0.3, s: 0 }, { x: joint + c, y: yb, s: 0 });
            else raw.push({ x: joint - c, y: ya, s: 0 }, { x: joint - c * 0.35, y: ya - c * 0.3, s: 0 }, { x: joint, y: ya - c, s: 0 }, { x: joint + 0.1, y: yb, s: 0 });
        }
    }
    const end = last.x + last.w; const rr = Math.min(0.9, last.w / 3); const yl = topOf(last);
    raw.push({ x: end - rr, y: yl, s: 0 }, { x: end - rr * 0.55, y: yl - rr * 0.06, s: 0.15 }, { x: end - rr * 0.18, y: yl - rr * 0.28, s: 0.55 }, { x: end, y: yl - rr * 0.75, s: 1 });
    raw.sort((p, q) => p.x - q.x);
    // Densify so the ribbon columns are never wider than SPACING.
    /** @type {ContourPoint[]} */
    const points = [];
    for (let index = 0; index < raw.length; index++) {
        const p = raw[index]; const n = raw[index + 1];
        points.push(p);
        if (!n) break;
        const gap = n.x - p.x; const steps = Math.floor(gap / SPACING);
        for (let k = 1; k <= steps; k++) { const t = k / (steps + 1); points.push({ x: p.x + gap * t, y: p.y + (n.y - p.y) * t, s: 0 }); }
    }
    return points;
}

/** @param {THREE.ColorRepresentation} hex @param {number} [alpha] @param {number} [shade] @returns {number[]} */
const color = (hex, alpha = 1, shade = 1) => { const c = new THREE.Color(hex); return [c.r * shade, c.g * shade, c.b * shade, alpha]; };

// Seamless soft noise: faint rocks, roots and pollen speckles. Low contrast so it never reads as strata.
/** @param {number} [seed] */
function noiseTexture(seed = 7) {
    const size = 256; const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
    const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')); g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, size, size);
    /** @param {number} x @param {number} y @param {(cx: number, cy: number) => void} draw */
    const wrapped = (x, y, draw) => { for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy); };
    for (let i = 0; i < 70; i++) {
        const x = hash(i, seed) * size; const y = hash(i, seed + 1) * size; const r = 6 + hash(i, seed + 2) * 20; const light = hash(i, seed + 3) > 0.5;
        wrapped(x, y, (cx, cy) => { const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r); grad.addColorStop(0, light ? 'rgba(255,255,255,0.0)' : 'rgba(40,20,50,0.38)'); grad.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grad; g.beginPath(); g.ellipse(cx, cy, r * 1.3, r * 0.8, hash(i, seed + 4) * 3, 0, Math.PI * 2); g.fill(); });
    }
    for (let i = 0; i < 26; i++) {
        const x = hash(i, seed + 20) * size; const y = hash(i, seed + 21) * size; const r = 4 + hash(i, seed + 22) * 9;
        wrapped(x, y, (cx, cy) => { g.fillStyle = 'rgba(60,50,60,0.22)'; g.beginPath(); g.ellipse(cx, cy + 1.5, r * 1.1, r * 0.8, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#dcdcdc'; g.beginPath(); g.ellipse(cx, cy, r, r * 0.72, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.ellipse(cx - r * 0.25, cy - r * 0.25, r * 0.45, r * 0.28, 0, 0, Math.PI * 2); g.fill(); });
    }
    g.strokeStyle = 'rgba(30,18,10,0.22)'; g.lineWidth = 2; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) { const x = hash(i, seed + 9) * size; const y = hash(i, seed + 10) * size; wrapped(x, y, (cx, cy) => { g.beginPath(); g.moveTo(cx, cy); g.bezierCurveTo(cx + 30, cy + 10, cx + 50, cy + 40, cx + 70, cy + 38); g.stroke(); }); }
    const texture = new THREE.CanvasTexture(canvas); texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.colorSpace = THREE.SRGBColorSpace; return texture;
}

// Vertex-coloured ribbon: rows(point, index) -> [{d, c}] depths below the contour, hung from the contour points.
/**
 * @param {ContourPoint[]} points
 * @param {(point: ContourPoint, index: number) => RibbonRow[]} rows
 * @param {number} flank
 * @param {number} uvScale
 */
function ribbon(points, rows, flank, uvScale) {
    /** @type {number[]} */ const position = [];
    /** @type {number[]} */ const colors = [];
    /** @type {number[]} */ const uv = [];
    /** @type {number[]} */ const index = []; let columns = 0; let rowCount = 0;
    points.forEach((point, i) => {
        const list = rows(point, i); rowCount = list.length;
        const side = point.x === points[0].x ? 1 : point.x === points[points.length - 1].x ? -1 : 0;
        for (const row of list) {
            const inset = side * point.s * Math.min(flank * row.d, 3.2);
            const x = point.x + inset; const y = point.y - row.d;
            position.push(x, y, 0); colors.push(...row.c); uv.push(x / uvScale, y / uvScale);
        }
        columns++;
    });
    for (let c = 0; c < columns - 1; c++) for (let r = 0; r < rowCount - 1; r++) {
        const a = c * rowCount + r; const b = a + 1; const d = (c + 1) * rowCount + r; const e = d + 1;
        index.push(a, b, d, b, e, d);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
}

/** @type {[number, string, number][]} */
const EARTH_ROWS = [[0, '#6b5420', 1], [0.35, '#b5701f', 1], [1.5, '#92532a', 1], [3.4, '#5c4152', 0.96], [5.6, '#2f4d58', 0.72], [8.5, '#173340', 0]];
const GRASS_PALETTE = ['#b6ee2e', '#8ddb1c', '#d3f24a', '#6cc41a'];
const FLOWERS = ['#ff9bb8', '#ffe066', '#fff4e0', '#ff7a5c', '#c9a6ff'];

// Blades and flowers standing on the contour; `tall` scales them, `seed` varies per layer.
/**
 * @param {ContourPoint[]} points
 * @param {{ seed: number, tall: number, density: number, flowers: boolean }} options
 */
function bladeGeometry(points, { seed, tall, density, flowers }) {
    /** @type {number[]} */ const position = [];
    /** @type {number[]} */ const colors = [];
    /** @param {number} ax @param {number} ay @param {number} bx @param {number} by @param {number} cx @param {number} cy @param {number[]} ca @param {number[]} cb */
    const tri = (ax, ay, bx, by, cx, cy, ca, cb) => { position.push(ax, ay, 0, bx, by, 0, cx, cy, 0); colors.push(...ca, ...ca, ...cb); };
    for (let i = 0; i < points.length - 1; i++) {
        const p = points[i]; const n = points[i + 1]; const len = n.x - p.x;
        const count = Math.max(1, Math.round(len * density));
        for (let k = 0; k < count; k++) {
            const t = (k + hash(i * 7 + k, seed)) / count; const x = p.x + len * t; const y = p.y + (n.y - p.y) * t;
            const flank = Math.max(p.s, n.s); if (flank > 0.7) continue;
            const h = (0.16 + hash(i * 13 + k, seed + 1) * 0.34) * tall; const w = 0.045 + hash(i * 5 + k, seed + 2) * 0.05; const lean = (hash(i * 3 + k, seed + 3) - 0.5) * 0.3 * h * 3;
            const base = GRASS_PALETTE[Math.floor(hash(i * 11 + k, seed + 4) * GRASS_PALETTE.length)];
            tri(x - w, y - 0.04, x + w, y - 0.04, x + lean, y + h, color(base, 1, 0.55), color(base, 1, 1.12));
            if (flowers && hash(i * 17 + k, seed + 5) > 0.94) {
                const fh = h + 0.12; const fx = x + lean * 0.6; const petal = FLOWERS[Math.floor(hash(i + k, seed + 6) * FLOWERS.length)]; const r = 0.07 + hash(k, seed + 7) * 0.04;
                tri(x - 0.012, y - 0.02, x + 0.012, y - 0.02, fx, y + fh, color('#3f8f1c', 1, 0.9), color('#3f8f1c'));
                tri(fx - r, y + fh, fx + r, y + fh, fx, y + fh + r * 1.6, color(petal), color(petal, 1, 1.1));
                tri(fx - r, y + fh, fx + r, y + fh, fx, y + fh - r * 1.2, color(petal, 1, 0.8), color(petal));
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    return geometry;
}

/**
 * @param {SkinPlatform[]} platforms
 * @param {{ z?: number }} [options]
 */
export function createTerrainSkin(platforms, { z = 2.0 } = {}) {
    const runs = groundRuns(platforms); const root = new THREE.Group(); root.name = 'terrain-skin';
    /** @type {THREE.BufferGeometry[]} */ const geometries = []; const noise = noiseTexture();
    const earth = new THREE.MeshBasicMaterial({ map: noise, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
    const flat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    /** @param {THREE.BufferGeometry} geometry @param {THREE.Material} material @param {number} zz @param {number} order */
    const add = (geometry, material, zz, order) => { geometries.push(geometry); const mesh = new THREE.Mesh(geometry, material); mesh.position.z = zz; mesh.renderOrder = order; mesh.frustumCulled = false; root.add(mesh); return mesh; };
    /** @type {Map<SkinPlatform, number>} */
    const owner = new Map();
    runs.forEach((run, runIndex) => {
        const points = runContour(run); for (const platform of run) owner.set(platform, runIndex);
        add(ribbon(points, () => EARTH_ROWS.map(([d, c, a]) => ({ d, c: color(c, a) })), 0.85, 7), earth, z, -22);
        // Grass lip: bright rim, deep contact shade and a scalloped, overhanging lower edge.
        add(ribbon(points, (p, i) => { const drip = 0.22 + hash(i, runIndex + 3) * 0.3 + (i % 3 === 0 ? 0.16 : 0); return [{ d: -0.08, c: color('#c6ee45') }, { d: 0.1, c: color('#82d21e') }, { d: 0.34, c: color('#3f9d12') }, { d: 0.34 + drip, c: color('#1e5a14', 0.0) }]; }, 0.35, 1), flat, z + 0.02, -21);
        add(bladeGeometry(points, { seed: runIndex * 31 + 5, tall: 1.25, density: 3.4, flowers: true }), flat, z - 0.03, -23);
        add(bladeGeometry(points, { seed: runIndex * 31 + 91, tall: 0.55, density: 2.4, flowers: false }), flat, 4.7, 6);
    });
    return {
        runs, owns: /** @param {SkinPlatform} platform */ platform => owner.has(platform), root,
        dispose() { for (const geometry of geometries) geometry.dispose(); earth.dispose(); flat.dispose(); noise.dispose(); }
    };
}
