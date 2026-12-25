// The score of Horizons: written step by step, played by a small Web Audio ensemble, and driven by the run. Its parts are
// in ./music/.
import { accent, resolve, sting, type StingKind } from './music/cues.ts';
import { createEngine, dispose, pause, resume, start, stop, type Engine } from './music/engine.ts';
import { setIntensity } from './music/intensity.ts';
import { setFlow, setMood, setStorm } from './music/mood.ts';
import { update } from './music/scheduler.ts';
import { themeOf } from './music/themes.ts';

export type Music = ReturnType<typeof controls>;

export const createMusic = (...params: Parameters<typeof createEngine>) => controls(createEngine(...params));

export const controls = (e: Engine) => ({
    start: () => start(e),
    pause: () => pause(e),
    resume: () => resume(e),
    stop: () => stop(e),
    dispose: () => dispose(e),
    /** On every image of a run. */
    update: (speed: number, airborne: boolean, muted: boolean) => update(e, speed, airborne, muted),
    /** The landscape whose theme plays: at once for the next run, with a transition during one. */
    setBiome: (id: string) => {
        e.wanted = themeOf(id);
    },
    getBiome: () => e.cursor.theme.id,
    setIntensity: (speed: number, multiplier: number) => setIntensity(e, speed, multiplier),
    setFlow: (level: number, gentle: boolean) => setFlow(e, level, gentle),
    setStorm: (danger: number, tension: number) => setStorm(e, danger, tension),
    setMood: (brightness: number, density: number) => setMood(e, brightness, density),
    accent: () => accent(e),
    sting: (kind: StingKind) => sting(e, kind),
    resolve: () => resolve(e),
    /** So that a rare sound stands out: `db` lower for `hold` seconds. */
    duck: (db: number, hold: number) => {
        if (e.phase === 'playing') e.bus.duck(db, hold);
    },
});
