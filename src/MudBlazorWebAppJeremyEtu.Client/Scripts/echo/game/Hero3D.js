// @ts-check
import * as THREE from 'three';

// Sile in real 3D: a small seed-ceramic messenger built entirely in code. One skeleton drives four
// skinned meshes (cloth, glaze, eyes, glow); every pose is procedural and comes from the sim frame.
// Rig space: +X is forward, +Y up, +Z lateral, origin = centre of the soles.
export const HERO_HEIGHT = 1.8;

/** @typedef {number[]} Vec3 */
/** @typedef {{ p: number[], c: number[], i: number[], si: number[], sw: number[], n: number }} Acc */
/** @typedef {{ name: string, parent: string | null, p: number[] }} SkeletonDef */
/** @typedef {{ c: number[], u: number[], v: number[], d: number[], r: number | number[], col: THREE.Color, bw: number[] }} TubeRing */
/** @typedef {{ n: number, d: Float32Array, v: Float32Array, y: Float32Array, yv: Float32Array, w: Float32Array, zeta: number }} Chain */
/** @typedef {{ e: number, w: number, lunge: number }} PunchEnvelope */
/**
 * Per-frame simulation input; every field is optional and sanitised by readFrame.
 * @typedef {object} HeroFrame
 * @property {boolean} [grounded]
 * @property {number} [vx]
 * @property {number} [vy]
 * @property {number} [facing]
 * @property {number} [wall]
 * @property {boolean} [wallRun]
 * @property {number} [wallDir]
 * @property {boolean} [gliding]
 * @property {boolean} [pounding]
 * @property {number} [attack]
 * @property {string} [attackKind]
 * @property {number} [charge]
 * @property {number} [landing]
 * @property {number} [hurt]
 * @property {number} [time]
 */

const TAU = Math.PI * 2;
const VIEW_YAW = 0.9;          // angle (rad) between the facing direction and the screen plane (3/4 view)
/** @param {number} v @param {number} a @param {number} b */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
/** @param {number} a @param {number} b @param {number} t */
const lerp = (a, b, t) => a + (b - a) * t;
/** @param {number} t */
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
/** @param {number} a */
const wrapPi = a => a - TAU * Math.floor((a + Math.PI) / TAU);
/** @param {number} rate @param {number} dt */
const follow = (rate, dt) => 1 - Math.exp(-rate * dt);

// ---------------------------------------------------------------------------------------------
// Pure helpers (tested without WebGL)
// ---------------------------------------------------------------------------------------------

// Planar two-bone IK. Angles are measured from "straight down", positive = swinging forward (+X).
// bend = +1 puts the middle joint in front (knee), -1 behind (elbow). out = [upper, lowerRelative].
/**
 * @param {number} dx
 * @param {number} dy
 * @param {number} l1
 * @param {number} l2
 * @param {number} bend
 * @param {number[] | Float32Array} out
 */
export function solveTwoBone(dx, dy, l1, l2, bend, out) {
    const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
    const alpha = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const inner = Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    out[0] = Math.atan2(dx, -dy) + bend * alpha;
    out[1] = -bend * (Math.PI - inner);
    return out;
}

// Piecewise smooth keyframe curve: keys = [t0, v0, t1, v1, ...].
/**
 * @param {ArrayLike<number>} keys
 * @param {number} t
 */
export function curve(keys, t) {
    const n = keys.length;
    if (t <= keys[0]) return keys[1];
    for (let i = 2; i < n; i += 2) {
        if (t <= keys[i]) { const t0 = keys[i - 2]; return lerp(keys[i - 1], keys[i + 1], smooth((t - t0) / (keys[i] - t0))); }
    }
    return keys[n - 1];
}

// Punch curves: e = arm extension (-0.65 wound back .. 1 fully extended, > 1 follow-through),
// w = how much the strike pose overrides the base pose, lunge = body travel. t in seconds since the start.
const LIGHT_E = [0, 0, 0.025, -0.3, 0.065, 1, 0.11, 1.12, 0.2, 1, 0.34, 0];
const LIGHT_W = [0, 0, 0.03, 1, 0.24, 1, 0.34, 0];
const LIGHT_L = [0, 0, 0.08, 0.7, 0.2, 0.5, 0.34, 0];
const HEAVY_E = [0, -0.65, 0.015, -0.72, 0.075, 1.25, 0.3, 1.12, 0.52, 0];
const HEAVY_W = [0, 0, 0.05, 1, 0.4, 1, 0.52, 0];
const HEAVY_L = [0, 0, 0.075, 1, 0.3, 0.8, 0.52, 0];
/**
 * @param {string} kind
 * @param {number} t
 * @param {number} lead
 * @param {PunchEnvelope} out
 */
export function punchEnvelope(kind, t, lead, out) {
    const heavy = kind === 'heavy';
    out.e = curve(heavy ? HEAVY_E : LIGHT_E, t);
    // A heavy punch that comes out of a charge is already wound back: it starts at full weight.
    const w = curve(heavy ? HEAVY_W : LIGHT_W, t);
    out.w = heavy && t < 0.4 ? Math.max(clamp(lead, 0, 1), w) : w;
    out.lunge = curve(heavy ? HEAVY_L : LIGHT_L, t);
    return out;
}

// ---------------------------------------------------------------------------------------------
// Geometry builder: everything is skinned to the bones below, painted with vertex colours.
// ---------------------------------------------------------------------------------------------

/** @param {THREE.ColorRepresentation} h */
const hex = h => new THREE.Color(h);
/** @param {THREE.Color} a @param {THREE.Color} b @param {number} t */
const mix = (a, b, t) => a.clone().lerp(b, t);

/** @returns {Acc} */
function newAcc() { return { p: [], c: [], i: [], si: [], sw: [], n: 0 }; }

/**
 * @param {Acc} a
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {THREE.Color} col
 * @param {number[]} bw
 */
function vert(a, x, y, z, col, bw) {
    a.p.push(x, y, z); a.c.push(col.r, col.g, col.b);
    for (let k = 0; k < 4; k++) { a.si.push(bw[k * 2] ?? 0); a.sw.push(bw[k * 2 + 1] ?? 0); }
    return a.n++;
}

/** @param {Acc} a @param {number} i @param {number} j @param {number} k */
function tri(a, i, j, k) {
    const p = a.p;
    const ux = p[j * 3] - p[i * 3], uy = p[j * 3 + 1] - p[i * 3 + 1], uz = p[j * 3 + 2] - p[i * 3 + 2];
    const vx = p[k * 3] - p[i * 3], vy = p[k * 3 + 1] - p[i * 3 + 1], vz = p[k * 3 + 2] - p[i * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-14) return;
    a.i.push(i, j, k);
}

// Connects `rows` consecutive rings of `cols` vertices starting at index `first`.
/** @param {Acc} a @param {number} first @param {number} rows @param {number} cols @param {boolean} wrapCols @param {boolean} wrapRows */
function stitch(a, first, rows, cols, wrapCols, wrapRows) {
    const rowCount = wrapRows ? rows : rows - 1, colCount = wrapCols ? cols : cols - 1;
    for (let r = 0; r < rowCount; r++) for (let c = 0; c < colCount; c++) {
        const r1 = (r + 1) % rows, c1 = (c + 1) % cols;
        const i00 = first + r * cols + c, i01 = first + r * cols + c1, i10 = first + r1 * cols + c, i11 = first + r1 * cols + c1;
        tri(a, i00, i01, i10); tri(a, i01, i11, i10);
    }
}

// Flips the triangles added since `start` when they face inwards (divergence test around `ref`).
/** @param {Acc} a @param {number} start @param {number[]} ref */
function orient(a, start, ref) {
    let flux = 0;
    for (let t = start; t < a.i.length; t += 3) {
        const i = a.i[t] * 3, j = a.i[t + 1] * 3, k = a.i[t + 2] * 3, p = a.p;
        const ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2];
        const vx = p[k] - p[i], vy = p[k + 1] - p[i + 1], vz = p[k + 2] - p[i + 2];
        const cx = (p[i] + p[j] + p[k]) / 3 - ref[0], cy = (p[i + 1] + p[j + 1] + p[k + 1]) / 3 - ref[1], cz = (p[i + 2] + p[j + 2] + p[k + 2]) / 3 - ref[2];
        flux += (uy * vz - uz * vy) * cx + (uz * vx - ux * vz) * cy + (ux * vy - uy * vx) * cz;
    }
    if (flux < 0) for (let t = start; t < a.i.length; t += 3) { const s = a.i[t + 1]; a.i[t + 1] = a.i[t + 2]; a.i[t + 2] = s; }
}

