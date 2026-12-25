// A course as the API sends it (App_Data/levels/immersive/*.json).
import { computeBounds } from './bounds.ts';
import { WORLD } from './config.ts';
import { MODES, openCourse } from './gameplay.ts';
import type { Course, Mode, ObjectData } from './gameplay.ts';

export type LevelObjectData = ObjectData & {
    x: number;
    y: number;
    width: number;
    height: number;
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
export const toCourse = ({ objects, length }: LevelData): Course =>
    openCourse(
        objects.map((data) => ({ data, bounds: computeBounds(data) })),
        length
    );

/** What a runner rides at this distance: nobody misses a portal. */
export function vehicleAt({ objects }: Course, x: number) {
    let mode: Mode = 'Cube';
    let size: number = WORLD.cube;
    let gravityDirection = 1;
    for (const { data, bounds } of objects) {
        if (bounds.left > x + size / 2) continue;
        if (data.type === 'SizePortal') size = data.value;
        else if (data.type === 'GravityPortal') gravityDirection = data.value;
        else if (data.type in MODES) mode = MODES[data.type as keyof typeof MODES];
    }
    return { mode, size, gravityDirection };
}

/** Height of the ground at this distance; that of the start line over a hole. */
export const floorAt = (objects: readonly LevelObjectData[], x: number) =>
    objects
        .filter((object) => object.type === 'Ground' && object.x <= x && object.x + object.width > x)
        .reduce((floor, { y, height }) => Math.max(floor, y + height), 0);

/** A pad under a ceiling throws down. */
export const hangs = ({ x, y, height }: LevelObjectData, objects: readonly LevelObjectData[]) =>
    objects.some(
        (wall) =>
            (wall.type === 'Ceiling' || wall.type === 'Block') &&
            Math.abs(wall.y - y - height) < 0.01 &&
            wall.x <= x &&
            wall.x + wall.width > x
    );
