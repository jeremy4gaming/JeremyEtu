// A course as the API sends it: every object that is drawn, and the length to run (App_Data/levels/*.json).
import type { Course, ObjectData } from './gameplay.ts';
import { computeBounds } from './util.ts';

export interface LevelObjectData extends ObjectData {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
}

export interface LevelData {
    metadata: { id: string; name: string; difficulty: number; length: number; theme?: string };
    objects: LevelObjectData[];
}

/** What the rules need of a course. */
export const toCourse = ({ metadata, objects }: LevelData): Course => ({
    objects: objects.map((data) => ({ data, bounds: computeBounds(data) })),
    length: metadata.length,
});

/** Colours of a theme (themes.ts). */
export interface VisualProfile {
    kind: string;
    sky: string;
    horizon: string;
    /** Colour of the sky at the horizon, when the theme needs one of its own. */
    haze?: string;
    accent: string;
    secondary: string;
    fog: number;
}
