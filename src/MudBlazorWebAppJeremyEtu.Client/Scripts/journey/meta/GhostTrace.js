// @ts-check
// Horizons 3.0 Flow V4 — ghost trace of the best Libre run (pure codec + an
// allocation-free recorder). Terrain is seeded per run, so a ghost is only
// meaningful on the same seed: the trace carries its seed and level id.
//
// Samples every GHOST_INTERVAL s of run time (x, y, angle), quantized:
//   dx  uint16  x advance since the previous sample, 1/100 u (≤ 655 u per sample)
//   y   int16   height, 1/100 u (±327 u)
//   a   uint8   board angle, 256 steps per turn
// 5 bytes per sample, base64 in a small JSON wrapper (localStorage is text).
// Size cap: GHOST_MAX_BYTES for the whole string. When the recorder reaches
// GHOST_MAX_SAMPLES it keeps every other sample and doubles its interval, so a
// run of any length fits (15 min at 10 Hz is 9 000 samples ≈ 60 KB).
/**
 * @typedef {{ interval: number, capacity: number, count: number, next: number, x: Float32Array, y: Float32Array, a: Float32Array }} GhostRecorder
 * @typedef {{ seed?: number, levelId?: unknown, score?: unknown, distance?: unknown, seconds?: unknown }} GhostMeta
 * @typedef {{ v: number, seed: number, levelId: string, score: number, distance: number, seconds: number, dt: number, n: number, x: Float32Array, y: Float32Array, a: Float32Array }} Ghost
 * @typedef {{ x: number, y: number, angle: number, done: boolean }} GhostPose
 * @typedef {{ getItem?: Storage['getItem'], setItem?: Storage['setItem'] }} GhostStorage
 */
export const GHOST_VERSION = 1;
export const GHOST_INTERVAL = 0.1;
export const GHOST_MAX_BYTES = 60 * 1024;
export const GHOST_KEY_PREFIX = 'horizons-ghost-';
const SAMPLE_BYTES = 5;
const HEADER_BUDGET = 320;
export const GHOST_MAX_SAMPLES = Math.floor(((GHOST_MAX_BYTES - HEADER_BUDGET) * 3 / 4) / SAMPLE_BYTES);
const TAU = Math.PI * 2;
const LEVEL_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

/**
 * @param {{ interval?: number, maxSamples?: number }} [options]
 * @returns {GhostRecorder}
 */
export function createGhostRecorder({ interval = GHOST_INTERVAL, maxSamples = GHOST_MAX_SAMPLES } = {}) {
    const capacity = Math.max(8, maxSamples | 0);
    return {
        interval, capacity, count: 0, next: 0,
        x: new Float32Array(capacity), y: new Float32Array(capacity), a: new Float32Array(capacity)
    };
}

/** @param {GhostRecorder} recorder @param {number} [interval] */
export function resetGhostRecorder(recorder, interval = GHOST_INTERVAL) {
    recorder.interval = interval;
    recorder.count = 0;
    recorder.next = 0;
    return recorder;
}

/** @param {GhostRecorder} recorder */
function decimate(recorder) {
    const half = recorder.count >> 1;
    for (let i = 0; i < half; i++) {
        recorder.x[i] = recorder.x[i * 2];
        recorder.y[i] = recorder.y[i * 2];
        recorder.a[i] = recorder.a[i * 2];
    }
    recorder.count = half;
    recorder.interval *= 2;
    recorder.next = half * recorder.interval;
}

// Records while t crosses the next sample time (call it every frame or step). No allocation.
/** @param {GhostRecorder | null | undefined} recorder @param {number} t @param {number} x @param {number} y @param {number} angle */
export function recordGhost(recorder, t, x, y, angle) {
    if (!recorder || !(t >= recorder.next) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (recorder.count >= recorder.capacity) decimate(recorder);
    const i = recorder.count++;
    recorder.x[i] = x;
    recorder.y[i] = y;
    recorder.a[i] = Number.isFinite(angle) ? angle : 0;
    recorder.next = recorder.count * recorder.interval;
    return true;
}

// ---------------------------------------------------------------- base64 (no Buffer / btoa dependency)
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i;

/** @param {Uint8Array} bytes */
function toBase64(bytes) {
    let out = '';
    let i = 0;
    for (; i + 2 < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
        out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
    }
    const rest = bytes.length - i;
    if (rest === 1) {
        const n = bytes[i] << 16;
        out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + '==';
    } else if (rest === 2) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
        out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + '=';
    }
    return out;
}

/** @param {string} text */
function fromBase64(text) {
    const clean = text.replace(/=+$/, '');
    const bytes = new Uint8Array(Math.floor(clean.length * 3 / 4));
    let buffer = 0, bits = 0, o = 0;
    for (let i = 0; i < clean.length; i++) {
        const code = clean.charCodeAt(i);
        const value = code < 128 ? LOOKUP[code] : -1;
        if (value < 0) throw new TypeError('invalid base64');
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            if (o < bytes.length) bytes[o++] = (buffer >> bits) & 255;
        }
    }
    return bytes;
}

/** @param {number} value @param {number} min @param {number} max */
const clampInt = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));

