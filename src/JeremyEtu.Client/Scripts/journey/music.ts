// The score of Horizons: written step by step, played by an orchestra of recordings, and driven by the road ahead. Its
// parts are in ./music/.
import { accent, resolve, sting, type StingKind } from './music/cues.ts';
import { createEngine, dispose, pause, resume, start, stop, type Engine } from './music/engine.ts';
import { setMood, setStorm } from './music/mood.ts';
import type { Road } from './music/road.ts';
import { update } from './music/scheduler.ts';
import { themeOf } from './music/themes.ts';

export { loadBank, type BankLoading } from './music/bank.ts';
export type { Road } from './music/road.ts';
export type Music = ReturnType<typeof controls>;

export const createMusic = (...params: Parameters<typeof createEngine>) => controls(createEngine(...params));

export const controls = (e: Engine) => ({
    start: (calm: boolean) => start(e, calm),
    pause: () => pause(e),
    resume: () => resume(e),
    stop: () => stop(e),
    dispose: () => dispose(e),
    /** On every image of a run. `look` is asked for the road each time that a step is written. */
    update: (look: () => Road, muted: boolean) => update(e, look, muted),
    /** The landscape of the next run. During one, the road tells what comes. */
    setBiome: (id: string) => {
        e.wanted = themeOf(id);
    },
    getBiome: () => e.cursor.theme.id,
    setStorm: (danger: number, tension: number) => setStorm(e, danger, tension),
    setMood: (brightness: number) => setMood(e, brightness),
    accent: () => accent(e),
    sting: (kind: StingKind) => sting(e, kind),
    resolve: () => resolve(e),
    /** So that a rare sound stands out: `db` lower for `hold` seconds. */
    duck: (db: number, hold: number) => {
        if (e.phase === 'playing') e.bus.duck(db, hold);
    },
});