const tmpM = new THREE.Matrix4(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3();

// Ellipsoid centred at c with radii r, optionally rotated (Euler XYZ), rigid or multi-bone weighted.
/**
 * @param {Acc} a
 * @param {{ c: number[], r: number[], rot?: number[], bw: number[], top: THREE.Color, bot?: THREE.Color, seg?: number, rings?: number, tint?: (col: THREE.Color, nx: number, ny: number, nz: number) => void }} options
 */
function ellipsoid(a, { c, r, rot = [0, 0, 0], bw, top, bot = top, seg = 14, rings = 9, tint }) {
    const start = a.i.length, first = a.n;
    tmpM.makeRotationFromEuler(tmpE.set(rot[0], rot[1], rot[2]));
    const rowsCount = rings + 1, maxR = Math.max(r[0], r[1], r[2]);
    for (let i = 0; i <= rings; i++) {
        const th = Math.PI * i / rings, y = Math.cos(th), s = Math.sin(th);
        for (let j = 0; j < seg; j++) {
            const ph = TAU * j / seg;
            tmpV.set(r[0] * s * Math.cos(ph), r[1] * y, r[2] * s * Math.sin(ph)).applyMatrix4(tmpM);
            const col = mix(bot, top, clamp(0.5 + 0.5 * tmpV.y / maxR, 0, 1));
            if (tint) tint(col, tmpV.x / maxR, tmpV.y / maxR, tmpV.z / maxR);
            vert(a, c[0] + tmpV.x, c[1] + tmpV.y, c[2] + tmpV.z, col, bw);
        }
    }
    stitch(a, first, rowsCount, seg, true, false);
    orient(a, start, c);
}

/** @param {number[]} p @param {number[]} q */
const sub3 = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
/** @param {number[]} v */
const len3 = v => Math.hypot(v[0], v[1], v[2]);
/** @param {number[]} v */
const norm3 = v => { const l = len3(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/** @param {number[]} p @param {number[]} q */
const cross3 = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
/** @param {number[]} p @param {number[]} q @param {number} t */
const lerp3 = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];

// Tube along a polyline. rad[i] is a number or [ru, rv]; colors is [c0, c1] or one Color per point;
// bw is one weight list for the whole tube or one per point. hint orients the first radius axis.
/**
 * @param {Acc} a
 * @param {number[][]} pts
 * @param {number | (number | number[])[]} rad
 * @param {THREE.Color[]} colors
 * @param {number[] | number[][]} bw
 * @param {{ seg?: number, hint?: number[], loop?: boolean, caps?: boolean, arc?: (number[] & { ref: number[] }) | null }} [options]
 */
function tube(a, pts, rad, colors, bw, { seg = 8, hint = [0, 0, 1], loop = false, caps = true, arc = null } = {}) {
    const start = a.i.length, first = a.n, n = pts.length;
    /** @type {TubeRing[]} */
    const rings = [];
    for (let i = 0; i < n; i++) {
        const prev = pts[loop ? (i + n - 1) % n : Math.max(0, i - 1)], next = pts[loop ? (i + 1) % n : Math.min(n - 1, i + 1)];
        const d = len3(sub3(next, prev)) > 1e-6 ? norm3(sub3(next, prev)) : [1, 0, 0];
        let h = hint;
        if (Math.abs(d[0] * h[0] + d[1] * h[1] + d[2] * h[2]) > 0.95) h = [0, 1, 0];
        const dot = d[0] * h[0] + d[1] * h[1] + d[2] * h[2];
        const u = norm3([h[0] - d[0] * dot, h[1] - d[1] * dot, h[2] - d[2] * dot]);
        rings.push({ c: pts[i], u, v: cross3(d, u), d, r: typeof rad === 'number' ? rad : rad[i], col: Array.isArray(colors) && colors.length === n ? colors[i] : mix(colors[0], colors[1], i / Math.max(1, n - 1)), bw: Array.isArray(bw[0]) ? /** @type {number[][]} */ (bw)[i] : /** @type {number[]} */ (bw) });
    }
    if (caps && !loop) {
        const f = rings[0], l = rings[n - 1];
        rings.unshift({ ...f, c: [f.c[0] - f.d[0] * 0.012, f.c[1] - f.d[1] * 0.012, f.c[2] - f.d[2] * 0.012], r: 0 });
        rings.push({ ...l, c: [l.c[0] + l.d[0] * 0.012, l.c[1] + l.d[1] * 0.012, l.c[2] + l.d[2] * 0.012], r: 0 });
    }
    const a0 = arc ? arc[0] : 0, a1 = arc ? arc[1] : TAU, cols = arc ? seg + 1 : seg;
    for (const ring of rings) {
        const ru = Array.isArray(ring.r) ? ring.r[0] : ring.r, rv = Array.isArray(ring.r) ? ring.r[1] : ring.r;
        for (let j = 0; j < cols; j++) {
            const ang = a0 + (a1 - a0) * j / seg, cu = Math.cos(ang) * ru, sv = Math.sin(ang) * rv;
            vert(a, ring.c[0] + ring.u[0] * cu + ring.v[0] * sv, ring.c[1] + ring.u[1] * cu + ring.v[1] * sv, ring.c[2] + ring.u[2] * cu + ring.v[2] * sv, ring.col, ring.bw);
        }
    }
    stitch(a, first, rings.length, cols, !arc, loop);
    const ref = [0, 0, 0];
    for (const p of pts) { ref[0] += p[0] / n; ref[1] += p[1] / n; ref[2] += p[2] / n; }
    orient(a, start, arc ? arc.ref : ref);
}

// Rings along a bone chain: each joint blends half a segment into its neighbours so bends stay smooth.
/**
 * @param {number[][]} joints
 * @param {(number | number[])[]} radii
 * @param {number[]} bones
 * @param {number} [subs]
 */
function limbPath(joints, radii, bones, subs = 3) {
    /** @type {number[][]} */
    const pts = [];
    /** @type {(number | number[])[]} */
    const rad = [];
    /** @type {number[][]} */
    const bw = [];
    const n = joints.length - 1;
    for (let k = 0; k < n; k++) for (let s = 0; s < subs; s++) {
        const f = s / subs, prev = k > 0 ? Math.max(0, 0.5 - f) : 0, next = k < n - 1 ? Math.max(0, f - 0.5) : 0;
        pts.push(lerp3(joints[k], joints[k + 1], f));
        const rk = radii[k], rk1 = radii[k + 1];
        rad.push(Array.isArray(rk) ? [lerp(rk[0], /** @type {number[]} */ (rk1)[0], f), lerp(rk[1], /** @type {number[]} */ (rk1)[1], f)] : lerp(rk, /** @type {number} */ (rk1), f));
        const w = [bones[k], 1 - prev - next];
        if (prev) w.push(bones[k - 1], prev);
        if (next) w.push(bones[k + 1], next);
        bw.push(w);
    }
    pts.push(joints[n]); rad.push(radii[n]); bw.push([bones[n - 1], 1]);
    return { pts, rad, bw };
}

// ---------------------------------------------------------------------------------------------
// Skeleton layout (rest pose positions, world = rig space)
// ---------------------------------------------------------------------------------------------

const SIDES = [1, -1];                 // index 0 = +Z limb ("P"), 1 = -Z limb ("N")
const HIP_Y = 0.54, KNEE_Y = 0.32, ANKLE_Y = 0.1, LEG = 0.22;
const HEAD = [0.02, 1.29, 0], HEAD_R = [0.35, 0.33, 0.35];
const EYE_Z = 0.14, EYE_Y = 1.27, EYE_X = 0.31, EYE_R = [0.07, 0.118, 0.092], EYE_TURN = 0.36;
const CAP_O = [-0.02, 1.37, 0], CAP_TILT = 0.34;
const TAIL_LEN = [0.2, 0.2, 0.18, 0.15, 0.13];
const TAIL_ANG = [0.35, 0.6, 0.85, 1.05, 1.2];            // rest bend in "elevation above straight-back" (rad)
const SCARF_LEN = 0.12, SCARF_ANG = [1.05, 1.1, 1.18, 1.28];
const ARM = [[0, 0.88, 0.205], [0, 0.68, 0.245], [0, 0.48, 0.285]];

/** @param {number} y */
const coatRx = y => y > 0.97 ? 0.13 : y > 0.9 ? lerp(0.185, 0.15, (y - 0.9) / 0.07) : y > 0.64 ? lerp(0.2, 0.185, (y - 0.64) / 0.26) : y > 0.42 ? lerp(0.25, 0.2, (y - 0.42) / 0.22) : 0.25;
/** @param {number} y */
const coatRz = y => coatRx(y) * 1.05;

function buildSkeleton() {
    /** @type {SkeletonDef[]} */
    const defs = [];
    /** @param {string} name @param {string | null} parent @param {number} x @param {number} y @param {number} z */
    const add = (name, parent, x, y, z) => { defs.push({ name, parent, p: [x, y, z] }); return name; };
    add('pelvis', null, 0, HIP_Y, 0);
    SIDES.forEach((s, i) => {
        const k = 'PN'[i];
        add('hip' + k, 'pelvis', 0, HIP_Y, s * 0.1); add('knee' + k, 'hip' + k, 0, KNEE_Y, s * 0.1); add('ankle' + k, 'knee' + k, 0, ANKLE_Y, s * 0.1);
    });
    add('chest', 'pelvis', 0, 0.66, 0); add('head', 'chest', 0, 1.02, 0);
    SIDES.forEach((s, i) => {
        const k = 'PN'[i];
        add('iris' + k, 'head', EYE_X, EYE_Y, s * EYE_Z); add('lid' + k, 'head', EYE_X, EYE_Y + EYE_R[1], s * EYE_Z); add('brow' + k, 'head', 0.305, EYE_Y + 0.15, s * 0.15);
    });
    add('smile', 'head', 0.322, 1.115, 0); add('mouthO', 'head', 0.322, 1.115, 0);
    // Cap tail: a chain leaving the back tip of the cap and curving up.
    /** @type {number[][]} */
    const tail = [];
    const cap = capPoint(1, 0);
    let px = cap[0], py = cap[1];
    const pz = 0;
    for (let i = 0; i < TAIL_LEN.length; i++) {
        add('tail' + i, i ? 'tail' + (i - 1) : 'head', px, py, pz); tail.push([px, py, pz]);
        px -= Math.cos(TAIL_ANG[i]) * TAIL_LEN[i]; py += Math.sin(TAIL_ANG[i]) * TAIL_LEN[i];
    }
    tail.push([px, py, pz]);
    SIDES.forEach((s, i) => {
        const k = 'PN'[i];
        add('shoulder' + k, 'chest', ARM[0][0], ARM[0][1], s * ARM[0][2]); add('elbow' + k, 'shoulder' + k, ARM[1][0], ARM[1][1], s * ARM[1][2]); add('hand' + k, 'elbow' + k, ARM[2][0], ARM[2][1], s * ARM[2][2]);
    });
    /** @type {number[][][]} */
    const scarf = [[], []];
    SIDES.forEach((s, i) => {
        let x = -0.1, y = 0.99, z = s * 0.11;
        for (let j = 0; j < SCARF_ANG.length; j++) {
            add('scarf' + 'PN'[i] + j, j ? 'scarf' + 'PN'[i] + (j - 1) : 'chest', x, y, z); scarf[i].push([x, y, z]);
            x -= Math.cos(SCARF_ANG[j]) * SCARF_LEN; y -= Math.sin(SCARF_ANG[j]) * SCARF_LEN; z += s * 0.012;
        }
        scarf[i].push([x, y, z]);
    });
    add('lantern', 'pelvis', 0.245, 0.64, 0);
    return { defs, tail, scarf };
}

// A point of the leaf-shaped cap shell. t: 0 = front tip, 1 = back tip; a: 0..PI over the arch.
/** @param {number} t */
const capWidth = t => 0.4 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.8);
/** @param {number} t */
const capHeight = t => 0.4 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.85);
/** @param {number} t @param {number} a @param {number[]} [out] */
function capPoint(t, a, out = [0, 0, 0]) {
    const u = lerp(0.46, -0.5, t), w = capWidth(t), h = capHeight(t), cs = Math.cos(CAP_TILT), sn = Math.sin(CAP_TILT);
    const lateral = Math.cos(a) * w, up = (Math.sin(a) * 1.34 - 0.34) * h;
    out[0] = CAP_O[0] + u * cs - up * sn; out[1] = CAP_O[1] + u * sn + up * cs; out[2] = lateral;
    return out;
}

