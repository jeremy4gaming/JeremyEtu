// How the sky colours the score: dark weather and the storm of a Libre run close its sound, and the storm brings drums of
// its own (themes.ts).
import type { Engine } from './engine.ts';
import { TONE_OPEN } from './mix-bus.ts';

const TONE_DARK = 1800;
const TONE_STORM = 1500;

/** The danger from which the storm is heard in the score. */
const STORM_FROM = 0.4;

export type Storm = ReturnType<typeof stormOf>;

/** From the weather, from 0 to 1. From 0.5 up, the sound is open. */
const toneOf = (brightness: number) => TONE_OPEN * (TONE_DARK / TONE_OPEN) ** (Math.max(0, 0.5 - brightness) * 2);

/** `tension`: 1 when the front is near, 2 at the last chance. */
export function stormOf(danger: number, tension: number) {
    const near = Math.max(0, (danger - STORM_FROM) / (1 - STORM_FROM));
    return { danger, tension, tone: TONE_OPEN * (TONE_STORM / TONE_OPEN) ** near };
}

/** The darker of the two. */
export function applyTone({ bus, brightness, storm }: Engine, glide: number) {
    bus.setTone(Math.min(toneOf(brightness), storm.tone), glide);
}

// These two are called on every image: only a change does something.

export function setMood(e: Engine, brightness: number) {
    if (brightness === e.brightness) return;
    e.brightness = brightness;
    applyTone(e, 0.9);
}

export function setStorm(e: Engine, danger: number, tension: number) {
    const { storm } = e;
    if (danger === storm.danger && tension === storm.tension) return;
    e.storm = stormOf(danger, tension);
    if (e.storm.tone !== storm.tone) applyTone(e, 0.5);
}
