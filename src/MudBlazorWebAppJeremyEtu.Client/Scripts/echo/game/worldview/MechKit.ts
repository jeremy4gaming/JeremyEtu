// Mechanism art from the Blender-built mechs.glb (tools/blender/mechs.py): the arena gate, the chase wall of each
// world, the forge nozzle / storm rod under a timed jet, and the marks of a wall that can be run up.
// Every piece is optional: without the model the game keeps the painted-primitive versions.
import * as THREE from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { stylize } from '../Look.ts';
import type { Level } from '../Simulation.ts';

export type MechModel = GLTF;

// The chase wall of each world, as a 4 m tall slice repeated up the screen.
export const CHASE_THEME = Object.freeze({
    jardins: { node: 'BrambleWall', haze: '255,70,30', shade: '8,4,14', glow: '#ff5a3a' },
    marees: { node: 'WaveWall', haze: '120,230,240', shade: '4,28,44', glow: '#9ff0ff' },
    orage: { node: 'StormWall', haze: '150,110,255', shade: '10,4,28', glow: '#b48cff' },
});
export type ChaseTheme = (typeof CHASE_THEME)[keyof typeof CHASE_THEME];

export function chaseTheme(level: Level): ChaseTheme {
    return CHASE_THEME[level.theme as keyof typeof CHASE_THEME] ?? CHASE_THEME.jardins;
}

export const SLICE_HEIGHT = 4;
// Where the front of the model sits relative to its origin: the wall's collision edge is the group's x.
export const SLICE_FRONT = 1.1;

// A styled copy of a node, without shadows (the pieces are small or drawn over the scene).
export function spawnMech(model: MechModel, name: string, { outline = true, thickness = 0.02 } = {}) {
    const node = model.scene.getObjectByName(name);
    if (!node) return null;
    const copy = clone(node);
    stylize(copy, { outline, thickness });
    copy.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.frustumCulled = false;
        }
    });
    return copy;
}

// A column of repeated slices; returns the slices so the caller can make them breathe.
export function buildWallSlices(model: MechModel, name: string, parent: THREE.Group, count = 7, from = -12) {
    const slices: THREE.Object3D[] = [];
    for (let index = 0; index < count; index++) {
        const slice = spawnMech(model, name, { outline: false });
        if (!slice) return slices;
        slice.position.set(-SLICE_FRONT, from + index * SLICE_HEIGHT, 0);
        slice.scale.set(1, 1, 1.5);
        slice.rotation.y = index % 2 ? 0.05 : -0.04;
        parent.add(slice);
        slices.push(slice);
    }
    return slices;
}

// Little glowing runes along the left edge of every marked wall: the route, readable from far away.
export function buildClimbMarks(model: MechModel, level: Level, parent: THREE.Object3D) {
    const marks: THREE.Object3D[] = [];
    for (const platform of level.platforms) {
        if (!platform.runnable) continue;
        const top = platform.y + platform.h;
        const face = platform.face ?? Math.min(7, top);
        for (let height = top - face + 0.7; height < top - 0.3; height += 1.25) {
            const mark = spawnMech(model, 'ClimbMark', { outline: false });
            if (!mark) return marks;
            mark.position.set(platform.x - 0.42, height, 2.2);
            mark.userData['dynamic'] = true;
            mark.userData['seed'] = platform.x + height;
            parent.add(mark);
            marks.push(mark);
        }
    }
    return marks;
}