const PAL = {
    skin: hex('#fff4d8'), skinLow: hex('#ffddb0'), blush: hex('#ff9a86'), nose: hex('#f2cf9d'),
    eyeWhite: hex('#fffbe8'), eyeShade: hex('#e9e0c2'), iris: hex('#23a39a'), irisLow: hex('#0c4a55'), pupil: hex('#0a1f26'), glint: hex('#ffffff'),
    mouth: hex('#3d2020'), tongue: hex('#d6636a'), brow: hex('#3a3a2c'),
    capHi: hex('#a7d462'), capLo: hex('#2f7a44'), capEdge: hex('#d9ea8e'), capRib: hex('#c6e47c'), tailBase: hex('#3f8f4a'), tailTip: hex('#c9e36e'),
    coatHi: hex('#ffd45a'), coatLo: hex('#e29a2b'), hem: hex('#b9741f'), trim: hex('#fff0a8'),
    sleeve: hex('#ffc23f'), sleeveLo: hex('#d28a28'), cuff: hex('#2f7f78'),
    hand: hex('#fff0cc'), handLo: hex('#e7c88f'),
    leg: hex('#8a5f3c'), legLo: hex('#5d3f2b'),
    boot: hex('#2c6a69'), bootLo: hex('#123a44'), sole: hex('#e6d19a'), toe: hex('#4b9a92'),
    scarf: hex('#35b3a2'), scarfLo: hex('#1b6a6e'), scarfTip: hex('#9df0d6'),
    belt: hex('#6a4326'), brass: hex('#e9b84a'), brassLo: hex('#9c6b22'), button: hex('#2f8a82'),
    glass: hex('#ffd98a'), flame: hex('#fff6d0'),
    leafHi: hex('#6cc04c'), leafLo: hex('#17573a'), leafRib: hex('#c4eb86')
};

