// What moves on a course, or leaves it once taken: each one has its own mesh, and moves in time with the song.
import * as THREE from 'three/webgpu';
import { TURN } from '../../shared/math.ts';
import type { LevelObjectData } from '../course.ts';
import type { ObjectType } from '../gameplay.ts';
import { GOLD, colorOf } from './devices.ts';
import { DANGER } from './walls.ts';
import { INK, WHITE, ellipse, extruded, glow, halo, painted, plain, polygon, shade, shining, tint } from './shapes.ts';

function blade(radius: number) {
    const teeth = Math.round(8 + radius * 6);
    const corners = Array.from({ length: teeth }, (_, index) => {
        const at = (share: number, distance: number) => {
            const angle = ((index + share) / teeth) * TURN;
            return [Math.cos(angle) * distance, Math.sin(angle) * distance] as const;
        };
        return [at(0, radius * 0.76), at(0.72, radius)] as const;
    }).flat();
    const shape = polygon(...corners);
    for (let index = 0; index < 4; index += 1) {
        const angle = (index / 4) * TURN;
        const hole = new THREE.Path();
        hole.absarc(Math.cos(angle) * radius * 0.42, Math.sin(angle) * radius * 0.42, radius * 0.13, 0, TURN);
        shape.holes.push(hole);
    }
    return extruded(shape, 0.24, 0.03, 8);
}

function buildSaw({ width }: LevelObjectData) {
    const radius = width / 2;
    const steel = painted(blade(radius), (x, y) => (Math.hypot(x, y) > radius * 0.7 ? DANGER : INK));
    const hub = plain(new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, 0.4, 16), DANGER).rotateX(Math.PI / 2);
    return shining([steel, hub]);
}

function buildRing(ring: LevelObjectData) {
    const radius = ring.width / 2 - 0.08;
    const color = colorOf(ring);
    const beads = [0, 1, 2].map((index) => {
        const angle = (index / 3) * TURN;
        const bead = plain(new THREE.SphereGeometry(0.13, 12, 8), WHITE);
        return bead.translate(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
    });
    return shining([
        plain(new THREE.TorusGeometry(radius, 0.09, 10, 40), color),
        plain(new THREE.CircleGeometry(radius * 0.5, 24), tint(color, 0.5)),
        ...beads,
    ]);
}

function buildCoin({ width }: LevelObjectData) {
    const radius = width / 2;
    return shining([
        plain(new THREE.TorusGeometry(radius * 0.8, radius * 0.2, 8, 24), GOLD),
        plain(new THREE.CircleGeometry(radius * 0.4, 4), tint(GOLD, 0.5)),
        plain(new THREE.CircleGeometry(radius * 0.4, 4).rotateY(Math.PI), tint(GOLD, 0.5)),
    ]);
}

function buildBigCoin({ width }: LevelObjectData) {
    const radius = width / 2;
    const star = polygon(
        ...Array.from({ length: 10 }, (_, index) => {
            const angle = (index / 10) * TURN + Math.PI / 2;
            const distance = radius * (index % 2 === 0 ? 0.58 : 0.26);
            return [Math.cos(angle) * distance, Math.sin(angle) * distance] as const;
        })
    );
    const coin = shining([
        plain(new THREE.CylinderGeometry(radius * 0.9, radius * 0.9, 0.16, 32), shade(GOLD, 0.6)).rotateX(Math.PI / 2),
        plain(new THREE.TorusGeometry(radius * 0.9, 0.11, 10, 36), GOLD),
        plain(extruded(star, 0.26, 0.03), WHITE),
    ]);
    coin.add(shining([halo(width * 1.2, GOLD, 0.5)], glow()));
    return coin;
}

/** It closes in on the middle of its portal at each beat. */
const buildRipple = (portal: LevelObjectData) =>
    shining([plain(ellipse(portal.width, portal.height, 0.1), shade(colorOf(portal), 0.7))]);

const BUILDERS: Partial<Record<ObjectType, (object: LevelObjectData) => THREE.Mesh>> = {
    Saw: buildSaw,
    Ring: buildRing,
    GravityRing: buildRing,
    Coin: buildCoin,
    BigCoin: buildBigCoin,
    CubePortal: buildRipple,
    ShipPortal: buildRipple,
    BallPortal: buildRipple,
    DartPortal: buildRipple,
    SaucerPortal: buildRipple,
    BoltPortal: buildRipple,
    GravityPortal: buildRipple,
    SizePortal: buildRipple,
};

/** Builds the mesh of an object, or nothing when it never moves. Two objects alike share the same geometry. */
export function moverBuilder() {
    const models = new Map<string, THREE.Mesh>();
    return (object: LevelObjectData) => {
        const { type, x, y, width, height } = object;
        const name = `${type} ${width} ${type.endsWith('Ring') && 'value' in object ? object.value : ''}`;
        const model = models.get(name) ?? BUILDERS[type]?.(object);
        if (!model) return null;
        models.set(name, model);
        const mesh = model.clone();
        mesh.position.set(x + width / 2, y + height / 2, 0);
        return mesh;
    };
}

/** `flash`: 1 right on the beat, then down to 0. */
export function moveMesh(type: ObjectType, mesh: THREE.Object3D, beat: number, flash: number) {
    switch (type) {
        case 'Saw':
            mesh.rotation.z = -beat * 2.6;
            break;
        case 'Ring':
        case 'GravityRing':
            mesh.rotation.z = beat * 1.2;
            mesh.scale.setScalar(1 + flash * 0.15);
            break;
        case 'Coin':
        case 'BigCoin':
            // Never seen from its edge: a coin must stay readable.
            mesh.rotation.y = Math.sin(beat * 1.6 + mesh.position.x) * 0.9;
            break;
        default:
            mesh.scale.setScalar(1 - (beat - Math.floor(beat)) * 0.8);
    }
}
