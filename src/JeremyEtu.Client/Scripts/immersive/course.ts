// A course as the API sends it, with every object that is drawn (App_Data/levels/immersive/*.json).
import type { Course, ObjectData } from './gameplay.ts';
import { computeBounds } from './bounds.ts';

export type LevelObjectData = ObjectData & {
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
};

export interface LevelData {
    id: string;
    name: string;
    difficulty: number;
    /** Where the finish line is. */
    length: number;
    theme: string;
    objects: LevelObjectData[];
}

/** What the rules need of a course. */
export const toCourse = ({ objects, length }: LevelData): Course => ({
    objects: objects.map((data) => ({ data, bounds: computeBounds(data) })),
    length,
});