function build() {
    const { defs, tail, scarf } = buildSkeleton();
    /** @type {Record<string, number>} */
    const idx = {}; defs.forEach((d, i) => { idx[d.name] = i; });
    /** @param {string} name */
    const B = name => idx[name];
    const cloth = newAcc(), glaze = newAcc(), eyes = newAcc(), glow = newAcc();

    // --- head (glazed ceramic) ---------------------------------------------------------------
    const head = [B('head'), 1];
    ellipsoid(glaze, { c: HEAD, r: HEAD_R, bw: head, top: PAL.skin, bot: PAL.skinLow, seg: 22, rings: 14, tint: (col, nx, ny) => col.multiplyScalar(1 - 0.28 * smooth((ny - 0.3) / 0.4) - 0.14 * smooth((-ny - 0.6) / 0.3)) });
    for (const s of SIDES) {
        ellipsoid(glaze, { c: [0.27, 1.17, s * 0.205], r: [0.032, 0.036, 0.05], rot: [0, -s * 0.5, 0], bw: head, top: PAL.blush, seg: 8, rings: 5 });
    }
    ellipsoid(glaze, { c: [0.345, 1.205, 0], r: [0.028, 0.026, 0.026], bw: head, top: PAL.skin, bot: PAL.nose, seg: 8, rings: 5 });
    // mouth: smile arc + open mouth (scaled by bones)
    /** @type {number[][]} */
    const smile = []; for (let m = 0; m <= 6; m++) { const z = (m / 3 - 1) * 0.07; smile.push([0.326 - z * z * 1.6, 1.115 - 0.02 + 0.03 * (z / 0.07) ** 2, z]); }
    tube(glaze, smile, [0.007, 0.0085, 0.009, 0.0095, 0.009, 0.0085, 0.007], [PAL.mouth, PAL.mouth], [B('smile'), 1], { seg: 6, hint: [1, 0, 0] });
    ellipsoid(glaze, { c: [0.312, 1.108, 0], r: [0.022, 0.034, 0.04], bw: [B('mouthO'), 1], top: PAL.mouth, seg: 10, rings: 6 });
    ellipsoid(glaze, { c: [0.3, 1.092, 0], r: [0.02, 0.016, 0.028], bw: [B('mouthO'), 1], top: PAL.tongue, seg: 8, rings: 4 });
    // brows, eyelids, eyes
    SIDES.forEach((s, i) => {
        const k = 'PN'[i], bx = 0.305, by = EYE_Y + 0.17, bz = s * 0.15;
        const pts = [-1, -0.33, 0.33, 1].map(f => [bx - Math.abs(f) * 0.004, by - Math.abs(f) * 0.01, bz + s * f * 0.055]);
        tube(glaze, pts, [0.009, 0.014, 0.014, 0.009], [PAL.brow, PAL.brow], [B('brow' + k), 1], { seg: 6, hint: [1, 0, 0] });
        const e = [EYE_X, EYE_Y, s * EYE_Z], rot = [0, -s * EYE_TURN, 0], fwd = [Math.cos(EYE_TURN), 0, s * Math.sin(EYE_TURN)];
        /** @param {number} d */
        const at = d => [e[0] + fwd[0] * d, e[1], e[2] + fwd[2] * d];
        ellipsoid(eyes, { c: e, r: EYE_R, rot, bw: head, top: PAL.eyeWhite, bot: PAL.eyeShade, seg: 12, rings: 8 });
        ellipsoid(eyes, { c: at(0.04), r: [0.036, 0.086, 0.07], rot, bw: [B('iris' + k), 1], top: PAL.iris, bot: PAL.irisLow, seg: 12, rings: 6 });
        ellipsoid(eyes, { c: at(0.064), r: [0.012, 0.05, 0.043], rot, bw: [B('iris' + k), 1], top: PAL.pupil, seg: 8, rings: 4 });
        const g = at(0.07);
        ellipsoid(glow, { c: [g[0], g[1] + 0.04, g[2] - s * 0.018], r: [0.013, 0.019, 0.019], rot, bw: [B('iris' + k), 1], top: PAL.glint, seg: 6, rings: 4 });
        ellipsoid(glow, { c: [g[0], g[1] - 0.036, g[2] + s * 0.024], r: [0.009, 0.01, 0.01], rot, bw: [B('iris' + k), 1], top: PAL.glint, seg: 6, rings: 3 });
        ellipsoid(glaze, { c: e, r: [EYE_R[0] * 1.08, EYE_R[1] * 1.1, EYE_R[2] * 1.1], rot, bw: [B('lid' + k), 1], top: PAL.skin, bot: PAL.skinLow, seg: 12, rings: 6 });
    });

    // --- cap (leaf-shaped shell, rim, rib) and tail -------------------------------------------
    const rows = 12, arcSeg = 12, start = cloth.i.length, first = cloth.n, tmp = [0, 0, 0];
    for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        for (let j = 0; j <= arcSeg; j++) {
            const a = Math.PI * j / arcSeg;
            capPoint(t, a, tmp);
            const edge = Math.pow(Math.abs(Math.cos(a)), 3), mid = Math.sin(Math.PI * Math.pow(t, 0.8));
            const col = mix(PAL.capHi, PAL.capLo, clamp(edge * 0.75 + (1 - mid) * 0.35, 0, 1));
            vert(cloth, tmp[0], tmp[1], tmp[2], col, head);
        }
    }
    stitch(cloth, first, rows + 1, arcSeg + 1, false, false);
    orient(cloth, start, [HEAD[0], HEAD[1] - 0.1, 0]);
    /** @type {number[][]} */
    const rim = [];
    for (let m = 0; m < 26; m++) {
        const q = m < 13 ? m / 12 : 1 - (m - 13) / 12, t = clamp(q, 0.015, 0.985);
        rim.push(capPoint(t, m < 13 ? 0 : Math.PI).slice());
    }
    tube(cloth, rim, 0.017, [PAL.capEdge, PAL.capEdge], head, { seg: 5, loop: true, hint: [0, 1, 0] });
    /** @type {number[][]} */
    const rib = []; for (let m = 0; m <= 12; m++) { const t = 0.06 + 0.88 * m / 12, p = capPoint(t, Math.PI / 2); rib.push([p[0] + 0.005, p[1] + 0.005, 0]); }
    tube(cloth, rib, [0.008, 0.016, 0.02, 0.022, 0.022, 0.022, 0.022, 0.022, 0.02, 0.018, 0.015, 0.011, 0.007], [PAL.capRib, PAL.capRib], head, { seg: 6, hint: [0, 0, 1] });
    // veins (short diagonal ribs on the shell)
    for (const s of SIDES) for (const t of [0.3, 0.46, 0.62]) {
        const p0 = capPoint(t, Math.PI / 2), p1 = capPoint(t + 0.08, Math.PI / 2 - s * 0.95), p2 = capPoint(t + 0.12, Math.PI / 2 - s * 1.2);
        /** @param {number[]} q */
        const lift = q => [q[0] + 0.003, q[1] + 0.004, q[2]];
        tube(cloth, [lift(p0), lift(p1), lift(p2)], [0.006, 0.0075, 0.005], [PAL.capRib, PAL.capRib], head, { seg: 4, hint: [0, 1, 0], caps: false });
    }
    const tp = limbPath(tail, [[0.034, 0.056], [0.04, 0.074], [0.04, 0.07], [0.034, 0.056], [0.026, 0.04], [0.003, 0.005]], Array.from({ length: 5 }, (_, i) => B('tail' + i)), 3);
    const tailCols = tp.pts.map((_, i) => mix(PAL.tailBase, PAL.tailTip, i / (tp.pts.length - 1)));
    tube(cloth, tp.pts, tp.rad, tailCols, tp.bw, { seg: 7, hint: [0, 0, 1] });

    // --- coat, belt, trim --------------------------------------------------------------------
    const pel = B('pelvis'), che = B('chest');
    /** @param {number} y */
    const coatW = y => { const t = smooth((y - 0.5) / 0.3); return [che, t, pel, 1 - t]; };
    const ys = [1.02, 0.98, 0.92, 0.82, 0.7, 0.58, 0.48, 0.41, 0.385];
    const cs = ys.map(y => mix(PAL.coatLo, PAL.coatHi, smooth((y - 0.42) / 0.5)).lerp(PAL.hem, y < 0.46 ? 0.5 : 0));
    const coatPts = ys.map(y => [0.0, y, 0]);
    tube(cloth, coatPts, ys.map(y => [coatRx(y), coatRz(y)]), cs, ys.map(y => coatW(y)), { seg: 22, hint: [1, 0, 0] });
    /** @type {number[][]} */
    const belt = []; for (let m = 0; m < 20; m++) { const a = TAU * m / 20; belt.push([Math.cos(a) * (coatRx(0.63) + 0.006), 0.63, Math.sin(a) * (coatRz(0.63) + 0.006)]); }
    tube(cloth, belt, 0.028, [PAL.belt, PAL.belt], coatW(0.63), { seg: 5, loop: true, hint: [0, 1, 0] });
    ellipsoid(cloth, { c: [coatRx(0.63) + 0.02, 0.63, 0], r: [0.014, 0.034, 0.04], bw: coatW(0.63), top: PAL.brass, bot: PAL.brassLo, seg: 10, rings: 6 });
    const placket = ys.slice(1, 7).map(y => [coatRx(y) + 0.006, y, 0]);
    tube(cloth, placket, 0.009, [PAL.trim, PAL.trim], ys.slice(1, 7).map(y => coatW(y)), { seg: 5, hint: [1, 0, 0], caps: false });
    for (const y of [0.88, 0.78]) ellipsoid(cloth, { c: [coatRx(y) + 0.012, y, 0], r: [0.014, 0.018, 0.018], bw: coatW(y), top: PAL.button, seg: 8, rings: 5 });
    /** @type {number[][]} */
    const hemPts = []; for (let m = 0; m < 20; m++) { const a = TAU * m / 20; hemPts.push([Math.cos(a) * coatRx(0.42), 0.425, Math.sin(a) * coatRz(0.42)]); }
    tube(cloth, hemPts, 0.016, [PAL.trim, PAL.trim], [pel, 1], { seg: 4, loop: true, hint: [0, 1, 0] });

    // --- scarf ---------------------------------------------------------------------------------
    /** @type {number[][]} */
    const ring = []; for (let m = 0; m < 18; m++) { const a = TAU * m / 18; ring.push([0.015 + Math.cos(a) * 0.17, 0.985 + Math.cos(a) * 0.035, Math.sin(a) * 0.19]); }
    tube(cloth, ring, 0.062, [PAL.scarf, PAL.scarf], [che, 1], { seg: 8, loop: true, hint: [0, 1, 0] });
    SIDES.forEach((s, i) => {
        const names = Array.from({ length: 4 }, (_, j) => B('scarf' + 'PN'[i] + j));
        const sp = limbPath(scarf[i], [[0.055, 0.016], [0.06, 0.014], [0.062, 0.012], [0.05, 0.01], [0.04, 0.006]], names, 2);
        const wide = norm3([0, Math.cos(0.9), -s * Math.sin(0.9)]);
        const cols = sp.pts.map((_, j) => mix(PAL.scarf, PAL.scarfTip, Math.pow(j / (sp.pts.length - 1), 2)).lerp(PAL.scarfLo, 0.1));
        tube(cloth, sp.pts, sp.rad.map(r => [/** @type {number[]} */ (r)[0], /** @type {number[]} */ (r)[1]]), cols, sp.bw, { seg: 6, hint: wide });
        ellipsoid(cloth, { c: [-0.1, 0.99, s * 0.11], r: [0.06, 0.055, 0.06], bw: [che, 1], top: PAL.scarf, bot: PAL.scarfLo, seg: 8, rings: 5 });
    });

    // --- arms ----------------------------------------------------------------------------------
    SIDES.forEach((s, i) => {
        const k = 'PN'[i], j = ARM.map(p => [p[0], p[1], s * p[2]]);
        const lp = limbPath(j, [0.07, 0.064, 0.058], [B('shoulder' + k), B('elbow' + k)], 3);
        const cols = lp.pts.map((_, n) => mix(PAL.sleeve, PAL.sleeveLo, n / (lp.pts.length - 1)));
        tube(cloth, lp.pts, lp.rad, cols, lp.bw, { seg: 8 });
        ellipsoid(cloth, { c: [0, 0.88, s * 0.205], r: [0.08, 0.075, 0.075], bw: [B('shoulder' + k), 1], top: PAL.sleeve, bot: PAL.sleeveLo, seg: 8, rings: 5 });
        ellipsoid(cloth, { c: [0, 0.5, s * 0.282], r: [0.07, 0.04, 0.07], bw: [B('elbow' + k), 1], top: PAL.cuff, seg: 8, rings: 4 });
        ellipsoid(glaze, { c: [0.005, 0.435, s * 0.29], r: [0.078, 0.085, 0.074], bw: [B('hand' + k), 1], top: PAL.hand, bot: PAL.handLo, seg: 10, rings: 7 });
    });

    // --- legs and boots ------------------------------------------------------------------------
    SIDES.forEach((s, i) => {
        const k = 'PN'[i], j = [[0, HIP_Y, s * 0.1], [0, KNEE_Y, s * 0.1], [0, ANKLE_Y, s * 0.1]];
        const lp = limbPath(j, [0.076, 0.066, 0.06], [B('hip' + k), B('knee' + k)], 3);
        tube(cloth, lp.pts, lp.rad, lp.pts.map((_, n) => mix(PAL.leg, PAL.legLo, n / (lp.pts.length - 1))), lp.bw, { seg: 8 });
        const ak = B('ankle' + k), z = s * 0.1;
        ellipsoid(cloth, { c: [0.04, 0.078, z], r: [0.15, 0.08, 0.098], bw: [ak, 1], top: PAL.boot, bot: PAL.bootLo, seg: 12, rings: 6 });
        ellipsoid(cloth, { c: [0.105, 0.064, z], r: [0.075, 0.058, 0.088], bw: [ak, 1], top: PAL.toe, bot: PAL.boot, seg: 8, rings: 5 });
        ellipsoid(cloth, { c: [-0.005, 0.15, z], r: [0.085, 0.055, 0.088], bw: [ak, 1], top: PAL.boot, bot: PAL.boot, seg: 8, rings: 5 });
        ellipsoid(cloth, { c: [0.04, 0.012, z], r: [0.158, 0.016, 0.1], bw: [ak, 1], top: PAL.sole, seg: 12, rings: 2 });
    });

    // --- lantern ----------------------------------------------------------------------------------
    const lb = [B('lantern'), 1];
    ellipsoid(glow, { c: [0.285, 0.545, 0], r: [0.052, 0.066, 0.052], bw: lb, top: PAL.flame, bot: PAL.glass, seg: 10, rings: 6 });
    ellipsoid(cloth, { c: [0.285, 0.61, 0], r: [0.058, 0.026, 0.058], bw: lb, top: PAL.brass, bot: PAL.brassLo, seg: 10, rings: 5 });
    ellipsoid(cloth, { c: [0.285, 0.482, 0], r: [0.05, 0.022, 0.05], bw: lb, top: PAL.brass, bot: PAL.brassLo, seg: 10, rings: 5 });
    /** @type {number[][]} */
    const cage = []; for (let m = 0; m < 14; m++) { const a = TAU * m / 14; cage.push([0.285 + Math.cos(a) * 0.057, 0.545, Math.sin(a) * 0.057]); }
    tube(cloth, cage, 0.0085, [PAL.brass, PAL.brass], lb, { seg: 5, loop: true, hint: [0, 1, 0] });
    tube(cloth, [[0.265, 0.64, 0], [0.285, 0.625, 0]], 0.008, [PAL.brassLo, PAL.brass], lb, { seg: 5 });

    return { defs, acc: { cloth, glaze, eyes, glow }, tail, scarf };
}

