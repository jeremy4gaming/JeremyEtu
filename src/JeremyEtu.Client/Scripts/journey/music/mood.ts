// How the game colours the score. The weather and the storm close its sound and soften its melody; Flow and the storm
// also bring layers of their own (intensity.ts).
import type { Engine } from './engine.ts';
import { TONE_OPEN } from './mix-bus.ts';

const TONE_DARK = 1800;
const TONE_STORM = 1500;

/** The danger from which the storm is heard in the score. */
const STORM_FROM = 0.4;

export type Mood = ReturnType<typeof moodOf>;
export type StormPressure = ReturnType<typeof stormOf>;

/** From the weather, both from 0 to 1. At 0.5, the score is as it is written. */
export function moodOf(brightness: number, density: number) {
    const dark = Math.max(0, 0.5 - brightness);
    const sparse = Math.max(0, 0.5 - density);
    return {
        brightness,
        density,
        lead: 1 - dark * 1.3,
        /** Of the voices that the score can do without. */
        extras: 1 - sparse * 1.2,
        /** Rain brings the rolling harp, however calm the run is. */
        arpeggio: Math.max(0, density - 0.5) * 1.2,
        room: 0.18 + sparse * 0.2,
        tone: TONE_OPEN * (TONE_DARK / TONE_OPEN) ** (dark * 2),
    };
}

/** `tension`: 1 when the front is near, 2 at the last chance. */
export function stormOf(danger: number, tension: number) {
    const near = Math.max(0, (danger - STORM_FROM) / (1 - STORM_FROM));
    return { danger, tension, lead: 1 - 0.35 * near, tone: TONE_OPEN * (TONE_STORM / TONE_OPEN) ** near };
}

/** The darker of the two. */
export function applyTone({ bus, mood, storm }: Engine, glide: number) {
    bus.setTone(Math.min(mood.tone, storm.tone), glide);
}

// These three are called on every image: only a change does something.

export function setMood(e: Engine, brightness: number, density: number) {
    if (brightness === e.mood.brightness && density === e.mood.density) return;
    e.mood = moodOf(brightness, density);
    applyTone(e, 0.9);
    if (e.phase === 'playing') e.bus.setRoom(e.mood.room);
}

/** `gentle` in the Voyage: softer, without the low thuds. */
export function setFlow(e: Engine, level: number, gentle: boolean) {
    if (level !== e.flow.level || gentle !== e.flow.gentle) e.flow = { level, gentle };
}

export function setStorm(e: Engine, danger: number, tension: number) {
    const { storm } = e;
    if (danger === storm.danger && tension === storm.tension) return;
    e.storm = stormOf(danger, tension);
    if (e.storm.tone !== storm.tone) applyTone(e, 0.5);
}
