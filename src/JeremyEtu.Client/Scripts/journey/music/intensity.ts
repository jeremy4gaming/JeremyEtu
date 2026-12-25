// The layers over the score. A run asks for a level: the first adds a rolling harp, the second a high violin and short
// answers to the melody. A rise comes on the next beat; a fall waits until it has been asked for during a whole bar, then
// for a bar line. Flow and the storm have their own layers. Each one comes and goes note by note, in the volume of its
// notes: nothing starts again and nothing is cut.
import type { Engine } from './engine.ts';
import { STEPS_PER_BAR } from './score.ts';

export type Level = 0 | 1 | 2;

/** The volume of each layer, from 0 to 1. */
export interface Layers {
    arpeggio: number;
    descant: number;
    kit: number;
    pluck: number;
    pad: number;
    ostinato: number;
    heartbeat: number;
}
export const NO_LAYERS: Readonly<Layers> = {
    arpeggio: 0,
    descant: 0,
    kit: 0,
    pluck: 0,
    pad: 0,
    ostinato: 0,
    heartbeat: 0,
};

// Per step: in over half a bar, out over a whole one.
const RISE = 0.25;
const FALL = 0.125;

/** Between two changes of level, and before a fall is believed. */
export const PATIENCE = STEPS_PER_BAR;

/** In u/s. A steady dive keeps the first layer; whoever only lets go, at about 9, never has it. */
export const INTENSITY_SPEED = Object.freeze({ enter: 21, leave: 17.5 });

/** `previous` is the last answer: around a threshold, the layer does not flicker. */
export function intensityLevel(speed: number, multiplier: number, previous: Level): Level {
    if (multiplier >= 2) return 2;
    return speed >= (previous >= 1 ? INTENSITY_SPEED.leave : INTENSITY_SPEED.enter) ? 1 : 0;
}

export function setIntensity(e: Engine, speed: number, multiplier: number) {
    const level = intensityLevel(speed, multiplier, e.request.level);
    if (level !== e.request.level) e.request = { level, step: e.cursor.step, urgent: false };
}

/** A fall calms the score on the next beat. */
export function calm(e: Engine) {
    e.request = { level: 0, step: e.cursor.step, urgent: true };
}

/** Once per step, before its notes. */
export function advanceIntensity(e: Engine) {
    const { cursor, request } = e;
    const { step, level, levelStep } = cursor;
    const rises = request.level > level;
    const soon = rises || request.urgent;
    const onTime = step % (soon ? 2 : STEPS_PER_BAR) === 0;
    const settled = request.urgent || (rises && cursor.rising) || step - levelStep >= PATIENCE;
    if (request.level !== level && onTime && settled && (soon || step - request.step >= PATIENCE)) {
        cursor.level = request.level;
        cursor.levelStep = step;
        cursor.rising = rises;
    }
    cursor.layers = glide(cursor.layers, layersOf(e));
}

/** Where the layers are going. */
function layersOf({ cursor: { level }, flow, storm: { tension } }: Engine): Layers {
    const flowing = flow.gentle ? 0.6 : 1;
    return {
        arpeggio: level >= 1 ? 1 : 0,
        descant: level >= 2 ? 1 : 0,
        kit: flow.level >= 1 ? flowing : 0,
        pluck: flow.level >= 2 ? flowing : 0,
        pad: flow.level >= 3 ? flowing : 0,
        ostinato: tension >= 1 ? 1 : 0,
        heartbeat: tension >= 2 ? 1 : 0,
    };
}

function glide(from: Readonly<Layers>, to: Readonly<Layers>): Layers {
    const next = { ...from };
    for (const name of Object.keys(next) as (keyof Layers)[])
        next[name] =
            to[name] > from[name] ? Math.min(to[name], from[name] + RISE) : Math.max(to[name], from[name] - FALL);
    return next;
}
