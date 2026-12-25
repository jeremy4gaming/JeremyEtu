// A whole course, as it is seen. What stands still is joined by stretches: a few draw calls for what is on screen. What
// moves, or goes away once taken, has its own mesh.
import * as THREE from 'three/webgpu';
import { computeBounds } from '../bounds.ts';
import { floorAt, hangs } from '../course.ts';
import type { LevelData, LevelObjectData } from '../course.ts';
import type { RaceObject } from '../gameplay.ts';
import type { Light } from '../light.ts';
import type { Theme } from '../themes.ts';
import { drawHalo, drawPad, drawPortal } from './devices.ts';
import { createFinishArch } from './finish.ts';
import { moveMesh, moverBuilder } from './movers.ts';
import { glow, light, matter, shining, solid } from './shapes.ts';
import type { Parts } from './shapes.ts';
import { drawBlock, drawGround, drawSpikes, paletteOf } from './walls.ts';
import type { Palette } from './walls.ts';

/** An object of the course, with its own mesh when it has one. */
export interface StageObject extends RaceObject {
    data: LevelObjectData;
    mesh: THREE.Object3D | null;
}

export interface Stage {
    group: THREE.Group;
    objects: StageObject[];
    /** They shine with the song. */
    light: THREE.MeshBasicMaterial;
    glow: THREE.MeshBasicMaterial;
}

/** Length of the stretches. */
const STRETCH = 32;
/** What moves farther than this from the runner is not seen. */
const SIGHT = 30;

function draw(object: LevelObjectData, objects: readonly LevelObjectData[], palette: Palette): Parts | null {
    switch (object.type) {
        case 'Ground':
        case 'Ceiling':
            return drawGround(object, palette);
        case 'Block':
            return drawBlock(object, palette);
        case 'Spike':
        case 'Stalactite':
            return drawSpikes(object);
        case 'Pad':
            return drawPad(object, hangs(object, objects));
        case 'Ring':
        case 'Saw':
            return drawHalo(object);
        case 'Coin':
        case 'BigCoin':
            return null;
        default:
            return drawPortal(object);
    }
}

export function buildStage({ objects, length }: LevelData, theme: Theme): Stage {
    const palette = paletteOf(theme);
    const stretches = new Map<number, Parts>();
    for (const object of objects) {
        const parts = draw(object, objects, palette);
        if (!parts) continue;
        const index = Math.floor(object.x / STRETCH);
        const stretch = stretches.get(index) ?? { solid: [], light: [], glow: [] };
        stretch.solid.push(...parts.solid);
        stretch.light.push(...parts.light);
        stretch.glow.push(...parts.glow);
        stretches.set(index, stretch);
    }

    const materials = { solid: matter({ roughness: 0.8 }), light: light(), glow: glow() };
    const group = new THREE.Group();
    for (const stretch of stretches.values()) {
        if (stretch.solid.length > 0) group.add(solid(stretch.solid, materials.solid));
        if (stretch.light.length > 0) group.add(shining(stretch.light, materials.light));
        if (stretch.glow.length > 0) group.add(shining(stretch.glow, materials.glow));
    }

    const buildMover = moverBuilder();
    const placed = objects.map((data) => ({ data, bounds: computeBounds(data), mesh: buildMover(data) }));
    const arch = createFinishArch(length, floorAt(objects, length), palette.edge);
    group.add(arch, ...placed.flatMap(({ mesh }) => mesh ?? []));
    return { group, objects: placed, light: materials.light, glow: materials.glow };
}

/** Moves the objects around this place, and lights the walls, in time with the song. */
export function animateStage(stage: Stage, center: number, beat: number, { flash }: Light) {
    stage.light.color.setScalar(1 + flash * 0.5);
    stage.glow.color.setScalar(0.8 + flash * 1.4);
    for (const { data, mesh } of stage.objects) {
        if (mesh?.visible && Math.abs(mesh.position.x - center) < SIGHT) moveMesh(data.type, mesh, beat, flash);
    }
}
