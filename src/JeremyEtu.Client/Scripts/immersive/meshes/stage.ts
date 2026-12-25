// A whole course, as it is seen. What stands still is joined by stretches: a few draw calls for what is on screen. What
// moves, or goes away once taken, has its own mesh.
import * as THREE from 'three/webgpu';
import { computeBounds } from '../bounds.ts';
import { floorAt, hangs } from '../course.ts';
import type { LevelData, LevelObjectData } from '../course.ts';
import type { RaceObject } from '../gameplay.ts';
import type { Light } from '../light.ts';
import type { Theme } from '../themes.ts';
import { decorate } from './decor.ts';
import { drawHalo, drawPad, drawPortal } from './devices.ts';
import { createFinishArch } from './finish.ts';
import { moveMesh, moverBuilder } from './movers.ts';
import { awayFrom, createCoursePaint, settle } from './paint.ts';
import type { Place, Sight } from './paint.ts';
import { shining, solid } from './shapes.ts';
import type { Parts } from './shapes.ts';
import { drawBlock, drawGround, drawSpikes, paletteOf } from './walls.ts';
import type { Holder, Palette } from './walls.ts';

/** An object of the course, with its own mesh when it has one. */
export interface StageObject extends RaceObject {
    data: LevelObjectData;
    mesh: THREE.Object3D | null;
    place: Place;
}

export interface Stage {
    group: THREE.Group;
    objects: StageObject[];
    paint: ReturnType<typeof createCoursePaint>;
}

/** Length of the stretches. */
const STRETCH = 32;
/** Units from which things come on screen. */
const RISE = 5;
/** Half the room that the largest thing with its own mesh takes. */
const MARGIN = 3;
/** The top of the screen, wherever the runner is. */
const SKY = 24;

const isAt = (place: number, other: number) => Math.abs(place - other) < 0.01;

const isWall = ({ type }: LevelObjectData) => type === 'Ground' || type === 'Ceiling' || type === 'Block';

/** What hangs from a ceiling comes from above. */
const placeOf = (object: LevelObjectData, objects: readonly LevelObjectData[]): Place => ({
    left: object.x,
    right: object.x + object.width,
    rise: object.type === 'Ceiling' || object.type === 'Stalactite' || hangs(object, objects) ? -RISE : RISE,
});

/** Nothing holds a block that stands or hangs. One that spikes hang from is held from above: runners go under it. */
function holderOf(block: LevelObjectData, objects: readonly LevelObjectData[]): Holder {
    const { x, y, width } = block;
    const across = objects.filter((other) => other !== block && other.x < x + width && other.x + other.width > x);
    if (hangs(block, objects)) return null;
    if (across.some((other) => isWall(other) && isAt(other.y + other.height, y))) return null;
    if (across.some((other) => other.type === 'Stalactite' && isAt(other.y + other.height, y))) {
        return { kind: 'chains', to: y + SKY };
    }
    const floor = floorAt(objects, x + width / 2);
    return floor < y ? { kind: 'posts', to: floor } : null;
}

/** The ends of a ground, or of a ceiling, where nothing goes on at the same height. */
const edgesOf = ({ type, x, y, width, height }: LevelObjectData, objects: readonly LevelObjectData[]) =>
    [x, x + width].filter(
        (end) =>
            !objects.some(
                (other) =>
                    other.type === type &&
                    (type === 'Ground' ? isAt(other.y + other.height, y + height) : isAt(other.y, y)) &&
                    isAt(end === x ? other.x + other.width : other.x, end)
            )
    );

function draw(object: LevelObjectData, objects: readonly LevelObjectData[], palette: Palette): Parts | null {
    switch (object.type) {
        case 'Ground':
        case 'Ceiling':
            return drawGround(object, palette, edgesOf(object, objects));
        case 'Block':
            return drawBlock(object, palette, holderOf(object, objects));
        case 'Spike':
        case 'Stalactite':
            return drawSpikes(object);
        case 'Pad':
        case 'GravityPad':
            return drawPad(object, hangs(object, objects));
        case 'Ring':
        case 'GravityRing':
        case 'Saw':
            return drawHalo(object);
        case 'Coin':
        case 'BigCoin':
            return null;
        default:
            return drawPortal(object);
    }
}

export function buildStage(level: LevelData, theme: Theme): Stage {
    const { objects, length } = level;
    const palette = paletteOf(theme);
    const paint = createCoursePaint();
    const stretches = new Map<number, Parts>();
    const lay = (parts: Parts, place: Place, turns: boolean) => {
        const index = Math.floor(place.left / STRETCH);
        const stretch = stretches.get(index) ?? { solid: [], light: [], glow: [] };
        for (const kind of ['solid', 'light', 'glow'] as const) {
            stretch[kind].push(...parts[kind].map((part) => settle(part, place, turns)));
        }
        stretches.set(index, stretch);
    };
    for (const object of objects) {
        const parts = draw(object, objects, palette);
        if (parts) lay(parts, placeOf(object, objects), isWall(object));
    }
    for (const { parts, x, side } of decorate(level, theme, palette)) {
        lay(parts, { left: x - 1, right: x + 1, rise: side * RISE }, true);
    }

    const { materials } = paint;
    const group = new THREE.Group();
    for (const stretch of stretches.values()) {
        if (stretch.solid.length > 0) group.add(solid(stretch.solid, materials.solid));
        if (stretch.light.length > 0) group.add(shining(stretch.light, materials.light));
        if (stretch.glow.length > 0) group.add(shining(stretch.glow, materials.glow));
    }

    const buildMover = moverBuilder();
    const placed = objects.map((data) => ({
        data,
        bounds: computeBounds(data),
        mesh: buildMover(data),
        place: placeOf(data, objects),
    }));
    const arch = createFinishArch(length, floorAt(objects, length), palette.edge);
    group.add(arch, ...placed.flatMap(({ mesh }) => mesh ?? []));
    return { group, objects: placed, paint };
}

/** What the screen shows moves in time with the song, and takes its light. */
export function animateStage({ paint, objects }: Stage, sight: Sight, beat: number, light: Light) {
    paint.show(light, sight);
    for (const { data, mesh, place } of objects) {
        if (!mesh?.visible || Math.abs(mesh.position.x - sight.x) > sight.width / 2 + MARGIN) continue;
        moveMesh(data.type, mesh, beat, light.flash);
        mesh.position.y = data.y + data.height / 2 - awayFrom(place, sight);
    }
}
