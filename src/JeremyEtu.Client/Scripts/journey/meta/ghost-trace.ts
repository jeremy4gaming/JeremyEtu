// The trace of a run of Libre, which rides again as a ghost on the same terrain: where the rider was, and the angle of
// the board, ten times a second.
//
// The browser keeps the one of the best score of each landscape, as text: five bytes a sample, in base64, so 60 KB at
// most. A run too long for that keeps one sample in two, as many times as it takes.
import { required } from '../../shared/required.ts';
import { TURN } from '../../shared/math.ts';
import type { SaveStorage } from './save.ts';

export interface GhostTrace {
    /** Seconds between two samples. */
    interval: number;
    count: number;
    x: Float32Array;
    y: Float32Array;
    /** Of the board, in radians. */
    angle: Float32Array;
}

export interface Ghost extends GhostTrace {
    /** Of its terrain. */
    seed: number;
    /** In metres. */
    distance: number;
}

export const GHOST_INTERVAL = 0.1;
export const GHOST_MAX_SAMPLES = 9000;

export const createTrace = (samples = GHOST_MAX_SAMPLES): GhostTrace => ({
    interval: GHOST_INTERVAL,
    count: 0,
    x: new Float32Array(samples),
    y: new Float32Array(samples),
    angle: new Float32Array(samples),
});

const at = (values: Float32Array, index: number) => required(values[index], 'sample');

/** Adds a sample when one is due, and tells whether it did. */
export function recordPose(trace: GhostTrace, t: number, x: number, y: number, angle: number) {
    if (t < trace.count * trace.interval) return false;
    if (trace.count === trace.x.length) keepOneInTwo(trace);
    trace.x[trace.count] = x;
    trace.y[trace.count] = y;
    trace.angle[trace.count] = angle;
    trace.count++;
    return true;
}

function keepOneInTwo(trace: GhostTrace) {
    trace.count >>= 1;
    trace.interval *= 2;
    for (const values of [trace.x, trace.y, trace.angle])
        for (let index = 0; index < trace.count; index++) values[index] = at(values, index * 2);
}

/** Where it is `t` seconds after the start. Null once it has reached its end. */
export function ghostPoseAt({ interval, count, x, y, angle }: GhostTrace, t: number) {
    const from = Math.floor(t / interval);
    if (from >= count - 1) return null;
    const share = t / interval - from;
    const mix = (values: Float32Array) => at(values, from) + (at(values, from + 1) - at(values, from)) * share;
    const turned = at(angle, from + 1) - at(angle, from);
    return {
        x: mix(x),
        y: mix(y),
        // The short way round.
        angle: at(angle, from) + (turned - TURN * Math.round(turned / TURN)) * share,
    };
}

interface StoredGhost {
    v: number;
    seed: number;
    distance: number;
    /** Seconds between two samples. */
    dt: number;
    /** Where it starts. */
    x0: number;
    d: string;
}
const VERSION = 1;

// In a sample: how far it went since the last one and its height, in hundredths of a unit, then the angle, in 256 steps.
const SAMPLE_BYTES = 5;
const hundredths = (value: number) => Math.round(value * 100);

export function encodeGhost({ interval, count, x, y, angle }: GhostTrace, seed: number, distance: number) {
    const samples = new DataView(new ArrayBuffer(count * SAMPLE_BYTES));
    const start = hundredths(at(x, 0));
    let last = start;
    for (let index = 0; index < count; index++) {
        const offset = index * SAMPLE_BYTES,
            reached = hundredths(at(x, index));
        samples.setUint16(offset, reached - last, true);
        samples.setInt16(offset + 2, hundredths(at(y, index)), true);
        samples.setUint8(offset + 4, Math.round((at(angle, index) / TURN) * 256));
        last = reached;
    }
    const d = btoa(String.fromCharCode(...new Uint8Array(samples.buffer)));
    return JSON.stringify({ v: VERSION, seed, distance, dt: interval, x0: start / 100, d } satisfies StoredGhost);
}

/** Null when the text is not a ghost of this version. */
export function decodeGhost(text: string): Ghost | null {
    try {
        const { v, seed, distance, dt, x0, d } = JSON.parse(text) as StoredGhost;
        if (v !== VERSION) return null;
        const samples = new DataView(Uint8Array.from(atob(d), (character) => character.charCodeAt(0)).buffer);
        const count = Math.floor(samples.byteLength / SAMPLE_BYTES);
        const trace = { ...createTrace(count), interval: dt, count };
        let reached = hundredths(x0);
        for (let index = 0; index < count; index++) {
            const offset = index * SAMPLE_BYTES;
            reached += samples.getUint16(offset, true);
            trace.x[index] = reached / 100;
            trace.y[index] = samples.getInt16(offset + 2, true) / 100;
            trace.angle[index] = (samples.getUint8(offset + 4) / 256) * TURN;
        }
        return { ...trace, seed, distance };
    } catch {
        return null;
    }
}

const keyOf = (levelId: string) => `horizons-ghost-${levelId}`;

export const loadGhost = (storage: SaveStorage, levelId: string) =>
    decodeGhost(storage.getItem(keyOf(levelId)) ?? 'null');

/** Tells whether the browser had room for it. */
export function saveGhost(storage: SaveStorage, levelId: string, text: string) {
    try {
        storage.setItem(keyOf(levelId), text);
        return true;
    } catch {
        return false;
    }
}
