import { required } from '../../shared/required.ts';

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
export interface GhostRecorder {
    interval: number;
    capacity: number;
    count: number;
    next: number;
    x: Float32Array;
    y: Float32Array;
    a: Float32Array;
}
export interface GhostMeta {
    seed?: number;
    levelId?: unknown;
    score?: unknown;
    distance?: unknown;
    seconds?: unknown;
}
export interface Ghost {
    v: number;
    seed: number;
    levelId: string;
    score: number;
    distance: number;
    seconds: number;
    dt: number;
    n: number;
    x: Float32Array;
    y: Float32Array;
    a: Float32Array;
}
export interface GhostPose {
    x: number;
    y: number;
    angle: number;
    done: boolean;
}
export interface GhostStorage {
    getItem?: Storage['getItem'];
    setItem?: Storage['setItem'];
}
const GHOST_VERSION = 1;
export const GHOST_INTERVAL = 0.1;
export const GHOST_MAX_BYTES = 60 * 1024;
const GHOST_KEY_PREFIX = 'horizons-ghost-';
const SAMPLE_BYTES = 5;
const HEADER_BUDGET = 320;
const GHOST_MAX_SAMPLES = Math.floor(((GHOST_MAX_BYTES - HEADER_BUDGET) * 3) / 4 / SAMPLE_BYTES);
const TAU = Math.PI * 2;
const LEVEL_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function createGhostRecorder({
    interval = GHOST_INTERVAL,
    maxSamples = GHOST_MAX_SAMPLES,
}: { interval?: number; maxSamples?: number } = {}): GhostRecorder {
    const capacity = Math.max(8, maxSamples | 0);
    return {
        interval,
        capacity,
        count: 0,
        next: 0,
        x: new Float32Array(capacity),
        y: new Float32Array(capacity),
        a: new Float32Array(capacity),
    };
}

export function resetGhostRecorder(recorder: GhostRecorder, interval = GHOST_INTERVAL) {
    recorder.interval = interval;
    recorder.count = 0;
    recorder.next = 0;
    return recorder;
}

function decimate(recorder: GhostRecorder) {
    const half = recorder.count >> 1;
    for (let i = 0; i < half; i++) {
        recorder.x[i] = required(recorder.x[i * 2], 'recorder.x');
        recorder.y[i] = required(recorder.y[i * 2], 'recorder.y');
        recorder.a[i] = required(recorder.a[i * 2], 'recorder.a');
    }
    recorder.count = half;
    recorder.interval *= 2;
    recorder.next = half * recorder.interval;
}

// Records while t crosses the next sample time (call it every frame or step). No allocation.
export function recordGhost(
    recorder: GhostRecorder | null | undefined,
    t: number,
    x: number,
    y: number,
    angle: number
) {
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

function symbol(index: number) {
    return ALPHABET.charAt(index);
}

function byteAt(bytes: Uint8Array, index: number) {
    return required(bytes[index], 'bytes');
}

function toBase64(bytes: Uint8Array) {
    let out = '';
    let i = 0;
    for (; i + 2 < bytes.length; i += 3) {
        const n = (byteAt(bytes, i) << 16) | (byteAt(bytes, i + 1) << 8) | byteAt(bytes, i + 2);
        out += symbol(n >> 18) + symbol((n >> 12) & 63) + symbol((n >> 6) & 63) + symbol(n & 63);
    }
    const rest = bytes.length - i;
    if (rest === 1) {
        const n = byteAt(bytes, i) << 16;
        out += symbol(n >> 18) + symbol((n >> 12) & 63) + '==';
    } else if (rest === 2) {
        const n = (byteAt(bytes, i) << 16) | (byteAt(bytes, i + 1) << 8);
        out += symbol(n >> 18) + symbol((n >> 12) & 63) + symbol((n >> 6) & 63) + '=';
    }
    return out;
}

function fromBase64(text: string) {
    const clean = text.replace(/=+$/, '');
    const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let buffer = 0,
        bits = 0,
        o = 0;
    for (let i = 0; i < clean.length; i++) {
        const code = clean.charCodeAt(i);
        const value = code < 128 ? required(LOOKUP[code], 'LOOKUP') : -1;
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

const clampInt = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)));

