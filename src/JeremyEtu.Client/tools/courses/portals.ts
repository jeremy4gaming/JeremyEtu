// The portals, and the surface on which a cube falls when gravity turns over.
import { WORLD } from '../../Scripts/immersive/config.ts';
import { STEPS_PER_BEAT } from '../../Scripts/immersive/gameplay.ts';
import type { ObjectData, Physics } from '../../Scripts/immersive/gameplay.ts';
import { required } from '../../Scripts/shared/required.ts';
import { signsOf } from './score.ts';
import type { Part } from './score.ts';
import type { Stage } from './stage.ts';
import { clearanceOf } from './terrain.ts';
import type { Surface } from './terrain.ts';

const WIDTH = 1.6;
const HEIGHT = 4;
/** Height that a cube falls when gravity turns over. */
const FALL = 5;

/** Turns the vehicle into the one of this part. */
export function enter(stage: Stage, part: Part) {
    const { mode = 'Cube', flipped = false } = part;
    const { terrain, side } = stage;
    const portals = changesFor(stage.physics, part);
    // A ball and a bolt go on from the side where they are.
    const stays = mode === 'Ball' || mode === 'Bolt';
    const left = stays || (side === -1) === flipped ? null : terrain.surface(side);
    if (left) portals.push({ type: 'GravityPortal', value: -side });
    if (stage.step === 0 && portals.length > 0) throw new Error('Nobody goes through a portal before the first step');
    pass(stage, portals);
    if (left) receive(stage, left);
}

/** The portals to another vehicle, another size, another speed. */
function changesFor(physics: Physics, part: Part) {
    const { mode = 'Cube', speed = WORLD.speed, size = WORLD.cube } = part;
    const portals: ObjectData[] = [];
    if (physics.mode !== mode) {
        const isHeld = mode === 'Ship' || mode === 'Dart';
        if (!isHeld && !signsOf(part).startsWith('.')) throw new Error('A press on a portal may come before it');
        portals.push({ type: `${mode}Portal` });
    }
    if (physics.size !== size) portals.push({ type: 'SizePortal', value: size });
    if (physics.speed !== speed) portals.push({ type: 'SpeedPortal', value: speed });
    return portals;
}

/** Gravity turns over; the vehicle leaves its surface for the other one, where it is before `end`. */
export function turnOver(stage: Stage, end: number) {
    const { terrain, side } = stage;
    const left = terrain.surface(side);
    pass(stage, [{ type: 'GravityPortal', value: -side }]);
    receive(stage, left, end);
}

/** The surface on which a vehicle falls once gravity has turned over: closer when it has to be there sooner. */
export function receive(stage: Stage, left: Surface, end = Number.POSITIVE_INFINITY) {
    const { terrain, physics, side, leeway } = stage;
    const { x, size, speed } = physics;
    if (terrain.find(side)) return;
    let height = FALL + size;
    if (end < stage.step + STEPS_PER_BEAT) {
        const last = stage.watch(stage.moment(), stage.button, end - leeway).bodies.at(-1);
        const reached = required(last, 'end of a fall');
        height = Math.floor(2 * Math.min(height, clearanceOf(reached, left) + size)) / 2;
    }
    terrain.lay(side, x - speed, left.height + left.side * height);
}

function pass(stage: Stage, portals: readonly ObjectData[]) {
    stage.meet(portals, { y: stage.physics.y - HEIGHT / 2, width: WIDTH, height: HEIGHT });
}