/** @param {Acc} a */
function geometryOf(a) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(a.c, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(a.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(a.sw, 4));
    g.setIndex(a.n > 65535 ? new THREE.Uint32BufferAttribute(a.i, 1) : new THREE.Uint16BufferAttribute(a.i, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
}

// Leaf-veil: a seven-petal parasol that unfolds above the head while gliding.
function veilGeometry() {
    const petals = 7, rows = 6, cols = 4, a = newAcc();
    for (let k = 0; k < petals; k++) {
        const base = TAU * k / petals, first = a.n;
        for (let r = 0; r <= rows; r++) {
            const s = r / rows, half = (Math.PI / petals) * 1.22 * Math.pow(Math.max(0.0001, Math.sin(Math.PI * Math.pow(s, 0.7) * 0.96)), 0.7);
            for (let c = 0; c <= cols; c++) {
                const q = c / cols * 2 - 1, ang = base + q * half, rad = 0.95 * s;
                const y = 0.5 * (1 - Math.pow(s, 1.7)) - 0.12 * s * s * s + 0.06 * (1 - q * q) * Math.sin(Math.PI * Math.min(1, s * 1.1));
                const rib = Math.abs(q) < 0.12 ? 1 : 0, shade = clamp(Math.pow(s, 0.8) * 1.0 + Math.abs(q) * 0.25, 0, 1);
                const col = mix(PAL.leafLo, PAL.leafHi, shade).lerp(PAL.leafRib, rib * 0.5 * s);
                vert(a, Math.cos(ang) * rad, y, Math.sin(ang) * rad, col, [0, 1]);
            }
        }
        stitch(a, first, rows + 1, cols + 1, false, false);
    }
    tube(a, [[0, 0.36, 0], [0.01, 0.5, 0], [0.05, 0.6, 0]], [0.02, 0.016, 0.008], [PAL.leafLo, PAL.leafHi], [0, 1], { seg: 5, hint: [1, 0, 0] });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(a.c, 3));
    g.setIndex(a.i);
    g.computeVertexNormals();
    return g;
}

// Cool fresnel rim, stronger on the right/top edges where the scene's rim light lands.
/** @param {THREE.MeshStandardMaterial} material @param {THREE.ColorRepresentation} color @param {number} strength */
function addRim(material, color, strength) {
    const uniform = { value: new THREE.Color(color) };
    material.onBeforeCompile = shader => {
        shader.uniforms.rimColor = uniform;
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;')
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 rimN = normalize(normal); vec3 rimV = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
totalEmissiveRadiance += rimColor * ${strength.toFixed(2)} * pow(1.0 - saturate(dot(rimN, rimV)), 2.6) * (0.4 + 0.6 * saturate(0.5 * rimN.x + 0.35 * rimN.y + 0.5)); }`);
    };
    material.customProgramCacheKey = () => 'sile-rim-' + strength;
}

// Radial falloff glow, generated as raw pixels (no canvas needed).
function glowTexture() {
    const n = 64, data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const r = Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1), v = Math.max(0, 1 - r), a = Math.round(255 * Math.pow(v, 2.2));
        const o = (y * n + x) * 4; data[o] = data[o + 1] = data[o + 2] = 255; data[o + 3] = a;
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    return tex;
}

// ---------------------------------------------------------------------------------------------
// Pose parameters (low-passed per frame) and secondary chains
// ---------------------------------------------------------------------------------------------

const NAMES = ['pelvisY', 'pelvisX', 'lean', 'chestLean', 'headPitch', 'twist', 'stretch',
    'fx0', 'fy0', 'fa0', 'fx1', 'fy1', 'fa1',
    'sw0', 'sp0', 'el0', 'st0', 'sw1', 'sp1', 'el1', 'st1',
    'stride', 'lift', 'pull', 'stepY', 'bob', 'armAmp', 'armBend', 'runTwist', 'idle', 'sway',
    'mouthO', 'smile', 'browY', 'browTilt', 'lid', 'profile'];
/** @type {Record<string, number>} */
const K = {}; NAMES.forEach((n, i) => { K[n] = i; });
const SW = [K.sw0, K.sw1], SP = [K.sp0, K.sp1], EL = [K.el0, K.el1], ST = [K.st0, K.st1], FX = [K.fx0, K.fx1], FY = [K.fy0, K.fy1], FA = [K.fa0, K.fa1];
const RATE = new Float32Array(NAMES.length).fill(13);
for (const n of ['stride', 'lift', 'bob', 'armAmp', 'armBend', 'runTwist']) RATE[K[n]] = 9;
for (const n of ['mouthO', 'smile', 'browY', 'browTilt', 'lid']) RATE[K[n]] = 16;
RATE[K.profile] = 10;

/**
 * @param {number} n
 * @param {number} wBase
 * @param {number} wStep
 * @param {number} zeta
 * @returns {Chain}
 */
function makeChain(n, wBase, wStep, zeta) {
    return { n, d: new Float32Array(n), v: new Float32Array(n), y: new Float32Array(n), yv: new Float32Array(n), w: Float32Array.from({ length: n }, (_, i) => Math.max(5, wBase - wStep * i)), zeta };
}
/** @param {Chain} c @param {Float32Array} tz @param {Float32Array} ty @param {number} dt */
function springs(c, tz, ty, dt) {
    const steps = Math.min(6, Math.ceil(dt / 0.01)), h = dt / steps;
    for (let s = 0; s < steps; s++) for (let i = 0; i < c.n; i++) {
        const w = c.w[i];
        c.v[i] += (w * w * (tz[i] - c.d[i]) - 2 * c.zeta * w * c.v[i]) * h; c.d[i] += c.v[i] * h;
        c.yv[i] += (w * w * 0.7 * (ty[i] - c.y[i]) - 2 * c.zeta * w * 0.8 * c.yv[i]) * h; c.y[i] += c.yv[i] * h;
    }
}

/** @param {ArrayLike<number>} arr @param {ArrayLike<number>} ang @param {ArrayLike<number>} alpha @param {number} thetaW @param {number} kw @param {Float32Array} out @param {number} wob @param {number} clock @param {number} phase */
const fillCurve = (arr, ang, alpha, thetaW, kw, out, wob, clock, phase) => {
    let prev = 0;
    for (let i = 0; i < arr.length; i++) {
        const dev = kw * alpha[i] * wrapPi(thetaW - ang[i]) + wob * Math.sin(clock * (7 + i * 1.3) + phase + i * 1.1) * (0.05 + i * 0.07);
        out[i] = dev - prev; prev = dev;
    }
};

/** @param {{ reduced?: boolean }} [options] */
export function createHero3D({ reduced = false } = {}) {
    const { defs, acc } = build();
    const root = new THREE.Group(); root.name = 'Hero3D';
    const rig = new THREE.Group(); root.add(rig);

    const bones = defs.map(d => { const b = new THREE.Bone(); b.name = d.name; return b; });
    /** @type {Record<string, THREE.Bone>} */
    const byName = {}; defs.forEach((d, i) => { byName[d.name] = bones[i]; });
    defs.forEach((d, i) => {
        if (d.parent) {
            const p = /** @type {SkeletonDef} */ (defs.find(q => q.name === d.parent)).p;
            bones[i].position.set(d.p[0] - p[0], d.p[1] - p[1], d.p[2] - p[2]);
            byName[d.parent].add(bones[i]);
        } else { bones[i].position.set(d.p[0], d.p[1], d.p[2]); rig.add(bones[i]); }
    });
    for (const n of ['chest', 'head']) byName[n].rotation.order = 'ZYX';
    for (let i = 0; i < 5; i++) byName['tail' + i].rotation.order = 'ZYX';
    for (const k of 'PN') { byName['shoulder' + k].rotation.order = 'ZXY'; byName['brow' + k].rotation.order = 'ZXY'; for (let j = 0; j < 4; j++) byName['scarf' + k + j].rotation.order = 'ZYX'; }
    /** @template T @param {(k: string) => T} fn @returns {T[]} */
    const pn = fn => [0, 1].map(s => fn('PN'[s]));
    const legs = pn(k => ({ hip: byName['hip' + k], knee: byName['knee' + k], ankle: byName['ankle' + k] }));
    const arms = pn(k => ({ shoulder: byName['shoulder' + k], elbow: byName['elbow' + k], hand: byName['hand' + k] }));
    const face = pn(k => ({ iris: byName['iris' + k], lid: byName['lid' + k], brow: byName['brow' + k] }));
    const tailBones = Array.from({ length: 5 }, (_, i) => byName['tail' + i]);
    const scarfBones = pn(k => Array.from({ length: 4 }, (_, i) => byName['scarf' + k + i]));
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);

    const sss = new THREE.Color('#7a3a14'), sssGlaze = new THREE.Color('#b8532a'), hurtColor = new THREE.Color('#ff5a1f');
    const mats = {
        cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, emissive: sss.clone(), emissiveIntensity: 0.14 }),
        glaze: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.22, emissive: sssGlaze.clone(), emissiveIntensity: 0.34 }),
        eyes: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.16 }),
        glow: new THREE.MeshBasicMaterial({ vertexColors: true })
    };
    addRim(mats.cloth, '#a8dcff', 0.55); addRim(mats.glaze, '#b8e4ff', 0.6);
    /** @type {Record<string, THREE.BufferGeometry>} */
    const geos = {};
    /** @type {THREE.SkinnedMesh[]} */
    const meshes = [];
    for (const key of /** @type {('cloth' | 'glaze' | 'eyes' | 'glow')[]} */ (['cloth', 'glaze', 'eyes', 'glow'])) {
        geos[key] = geometryOf(acc[key]);
        const m = new THREE.SkinnedMesh(geos[key], mats[key]);
        m.frustumCulled = false; m.castShadow = key === 'cloth' || key === 'glaze'; m.name = 'sile-' + key;
        rig.add(m); meshes.push(m);
    }
    rig.updateMatrixWorld(true);
    for (const m of meshes) m.bind(skeleton);

    // halos, orb, veil
    const halo = glowTexture();
    const lanternHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: '#ffb347', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    lanternHalo.renderOrder = 5; byName.lantern.add(lanternHalo); lanternHalo.position.set(0.04, -0.095, 0.07);
    const orbGeo = new THREE.IcosahedronGeometry(1, 1), orbMat = new THREE.MeshBasicMaterial({ color: '#9af2c8', toneMapped: false });
    orbMat.depthTest = false; const orb = new THREE.Mesh(orbGeo, orbMat); orb.visible = false; orb.renderOrder = 6;
    const orbHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: '#38e6a0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
    orbHalo.visible = false; orbHalo.renderOrder = 7; orb.add(orbHalo); orbHalo.scale.setScalar(3.4);
    const veilGeo = veilGeometry(), veilMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide, emissive: '#1f5a2a', emissiveIntensity: 0.18 });
    const veil = new THREE.Mesh(veilGeo, veilMat); veil.castShadow = true; veil.visible = false; veil.position.set(-0.02, 1.68, 0); rig.add(veil);

    // state
    const F = { grounded: true, vx: 0, vy: 0, facing: 1, wall: 0, wallRun: false, wallDir: 0, gliding: false, pounding: false, attack: -1, attackKind: 'light', charge: 0, landing: 0, hurt: 0, time: 0 };
    /** @param {unknown} v @param {number} [d] */
    const num = (v, d = 0) => typeof v === 'number' && Number.isFinite(v) ? v : d;
    /** @param {HeroFrame} i */
    function readFrame(i) {
        F.grounded = i.grounded !== false; F.vx = num(i.vx); F.vy = num(i.vy); F.facing = (i.facing ?? 0) < 0 ? -1 : 1; F.wall = num(i.wall); F.wallRun = !!i.wallRun; F.wallDir = num(i.wallDir);
        F.gliding = !!i.gliding; F.pounding = !!i.pounding; F.attack = num(i.attack, -1); F.attackKind = i.attackKind === 'heavy' ? 'heavy' : 'light';
        F.charge = clamp(num(i.charge), 0, 1); F.landing = clamp(num(i.landing), 0, 1); F.hurt = clamp(num(i.hurt), 0, 1); F.time = num(i.time);
        return F;
    }
    const T = new Float32Array(NAMES.length), C = new Float32Array(NAMES.length);
    const ik = new Float32Array(2), env = { e: 0, w: 0, lunge: 0 };
    const hands = [byName.handP, byName.handN];
    const tailChain = makeChain(5, 15, 1.7, 0.32), scarfChains = [makeChain(4, 12, 1, 0.3), makeChain(4, 12, 1, 0.3)];
    const tz = new Float32Array(5), ty = new Float32Array(5), sz = new Float32Array(4), sy = new Float32Array(4);
    const tailAng = Float32Array.from(TAIL_ANG.map((a, i) => Math.PI - a)), tailAlpha = Float32Array.from([0.2, 0.4, 0.6, 0.8, 1]);
    const scarfAng = Float32Array.from(SCARF_ANG.map(a => Math.PI + a)), scarfAlpha = Float32Array.from([0.55, 0.7, 0.85, 1]);
    const S = { first: true, clock: 0, phase: 0, yaw: 0, facing: 1, prevVx: 0, prevVy: 0, ax: 0, ay: 0, lastTime: 0, strike: 1, blinkAt: 2.2, blinkT: -1, blinkSeed: 7, lantern: 0, lanternV: 0, veilOpen: 0, veilV: 0, veilTilt: 0, veilTiltV: 0, lunge: 0, orb: 0, gazeY: 0, gazeZ: 0, charge: 0, prevYaw: 0, yawRate: 0 };
    let disposed = false;
    const eyeRand = () => { S.blinkSeed = (S.blinkSeed * 1103515245 + 12345) & 0x7fffffff; return S.blinkSeed / 0x7fffffff; };
    const orbCold = new THREE.Color('#9af2c8'), orbHot = new THREE.Color('#e4fff2');

    /** @param {typeof F} f */
    function targets(f) {
        T.fill(0);
        const speed = Math.abs(f.vx), sN = clamp(speed / 10.6, 0, 1), fc = f.facing >= 0 ? 1 : -1;
        const strike = S.strike, air = !f.grounded;
        const landing = clamp(f.landing, 0, 1), hurt = clamp(f.hurt, 0, 1);
        // --- idle baseline
        T[K.pelvisY] = 0.522; T[K.lean] = 0.03; T[K.chestLean] = 0.02; T[K.idle] = 1;
        T[K.fy0] = T[K.fy1] = ANKLE_Y;
        for (let s = 0; s < 2; s++) { T[SW[s]] = 0.04 * SIDES[s]; T[SP[s]] = 0.16; T[EL[s]] = 0.12; T[ST[s]] = 1; }
        T[K.smile] = 0.85; T[K.profile] = 0;
        let wallLike = false;
        if (f.pounding) {
            T[K.idle] = 0; T[K.pelvisY] = 0.5; T[K.lean] = 0.5; T[K.chestLean] = 0.25; T[K.headPitch] = -0.2; T[K.stretch] = 0.08;
            T[K.fx0] = -0.1; T[K.fy0] = 0.3; T[K.fa0] = -0.6; T[K.fx1] = -0.2; T[K.fy1] = 0.22; T[K.fa1] = -0.6;
            for (let s = 0; s < 2; s++) { const st = s === strike; T[SW[s]] = st ? 0.55 : 0.35; T[EL[s]] = st ? 0.1 : 0.25; T[SP[s]] = 0.18; T[ST[s]] = st ? 1.25 : 1.1; }
            T[K.smile] = 0; T[K.mouthO] = 0.35; T[K.browTilt] = -1; T[K.lid] = 0.3;
        } else if (f.wallRun || (f.wall !== 0 && air)) {
            wallLike = true; const running = f.wallRun;
            T[K.idle] = 0; T[K.pelvisY] = 0.62; T[K.pelvisX] = -0.02; T[K.lean] = -0.32; T[K.chestLean] = -0.05; T[K.headPitch] = 0.28; T[K.profile] = 0.55;
            T[K.fx0] = T[K.fx1] = 0.29; T[K.fy0] = T[K.fy1] = 0.33; T[K.fa0] = T[K.fa1] = 1.35;
            T[K.stride] = 0; T[K.lift] = running ? 0.06 : 0; T[K.pull] = running ? 0.07 : 0; T[K.stepY] = running ? 0.1 : 0;
            T[K.armAmp] = running ? 0.8 : 0; T[K.armBend] = running ? 1 : 0;
            for (let s = 0; s < 2; s++) { T[SW[s]] = running ? 0.35 : 1.9 - s * 0.5; T[SP[s]] = 0.25; T[EL[s]] = 0.5; }
            T[K.smile] = 0.2; T[K.mouthO] = 0.35; T[K.browTilt] = -0.8; T[K.lid] = 0.25;
        } else if (f.gliding) {
            T[K.idle] = 0; T[K.sway] = 1; T[K.pelvisY] = 0.53; T[K.lean] = 0.02; T[K.chestLean] = -0.04; T[K.headPitch] = 0.2;
            T[K.fx0] = 0.06; T[K.fy0] = 0.1; T[K.fa0] = -0.45; T[K.fx1] = -0.06; T[K.fy1] = 0.115; T[K.fa1] = -0.35;
            for (let s = 0; s < 2; s++) { T[SW[s]] = 2.75; T[SP[s]] = 0.5; T[EL[s]] = 0.15; T[ST[s]] = 1.1; }
            T[K.smile] = 1; T[K.mouthO] = 0.2; T[K.stretch] = 0.03;
        } else if (air) {
            T[K.idle] = 0;
            const rise = clamp(f.vy / 13, -1, 1), up = smooth((rise + 0.2) / 0.8), down = 1 - up;
            T[K.pelvisY] = lerp(0.53, 0.49, up); T[K.lean] = lerp(0.12, 0.02, up) + clamp(f.vx * fc / 40, 0, 0.18); T[K.chestLean] = lerp(0.05, -0.06, up); T[K.headPitch] = lerp(-0.05, 0.18, up);
            T[K.fx0] = lerp(0.05, 0.14, up); T[K.fy0] = lerp(0.1, 0.27, up); T[K.fa0] = lerp(-0.5, -0.1, up);
            T[K.fx1] = lerp(-0.05, -0.12, up); T[K.fy1] = lerp(0.105, 0.17, up); T[K.fa1] = lerp(-0.4, -0.3, up);
            for (let s = 0; s < 2; s++) {
                const front = s === strike;
                T[SW[s]] = lerp(front ? 0.6 : 0.2, front ? 2.55 : 2.3, up); T[SP[s]] = lerp(0.9, 0.5, up); T[EL[s]] = lerp(0.5, 0.3, up);
            }
            T[K.stretch] = clamp(Math.abs(f.vy) / 15, 0, 1) * 0.13; T[K.smile] = up * 0.9; T[K.mouthO] = up * 0.55 + down * 0.5; T[K.browY] = 0.7 * down; T[K.lid] = 0;
        } else {
            const run = speed > 0.35 ? 1 : 0;
            T[K.idle] = run ? 0 : 1; T[K.pelvisY] = lerp(0.522, 0.455, Math.min(1, sN * 1.4) * run); T[K.lean] = 0.03 + 0.26 * sN * run; T[K.chestLean] = 0.02 + 0.1 * sN * run; T[K.headPitch] = 0;
            T[K.stride] = run * (0.09 + 0.11 * sN); T[K.lift] = run * (0.05 + 0.07 * sN); T[K.bob] = run * (0.012 + 0.02 * sN);
            T[K.armAmp] = run * (0.55 + 0.55 * sN); T[K.armBend] = run * (0.55 + 0.7 * sN); T[K.runTwist] = run * (0.16 + 0.14 * sN);
            for (let s = 0; s < 2; s++) { T[SW[s]] = run ? 0.05 : T[SW[s]]; T[SP[s]] = run ? 0.2 : 0.16; T[EL[s]] = run ? 0.3 : 0.12; }
            T[K.smile] = run ? 0.6 : 0.85; T[K.mouthO] = run * 0.35 * sN; T[K.profile] = 0.55 * sN * run;
        }
        if (landing > 0) {
            T[K.pelvisY] -= 0.11 * landing; T[K.lean] += 0.1 * landing; T[K.chestLean] += 0.08 * landing;
            for (let s = 0; s < 2; s++) { T[SP[s]] += 0.55 * landing; T[SW[s]] += 0.3 * landing; T[EL[s]] += 0.4 * landing; }
            T[K.mouthO] = Math.max(T[K.mouthO], 0.5 * landing); T[K.smile] *= 1 - 0.7 * landing; T[K.lid] = Math.max(T[K.lid], 0.5 * landing);
        }
        if (hurt > 0) {
            T[K.lean] -= 0.3 * hurt; T[K.chestLean] -= 0.2 * hurt; T[K.headPitch] += 0.3 * hurt; T[K.idle] = 0; T[K.pelvisY] -= 0.03 * hurt;
            for (let s = 0; s < 2; s++) { T[SW[s]] = lerp(T[SW[s]], 2.1, hurt * 0.7); T[SP[s]] += 0.5 * hurt; }
            T[K.mouthO] = Math.max(T[K.mouthO], 0.95 * hurt); T[K.smile] *= 1 - hurt; T[K.browY] = Math.max(T[K.browY], hurt); T[K.browTilt] = Math.max(T[K.browTilt], hurt); T[K.lid] *= 1 - hurt;
        }
        // charge: the striking arm is drawn back, the torso winds up
        const charge = f.attack < 0 ? clamp(f.charge, 0, 1) : 0;
        if (charge > 0) {
            T[SW[strike]] = lerp(T[SW[strike]], -1.15, charge); T[EL[strike]] = lerp(T[EL[strike]], 1.35, charge); T[SP[strike]] = lerp(T[SP[strike]], 0.35, charge);
            T[K.twist] = -fc * 0.45 * charge; T[K.lean] += 0.08 * charge; T[K.pelvisY] -= 0.03 * charge; T[K.browTilt] = -charge; T[K.smile] *= 1 - charge * 0.8; T[K.mouthO] = Math.max(T[K.mouthO], 0.3 * charge);
        }
        if (f.attack >= 0) { T[K.browTilt] = -1; T[K.mouthO] = 0.55; T[K.smile] = 0; T[K.profile] = 0.7; }
        return wallLike;
    }

    /** @param {HeroFrame} input @param {number} [delta] */
    function update(input, delta = 0) {
        if (disposed) return;
        const f = readFrame(input);
        const dt = clamp(Number.isFinite(delta) ? delta : 0, 0, 0.05), rm = reduced;
        if (f.time < S.lastTime - 0.25) S.first = true;
        S.lastTime = f.time;
        S.clock += dt;
        const fc = f.facing >= 0 ? 1 : -1, wallLike = f.wallRun || (f.wall !== 0 && !f.grounded && !f.pounding && !f.gliding);
        const wallFace = f.wallDir || f.wall || fc;
        // Which z-limb strikes: the one farther from the camera (reads best in 3/4 view).
        const faceSign = wallLike && !f.pounding ? (wallFace >= 0 ? 1 : -1) : fc;
        S.strike = Math.cos(S.yaw) > 0 ? 0 : 1;
        targets(f);
        if (S.first) { C.set(T); }
        else for (let i = 0; i < C.length; i++) C[i] += (T[i] - C[i]) * follow(RATE[i], dt);

        // acceleration (for skid lean and secondary motion), low-passed
        if (S.first) { S.prevVx = f.vx; S.prevVy = f.vy; S.ax = S.ay = 0; }
        if (dt > 1e-4) {
            const a = follow(14, dt);
            S.ax += ((f.vx - S.prevVx) / dt - S.ax) * a; S.ay += ((f.vy - S.prevVy) / dt - S.ay) * a;
        }
        S.prevVx = f.vx; S.prevVy = f.vy;
        const skid = f.grounded && !f.wallRun ? clamp(S.ax * faceSign * 0.011, -0.3, 0.22) : 0;

        // yaw: smooth turn toward facing, 3/4 view
        const profile = clamp(C[K.profile], 0, 1);
        const yawT = -Math.PI / 2 + faceSign * (Math.PI / 2 - VIEW_YAW + profile * 0.5);
        const before = S.yaw;
        S.yaw = S.first ? yawT : S.yaw + (yawT - S.yaw) * follow(24, dt);
        S.yawRate = dt > 1e-4 ? (S.yaw - before) / dt : 0;
        rig.rotation.y = S.yaw;

        // attack envelope (raw, unfiltered so a punch stays snappy)
        let aw = 0, ae = 0, lunge = 0, heavy = false;
        if (f.attack >= 0) {
            heavy = f.attackKind === 'heavy';
            punchEnvelope(heavy ? 'heavy' : 'light', f.attack, S.charge, env);
            aw = env.w; ae = env.e; lunge = env.lunge;
        } else S.charge = clamp(f.charge, 0, 1);

        // phases
        const speedN = clamp(Math.abs(f.vx) / 10.6, 0, 1);
        const freq = wallLike ? (f.wallRun ? 4.6 : 0) : f.grounded ? 1.2 + 3.1 * speedN : 0;
        S.phase += dt * freq * TAU;
        const ph = S.phase, idle = C[K.idle];

        // ---- rig transform: squash / stretch with feet anchored
        const landing = clamp(f.landing, 0, 1), mo = rm ? 0.6 : 1;
        const stretch = C[K.stretch] * mo, squash = landing * 0.2 * mo;
        const scY = (1 + stretch) * (1 - squash), scX = (1 / Math.sqrt(1 + stretch)) * (1 + squash * 0.6);
        rig.scale.set(scX, scY, scX);
        S.lunge += ((lunge * (heavy ? 0.22 : 0.12)) - S.lunge) * follow(30, dt);
        const hurt = clamp(f.hurt, 0, 1);
        rig.position.x = faceSign * (S.lunge - 0.14 * hurt * hurt);

        // ---- idle overlays
        const breathe = rm ? 0 : Math.sin(f.time * 2.3) * idle, sway = rm ? 0 : Math.sin(f.time * 0.9 + 1.3) * idle;
        const glideSway = rm ? 0 : Math.sin(S.clock * 2.1) * C[K.sway];
        const runBob = -C[K.bob] * Math.cos(ph * 2);

        // ---- pelvis, chest, head
        const lean = C[K.lean] + skid + sway * 0.015 + glideSway * 0.06;
        const pelvis = byName.pelvis;
        const pelvisY = C[K.pelvisY] + runBob + breathe * 0.006;
        pelvis.position.set(C[K.pelvisX], pelvisY, 0);
        pelvis.rotation.z = -lean;
        const sinP = Math.sin(ph);
        const twistRaw = faceSign * (ae < 0 ? 0.7 : 0.5) * ae;
        byName.chest.rotation.set(0, 0, 0);
        byName.chest.rotation.z = -(C[K.chestLean] + breathe * 0.012);
        byName.chest.rotation.y = lerp(C[K.twist] - C[K.runTwist] * sinP, twistRaw, aw) + sway * 0.03;
        const head = byName.head;
        head.rotation.z = C[K.headPitch] + (lean + C[K.chestLean]) * 0.55 + breathe * 0.01;
        head.rotation.y = -0.45 * byName.chest.rotation.y;
        head.rotation.x = rm ? 0 : Math.sin(f.time * 0.7) * 0.03 * idle;

        // ---- legs (two-bone IK in the pelvis frame)
        const cosR = Math.cos(pelvis.rotation.z), sinR = Math.sin(pelvis.rotation.z);
        for (let s = 0; s < 2; s++) {
            const pf = ph + s * Math.PI, sf = Math.sin(pf), cf = Math.cos(pf), lift01 = cf > 0 ? Math.pow(cf, 0.8) : 0;
            const fx = C[FX[s]] + C[K.stride] * sf - C[K.pull] * lift01;
            const fy = C[FY[s]] + C[K.lift] * lift01 + C[K.stepY] * sf;
            const fa = C[FA[s]] + 0.5 * lift01 * sf * (C[K.stride] > 0 ? 1 : 0);
            const dx = fx - pelvis.position.x, dy = fy - pelvis.position.y;
            solveTwoBone(dx * cosR + dy * sinR, -dx * sinR + dy * cosR, LEG, LEG, 1, ik);
            legs[s].hip.rotation.z = ik[0]; legs[s].knee.rotation.z = ik[1];
            legs[s].ankle.rotation.z = fa - (pelvis.rotation.z + ik[0] + ik[1]);
        }

        // ---- arms (forward kinematics) with attack overlay
        for (let s = 0; s < 2; s++) {
            const pf = ph + s * Math.PI, sf = Math.sin(pf);
            let sw = C[SW[s]] - C[K.armAmp] * sf + (rm ? 0 : Math.sin(f.time * 2.3 + s * 1.7) * 0.025 * idle);
            let sp = C[SP[s]], el = C[EL[s]] + C[K.armBend] * (0.55 - 0.45 * sf), st = C[ST[s]];
            if (s === S.strike && aw > 0) {
                const p = clamp((ae + 0.65) / 1.65, 0, 1.15), inv = 1 - clamp(p, 0, 1);
                const swS = Math.min(1.8, -1.1 + p * 2.6), elS = 1.35 * inv * inv, stS = 1 + Math.pow(clamp(p, 0, 1), 4) * (heavy ? 1.1 : 0.55);
                sw = lerp(sw, swS, aw); el = lerp(el, elS, aw); st = lerp(st, stS, aw); sp = lerp(sp, lerp(0.35, 0.12, clamp(p, 0, 1)), aw);
            } else if (aw > 0) { sw = lerp(sw, -0.5 - 0.5 * Math.max(0, ae), aw * 0.8); el = lerp(el, 0.8, aw * 0.6); }
            const arm = arms[s];
            arm.shoulder.rotation.z = sw; arm.shoulder.rotation.x = -SIDES[s] * sp; arm.shoulder.scale.set(1, st, 1);
            arm.elbow.rotation.z = el; arm.hand.scale.set(1, 1 / st, 1);
        }

        // ---- face
        let blink = 0;
        if (!rm) {
            if (S.blinkT < 0 && S.clock > S.blinkAt) S.blinkT = 0;
            if (S.blinkT >= 0) { S.blinkT += dt; blink = Math.sin(Math.PI * clamp(S.blinkT / 0.17, 0, 1)); if (S.blinkT > 0.17) { S.blinkT = -1; S.blinkAt = S.clock + 1.8 + eyeRand() * 3.2; } }
        }
        const lid = Math.max(blink, C[K.lid]);
        const gx = clamp(fc * 0.55 + f.vx / 9, -1, 1), gyaw = S.yaw;
        const lz = gx * Math.sin(gyaw), lx = gx * Math.cos(gyaw);
        S.gazeY = S.first ? clamp(-Math.atan2(lz, Math.max(0.05, lx)) * 0.55, -0.45, 0.45) : S.gazeY + (clamp(-Math.atan2(lz, Math.max(0.05, lx)) * 0.55, -0.45, 0.45) - S.gazeY) * follow(14, dt);
        S.gazeZ = S.first ? 0 : S.gazeZ + (clamp(f.vy / 22, -0.28, 0.28) - S.gazeZ) * follow(10, dt);
        const gaze = S.gazeY, gpitch = S.gazeZ;
        const smileS = lerp(0.12, 1.1, clamp(C[K.smile], 0, 1)), mouthO = Math.max(0.02, clamp(C[K.mouthO], 0, 1));
        byName.smile.scale.set(1, smileS, 1);
        byName.mouthO.scale.set(0.5 + 0.5 * mouthO, mouthO, 0.7 + 0.3 * mouthO);
        for (let s = 0; s < 2; s++) {
            face[s].iris.rotation.set(0, gaze, gpitch);
            face[s].lid.scale.y = Math.max(0.02, lid);
            const br = face[s].brow;
            br.position.y = 0.15 + EYE_Y - 1.02 + C[K.browY] * 0.03;
            br.rotation.x = SIDES[s] * C[K.browTilt] * 0.32;
        }

        // ---- secondary motion: cap tail and scarf ends stream against the velocity (rig frame)
        const vxl = f.vx * fc, kw = smooth(Math.hypot(vxl, f.vy) / 9);
        const streamX = Math.min(-vxl, 1.5), thetaW = Math.atan2(-f.vy, streamX);
        const frameLean = -(lean + C[K.chestLean]);
        const wob = rm ? 0 : 1, kick = clamp(-S.yawRate * 0.045, -0.7, 0.7), accY = clamp(S.ay * -0.004, -0.25, 0.25), accX = clamp(S.ax * faceSign * -0.003, -0.25, 0.25);
        fillCurve(tailAng, tailAng, tailAlpha, thetaW - frameLean, kw, tz, wob * 0.5, S.clock, 0);
        for (let i = 0; i < 5; i++) { tz[i] += (accY + accX) * (0.2 + 0.1 * i) * -1; ty[i] = kick * tailAlpha[i]; }
        // tail rest curve is "up" (math angle pi - elevation): convert deviation sign: raising = negative rotation
        springs(tailChain, tz, ty, dt);
        for (let i = 0; i < 5; i++) { const b = tailBones[i]; b.rotation.z = tailChain.d[i]; b.rotation.y = tailChain.y[i]; }
        for (let s = 0; s < 2; s++) {
            fillCurve(scarfAng, scarfAng, scarfAlpha, thetaW - frameLean, kw, sz, wob * 1.2, S.clock, s * 2.1);
            for (let i = 0; i < 4; i++) { sz[i] += (accY + accX) * 0.25; sy[i] = SIDES[s] * (0.12 + kw * 0.1) * scarfAlpha[i] + kick * 0.6 * scarfAlpha[i] + wob * Math.sin(S.clock * 6 + s * 2 + i) * 0.05 * kw; }
            springs(scarfChains[s], sz, sy, dt);
            for (let i = 0; i < 4; i++) { const b = scarfBones[s][i]; b.rotation.z = scarfChains[s].d[i]; b.rotation.y = scarfChains[s].y[i]; }
        }
        // lantern pendulum
        const lt = clamp(-S.ax * faceSign * 0.02, -0.5, 0.5) + (rm ? 0 : Math.sin(f.time * 2.3 + 0.8) * 0.03 * idle) - lean * 0.6;
        S.lanternV += (-90 * (S.lantern - lt) - 11 * S.lanternV) * dt; S.lantern += S.lanternV * dt;
        byName.lantern.rotation.z = S.lantern;

        // ---- glow, flicker, hurt flash
        const fl = rm ? 1 : 1 + 0.12 * Math.sin(S.clock * 11) + 0.08 * Math.sin(S.clock * 17.3 + 1) + 0.05 * Math.sin(S.clock * 29);
        mats.glow.color.setScalar(clamp(fl, 0.7, 1.3));
        lanternHalo.material.opacity = 0.55 * fl; lanternHalo.scale.setScalar(0.5 * fl);
        mats.cloth.emissive.copy(sss).lerp(hurtColor, hurt); mats.cloth.emissiveIntensity = lerp(0.14, 0.75, hurt);
        mats.glaze.emissive.copy(sssGlaze).lerp(hurtColor, hurt); mats.glaze.emissiveIntensity = lerp(0.34, 0.8, hurt);

        // ---- glide veil
        const open = f.gliding && !f.pounding ? 1 : 0;
        S.veilV += (180 * (open - S.veilOpen) - 17 * S.veilV) * dt; S.veilOpen += S.veilV * dt;
        const vo = clamp(S.veilOpen, 0, 1.18);
        veil.visible = S.veilOpen > 0.02;
        if (veil.visible) {
            const tilt = clamp(-vxl * 0.018, -0.3, 0.3) + (rm ? 0 : Math.sin(S.clock * 2.1 + 0.6) * 0.07);
            S.veilTiltV += (-60 * (S.veilTilt - tilt) - 8 * S.veilTiltV) * dt; S.veilTilt += S.veilTiltV * dt;
            veil.scale.set(vo, 0.25 + 0.75 * vo, vo); veil.rotation.z = S.veilTilt; veil.rotation.x = rm ? 0 : Math.sin(S.clock * 1.7) * 0.05;
            veil.rotation.y = -S.yaw;
            veil.position.y = 1.68 + (rm ? 0 : Math.sin(S.clock * 2.1) * 0.012);
        }

        // ---- charge orb on the striking fist
        const charging = f.attack < 0 && f.charge > 0.04, heavyFlash = f.attack >= 0 && heavy && f.attack < 0.34;
        const orbSize = charging ? lerp(0.04, 0.11, f.charge) * (f.charge >= 1 && !rm ? 1 + 0.14 * Math.sin(S.clock * 34) : 1) : heavyFlash ? 0.12 * (1 - f.attack / 0.4) : 0;
        orb.visible = orbHalo.visible = orbSize > 0.004;
        if (orb.visible) {
            if (orb.parent !== hands[S.strike]) hands[S.strike].add(orb);
            orb.position.set(0.045, 0, 0); orb.scale.setScalar(orbSize);
            orbHalo.material.opacity = charging ? 0.2 + 0.3 * f.charge : 0.4;
            orbMat.color.copy(charging && f.charge >= 1 ? orbHot : orbCold);
        }
        S.first = false;
    }

    /** @param {THREE.Vector3} out */
    function handWorld(out) {
        const h = hands[S.strike];
        h.updateWorldMatrix(true, false);
        return out.setFromMatrixPosition(h.matrixWorld);
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (const g of Object.values(geos)) g.dispose();
        for (const m of Object.values(mats)) m.dispose();
        orbGeo.dispose(); orbMat.dispose(); orbHalo.material.dispose(); lanternHalo.material.dispose();
        veilGeo.dispose(); veilMat.dispose(); halo.dispose(); skeleton.dispose();
        root.removeFromParent();
    }

    // initial pose
    update({ grounded: true, vx: 0, vy: 0, facing: 1, wall: 0, wallRun: false, wallDir: 0, gliding: false, pounding: false, attack: -1, attackKind: 'light', charge: 0, landing: 0, hurt: 0, time: 0 }, 0);
    return { root, update, handWorld, dispose, triangles: Object.values(geos).reduce((n, g) => n + (g.index?.count ?? 0) / 3, 0) + (veilGeo.index?.count ?? 0) / 3, bones: byName };
}