// -> string ≤ GHOST_MAX_BYTES (or null when there is nothing to store).
// meta: { seed, levelId, score, distance, seconds }.
export function encodeGhost(recorder: GhostRecorder | null | undefined, meta: GhostMeta = {}): string | null {
    if (!recorder || recorder.count < 2) return null;
    const count = recorder.count;
    const bytes = new Uint8Array(count * SAMPLE_BYTES);
    const view = new DataView(bytes.buffer);
    const x0 = Math.round(required(recorder.x[0], 'recorder.x') * 100) / 100;
    let previous = Math.round(x0 * 100);
    for (let i = 0; i < count; i++) {
        const o = i * SAMPLE_BYTES;
        const xq = Math.round(required(recorder.x[i], 'recorder.x') * 100);
        const dx = clampInt(xq - previous, 0, 65535);
        previous += dx; // decoder-side reconstruction: clamped drift never accumulates
        view.setUint16(o, dx, true);
        view.setInt16(o + 2, clampInt(required(recorder.y[i], 'recorder.y') * 100, -32768, 32767), true);
        const angle = ((required(recorder.a[i], 'recorder.a') % TAU) + TAU) % TAU;
        view.setUint8(o + 4, clampInt((angle / TAU) * 256, 0, 256) & 255);
    }
    const header = {
        v: GHOST_VERSION,
        seed: typeof meta.seed === 'number' && Number.isFinite(meta.seed) ? meta.seed >>> 0 : 0,
        levelId: typeof meta.levelId === 'string' && LEVEL_ID.test(meta.levelId) ? meta.levelId : '',
        score: Math.max(0, Math.floor(Number(meta.score) || 0)),
        distance: Math.max(0, Math.floor(Number(meta.distance) || 0)),
        seconds: Math.max(0, Math.round((Number(meta.seconds) || 0) * 10) / 10),
        dt: recorder.interval,
        n: count,
        x0,
    };
    const text = JSON.stringify({ ...header, d: toBase64(bytes) });
    return text.length <= GHOST_MAX_BYTES ? text : null;
}

// Décode les n échantillons (dx, y, a) à partir du flux binaire ; x repart de x0.
function decodeSamples(bytes: Uint8Array, n: number, x0: number) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const x = new Float32Array(n),
        y = new Float32Array(n),
        a = new Float32Array(n);
    let xq = Math.round(x0 * 100);
    for (let i = 0; i < n; i++) {
        const o = i * SAMPLE_BYTES;
        xq += view.getUint16(o, true);
        x[i] = xq / 100;
        y[i] = view.getInt16(o + 2, true) / 100;
        a[i] = (view.getUint8(o + 4) / 256) * TAU;
    }
    return { x, y, a };
}

// -> { v, seed, levelId, score, distance, seconds, dt, n, x, y, a (Float32Array) } | null (never throws).
export function decodeGhost(text: unknown): Ghost | null {
    try {
        if (typeof text !== 'string' || text.length > GHOST_MAX_BYTES) return null;
        const raw = JSON.parse(text);
        if (!raw || raw.v !== GHOST_VERSION || typeof raw.d !== 'string') return null;
        const n = raw.n | 0,
            dt = Number(raw.dt);
        if (!(n >= 2) || !(dt > 0) || !Number.isFinite(raw.x0)) return null;
        const bytes = fromBase64(raw.d);
        if (bytes.length < n * SAMPLE_BYTES) return null;
        const { x, y, a } = decodeSamples(bytes, n, raw.x0);
        return {
            v: raw.v,
            seed: raw.seed >>> 0,
            levelId: typeof raw.levelId === 'string' ? raw.levelId : '',
            score: Number(raw.score) || 0,
            distance: Number(raw.distance) || 0,
            seconds: Number(raw.seconds) || 0,
            dt,
            n,
            x,
            y,
            a,
        };
    } catch {
        return null;
    }
}

// Interpolated pose at run time t into `out` ({x, y, angle, done}); no allocation.
export function ghostPoseAt(ghost: Ghost, t: number, out: GhostPose) {
    const last = ghost.n - 1;
    const f = Math.max(0, t) / ghost.dt;
    const i = Math.min(last, Math.floor(f));
    const j = Math.min(last, i + 1);
    const k = i === j ? 0 : f - i;
    const x0 = required(ghost.x[i], 'ghost.x');
    const x1 = required(ghost.x[j], 'ghost.x');
    const y0 = required(ghost.y[i], 'ghost.y');
    const y1 = required(ghost.y[j], 'ghost.y');
    const a0 = required(ghost.a[i], 'ghost.a');
    const a1 = required(ghost.a[j], 'ghost.a');
    out.x = x0 + (x1 - x0) * k;
    out.y = y0 + (y1 - y0) * k;
    // Shortest way around the circle.
    let da = a1 - a0;
    if (da > Math.PI) da -= TAU;
    else if (da < -Math.PI) da += TAU;
    out.angle = a0 + da * k;
    out.done = f >= last;
    return out;
}

// ---------------------------------------------------------------- storage (injected Web Storage)
export function ghostKey(levelId: unknown): string | null {
    return typeof levelId === 'string' && LEVEL_ID.test(levelId) ? GHOST_KEY_PREFIX + levelId : null;
}

export function saveGhostText(storage: GhostStorage | null | undefined, levelId: unknown, text: unknown) {
    const key = ghostKey(levelId);
    if (!key || typeof text !== 'string' || text.length > GHOST_MAX_BYTES || typeof storage?.setItem !== 'function')
        return false;
    try {
        storage.setItem(key, text);
        return true;
    } catch {
        return false;
    }
}

export function loadGhost(storage: GhostStorage | null | undefined, levelId: unknown): Ghost | null {
    const key = ghostKey(levelId);
    if (!key || typeof storage?.getItem !== 'function') return null;
    let text: string | null;
    try {
        text = storage.getItem(key);
    } catch {
        return null;
    }
    const ghost = decodeGhost(text);
    return ghost && (!ghost.levelId || ghost.levelId === levelId) ? ghost : null;
}
