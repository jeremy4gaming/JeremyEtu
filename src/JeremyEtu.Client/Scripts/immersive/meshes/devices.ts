// What changes a run: pads, rings and portals. Here is what stands still; what moves on them is in movers.ts.
import * as THREE from 'three/webgpu';
import type { LevelObjectData } from '../course.ts';
import { MODES } from '../gameplay.ts';
import type { Mode, ObjectType } from '../gameplay.ts';
import { OUTLINES } from '../outlines.ts';
import { DANGER } from './walls.ts';
import { beam, ellipse, extruded, halo, plain, polygon, shade, tint } from './shapes.ts';
import type { Parts } from './shapes.ts';

/** What throws a runner into the air. */
export const SPRING = new THREE.Color('#ffd83d');
export const GOLD = new THREE.Color('#ffc233');

/** One colour for each kind of portal, the same on every course. */
const VEHICLE = new THREE.Color('#4ade80');
const PORTALS: Partial<Record<ObjectType, THREE.Color>> = {
    CubePortal: VEHICLE,
    ShipPortal: VEHICLE,
    BallPortal: VEHICLE,
    DartPortal: VEHICLE,
    SpeedPortal: new THREE.Color('#eef4ff'),
    GravityPortal: new THREE.Color('#b18cff'),
    SizePortal: new THREE.Color('#ff8ae2'),
};

/** The colour of what a runner takes or goes through. */
export const colorOf = (type: ObjectType) =>
    PORTALS[type] ?? (type === 'Pad' || type === 'Ring' ? SPRING : type === 'Saw' ? DANGER : GOLD);

/** Points upwards. */
const chevron = (size: number) =>
    extruded(
        polygon([-size, -size * 0.5], [0, size * 0.35], [size, -size * 0.5], [size, 0], [0, size * 0.85], [-size, 0]),
        0.12,
        0.02
    );

/** A pad throws up, or down when it hangs from a ceiling. */
export function drawPad({ x, y, width, height }: LevelObjectData, hangs: boolean): Parts {
    const half = width / 2;
    const plate = extruded(polygon([-half, 0], [half, 0], [half * 0.7, height], [-half * 0.7, height]), 1.1, 0.03);
    const put = (part: THREE.BufferGeometry) =>
        (hangs ? part.rotateZ(Math.PI) : part).translate(x + half, hangs ? y + height : y, 0);
    return {
        solid: [],
        light: [
            plain(plate, SPRING),
            plain(chevron(0.26), shade(SPRING, 0.75)).translate(0, height + 0.3, 0),
            plain(chevron(0.26), shade(SPRING, 0.45)).translate(0, height + 0.62, 0),
        ].map(put),
        glow: [beam(width * 1.5, 2.4, SPRING, 0.4)].map(put),
    };
}

/** The light around what turns: a ring or a saw. */
export const drawHalo = ({ type, x, y, width, height }: LevelObjectData): Parts => ({
    solid: [],
    light: [],
    glow: [halo(width * 1.1, colorOf(type), 0.4).translate(x + width / 2, y + height / 2, 0)],
});

/** Chevrons for each speed: the faster, the more there are. */
const CHEVRONS: Readonly<Record<number, number>> = { 3: 1, 4: 2, 6: 3, 8: 4 };

/** What a portal does, drawn inside it. */
function drawSign(object: LevelObjectData, color: THREE.Color) {
    const { type, width, height } = object;
    const frame = plain(ellipse(width, height, 0.16), color);
    switch (type) {
        case 'SpeedPortal': {
            const count = CHEVRONS[object.value] ?? 2;
            return Array.from({ length: count }, (_, index) =>
                plain(chevron(0.95), color)
                    .rotateZ(-Math.PI / 2)
                    .translate((index - (count - 1) / 2) * 0.75, 0, 0)
            );
        }
        case 'GravityPortal': {
            const down = object.value === 1;
            const arrows = [-0.75, 0, 0.75].map((dy) => {
                const arrow = plain(chevron(0.3), tint(color, 0.4));
                return (down ? arrow.rotateZ(Math.PI) : arrow).translate(0, dy, 0);
            });
            return [frame, ...arrows];
        }
        case 'SizePortal': {
            const inner = object.value < 1 ? 0.45 : 0.75;
            return [frame, plain(ellipse(width * inner, height * inner, 0.09), tint(color, 0.4))];
        }
        default: {
            const mode: Mode = MODES[type as keyof typeof MODES];
            const badge = plain(extruded(polygon(...OUTLINES[mode]), 0.12, 0.02), tint(color, 0.5));
            return [frame, badge.scale(0.62, 0.62, 1).translate(0, height / 2 + 0.55, 0)];
        }
    }
}

export function drawPortal(object: LevelObjectData): Parts {
    const color = colorOf(object.type);
    const put = (part: THREE.BufferGeometry) =>
        part.translate(object.x + object.width / 2, object.y + object.height / 2, 0);
    const around = halo(object.width * 0.95, color, 0.5).scale(1, object.height / object.width / 1.4, 1);
    return { solid: [], light: drawSign(object, color).map(put), glow: [put(around)] };
}
