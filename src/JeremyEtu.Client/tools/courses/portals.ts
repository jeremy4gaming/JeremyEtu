// The portals, and the surface on which a cube falls when gravity turns over.
import { WORLD } from '../../Scripts/immersive/config.ts';
import type { ObjectData } from '../../Scripts/immersive/gameplay.ts';
import type { Part } from './score.ts';
import type { Stage } from './stage.ts';
import { standOn } from './terrain.ts';

const WIDTH = 1.6;
const HEIGHT = 4;
/** Height that a cube falls when gravity turns over. */
const FALL = 5;

/** Turns the vehicle into the one of this part. */
export function enter(stage: Stage, { mode = 'Cube', speed = WORLD.speed, size = WORLD.cube, flipped }: Part) {
    const { physics } = stage;
    const portals: ObjectData[] = [];
    if (physics.mode !== mode) portals.push({ type: `${mode}Portal` });
    if (physics.size !== size) portals.push({ type: 'SizePortal', value: size });
    if (physics.speed !== speed) portals.push({ type: 'SpeedPortal', value: speed });
    pass(stage, portals);
    // A ball goes on from the side where it is.
    if (mode !== 'Ball' && (stage.side === -1) !== (flipped ?? false)) turnOver(stage);
}

/** Gravity turns over; the vehicle leaves its surface for the other one. */
export function turnOver(stage: Stage) {
    const { terrain, physics, side } = stage;
    const { x, size, speed } = physics;
    const left = terrain.surface(side);
    pass(stage, [{ type: 'GravityPortal', value: -side }]);
    if (terrain.find(stage.side)) return;
    const { y, height } = standOn(left, FALL + size);
    terrain.lay(stage.side, x - speed, side === 1 ? y + height : y);
}

function pass(stage: Stage, portals: readonly ObjectData[]) {
    stage.meet(portals, { y: stage.physics.y - HEIGHT / 2, width: WIDTH, height: HEIGHT });
}