// -> string ≤ GHOST_MAX_BYTES (or null when there is nothing to store).
// meta: { seed, levelId, score, distance, seconds }.
/** @param {GhostRecorder | null | undefined} recorder @param {GhostMeta} [meta] @returns {string | null} */
export function encodeGhost(recorder, meta = {}) {
    if (!recorder || recorder.count < 2) return null;
    const count = recorder.count;
    const bytes = new Uint8Array(count * SAMPLE_BYTES);
    const view = new DataView(bytes.buffer);
    const x0 = Math.round(recorder.x[0] * 100) / 100;
    let previous = Math.round(x0 * 100);
    for (let i = 0; i < count; i++) {
        const o = i * SAMPLE_BYTES;
        const xq = Math.round(recorder.x[i] * 100);
        const dx = clampInt(xq - previous, 0, 65535);
        previous += dx;   // decoder-side reconstruction: clamped drift never accumulates
        view.setUint16(o, dx, true);
        view.setInt16(o + 2, clampInt(recorder.y[i] * 100, -32768, 32767), true);
        const angle = ((recorder.a[i] % TAU) + TAU) % TAU;
        view.setUint8(o + 4, clampInt(angle / TAU * 256, 0, 256) & 255);
    }
    const header = {
        v: GHOST_VERSION,
        seed: typeof meta.seed === 'number' && Number.isFinite(meta.seed) ? meta.seed >>> 0 : 0,
        levelId: typeof meta.levelId === 'string' && LEVEL_ID.test(meta.levelId) ? meta.levelId : '',
        score: Math.max(0, Math.floor(Number(meta.score) || 0)),
        distance: Math.max(0, Math.floor(Number(meta.distance) || 0)),
        seconds: Math.max(0, Math.round((Number(meta.seconds) || 0) * 10) / 10),
        dt: recorder.interval, n: count, x0
    };
    const text = JSON.stringify({ ...header, d: toBase64(bytes) });
    return text.length <= GHOST_MAX_BYTES ? text : null;
}

// -> { v, seed, levelId, score, distance, seconds, dt, n, x, y, a (Float32Array) } | null (never throws).
/** @param {unknown} text @returns {Ghost | null} */
export function decodeGhost(text) {
    try {
        if (typeof text !== 'string' || text.length > GHOST_MAX_BYTES) return null;
        const raw = JSON.parse(text);
        if (!raw || raw.v !== GHOST_VERSION || typeof raw.d !== 'string') return null;
        const n = raw.n | 0, dt = Number(raw.dt);
        if (!(n >= 2) || !(dt > 0) || !Number.isFinite(raw.x0)) return null;
        const bytes = fromBase64(raw.d);
        if (bytes.length < n * SAMPLE_BYTES) return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const x = new Float32Array(n), y = new Float32Array(n), a = new Float32Array(n);
        let xq = Math.round(raw.x0 * 100);
        for (let i = 0; i < n; i++) {
            const o = i * SAMPLE_BYTES;
            xq += view.getUint16(o, true);
            x[i] = xq / 100;
            y[i] = view.getInt16(o + 2, true) / 100;
            a[i] = view.getUint8(o + 4) / 256 * TAU;
        }
        return { v: raw.v, seed: raw.seed >>> 0, levelId: typeof raw.levelId === 'string' ? raw.levelId : '',
            score: Number(raw.score) || 0, distance: Number(raw.distance) || 0, seconds: Number(raw.seconds) || 0,
            dt, n, x, y, a };
    } catch {
        return null;
    }
}

// Interpolated pose at run time t into `out` ({x, y, angle, done}); no allocation.
/** @param {Ghost} ghost @param {number} t @param {GhostPose} out */
export function ghostPoseAt(ghost, t, out) {
    const last = ghost.n - 1;
    const f = Math.max(0, t) / ghost.dt;
    const i = Math.min(last, Math.floor(f));
    const j = Math.min(last, i + 1);
    const k = i === j ? 0 : f - i;
    out.x = ghost.x[i] + (ghost.x[j] - ghost.x[i]) * k;
    out.y = ghost.y[i] + (ghost.y[j] - ghost.y[i]) * k;
    // Shortest way around the circle.
    let da = ghost.a[j] - ghost.a[i];
    if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU;
    out.angle = ghost.a[i] + da * k;
    out.done = f >= last;
    return out;
}

// ---------------------------------------------------------------- storage (injected Web Storage)
/** @param {unknown} levelId @returns {string | null} */
export function ghostKey(levelId) {
    return typeof levelId === 'string' && LEVEL_ID.test(levelId) ? GHOST_KEY_PREFIX + levelId : null;
}

/** @param {GhostStorage | null | undefined} storage @param {unknown} levelId @param {unknown} text */
export function saveGhostText(storage, levelId, text) {
    const key = ghostKey(levelId);
    if (!key || typeof text !== 'string' || text.length > GHOST_MAX_BYTES || typeof storage?.setItem !== 'function') return false;
    try { storage.setItem(key, text); return true; } catch { return false; }
}

/** @param {GhostStorage | null | undefined} storage @param {unknown} levelId @returns {Ghost | null} */
export function loadGhost(storage, levelId) {
    const key = ghostKey(levelId);
    if (!key || typeof storage?.getItem !== 'function') return null;
    let text;
    try { text = storage.getItem(key); } catch { return null; }
    const ghost = decodeGhost(text);
    return ghost && (!ghost.levelId || ghost.levelId === levelId) ? ghost : null;
}
