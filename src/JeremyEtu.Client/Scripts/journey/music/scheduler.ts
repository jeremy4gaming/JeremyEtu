// Hands the steps over to the audio clock, a moment before they are heard.
import { playStep } from './arrangement.ts';
import { forgetHeard, type Engine } from './engine.ts';
import { advanceIntensity } from './intensity.ts';
import { driveOf, notesAt, pulseOf } from './score.ts';
import { advanceTransition } from './transition.ts';

/** In seconds: longer than a slow image, too short for the score to answer late. */
const AHEAD = 0.17;
/** The page stood still for longer than that: the phrase goes on from now, instead of catching up. */
const LATE = 0.2;

/** On every image of a run. */
export function update(e: Engine, speed: number, airborne: boolean, muted: boolean) {
    if (e.phase !== 'playing') return;
    if (muted && !e.muted) e.voices.silence();
    e.muted = muted;
    const now = e.context.currentTime;
    if (e.cursor.time < now - LATE) e.cursor.time = now + 0.02;
    forgetHeard(e);
    while (e.cursor.time < now + AHEAD) scheduleStep(e, driveOf(speed), airborne);
}

function scheduleStep(e: Engine, drive: number, airborne: boolean) {
    const before = e.cursor;
    const cursor = { ...before };
    e.cursor = cursor;
    const { thin, tempo } = advanceTransition(e);
    advanceIntensity(e);
    const { theme, time, step, origin } = cursor;
    const notes = notesAt(theme, step - origin);
    e.pulse = pulseOf(tempo, drive);
    e.queue.push({ before, theme, bar: notes.bar });
    if (!e.muted) playStep(e, { notes, at: time, pulse: e.pulse, keep: 1 - thin, drive, airborne });
    cursor.step++;
    cursor.time += e.pulse;
}
