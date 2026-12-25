// A runner, whatever it rides. All the vehicles are there from the start, and only one of them shows: going through a
// portal builds nothing.
import * as THREE from 'three/webgpu';
import type { Mode } from '../gameplay.ts';
import type { Pose } from '../motion.ts';
import { OUTLINES } from '../outlines.ts';
import {
    INK,
    WHITE,
    extruded,
    gradient,
    light,
    matter,
    plain,
    polygon,
    roundedBox,
    shade,
    shining,
    solid,
} from './shapes.ts';

/** Its colour is the one of its material: painting it again never builds anything. */
type Paint = THREE.MeshStandardMaterial;

export interface Figure {
    /** Where the runner is. It never turns: a name can go with it. */
    group: THREE.Group;
    /** What turns with the vehicle. */
    body: THREE.Group;
    vehicles: Readonly<Record<Mode, THREE.Object3D>>;
    paint: Paint;
}

const DUSK = new THREE.Color('#8f93ad');
const VISOR = new THREE.Color('#d9fbff');
const FLAME = new THREE.Color('#ffb347');

/** Two eyes turned towards the finish, and a small smile. */
const smile = (front: number) => [
    ...[0, 0.34].flatMap((x) => [
        plain(roundedBox(0.24, 0.34, 0.05, 0.12), WHITE).translate(x, 0.12, front),
        plain(roundedBox(0.12, 0.18, 0.05, 0.06), INK).translate(x + 0.05, 0.1, front + 0.03),
    ]),
    plain(roundedBox(0.26, 0.07, 0.05, 0.035), INK).translate(0.2, -0.24, front),
];

/** A robot has a visor and an antenna: never taken for a player. */
const visor = (front: number) => [
    plain(roundedBox(0.86, 0.34, 0.05, 0.14), INK).translate(0.08, 0.1, front),
    plain(roundedBox(0.16, 0.16, 0.05, 0.05), VISOR).translate(0.02, 0.1, front + 0.03),
    plain(roundedBox(0.16, 0.16, 0.05, 0.05), VISOR).translate(0.3, 0.1, front + 0.03),
    plain(new THREE.BoxGeometry(0.06, 0.26, 0.06), INK).translate(0, front + 0.12, 0),
    plain(new THREE.SphereGeometry(0.1, 12, 8), VISOR).translate(0, front + 0.28, 0),
];

type Face = (front: number) => THREE.BufferGeometry[];

/** What the paint covers of each vehicle, then what keeps its own colours. */
const PARTS: Readonly<Record<Mode, (face: Face) => [painted: THREE.BufferGeometry[], own: THREE.BufferGeometry[]]>> = {
    Cube: (face) => [[gradient(roundedBox(1, 1, 1, 0.24), DUSK, WHITE)], face(0.5)],
    Ship: (face) => {
        /** The pilot sits in the hull. */
        const seat = (part: THREE.BufferGeometry) => part.scale(0.52, 0.52, 0.52).translate(0.02, 0.3, 0);
        const flame = plain(new THREE.ConeGeometry(0.17, 0.5, 12), FLAME).rotateZ(Math.PI / 2);
        return [
            [
                gradient(extruded(polygon(...OUTLINES.Ship), 0.8, 0.08), shade(DUSK, 0.6), WHITE),
                seat(gradient(roundedBox(1, 1, 1, 0.24), DUSK, WHITE)),
            ],
            [...face(0.5).map(seat), flame.translate(-0.86, -0.1, 0)],
        ];
    },
    Ball: () => {
        const spokes = [0, 1, 2].map((index) =>
            plain(roundedBox(0.86, 0.13, 0.05, 0.06), INK)
                .rotateZ((index * Math.PI) / 3)
                .translate(0, 0, 0.36)
        );
        const tyre = plain(new THREE.TorusGeometry(0.42, 0.08, 8, 32), WHITE);
        return [
            [gradient(extruded(polygon(...OUTLINES.Ball), 0.7, 0.08, 16), DUSK, WHITE), tyre],
            [...spokes, plain(new THREE.CircleGeometry(0.15, 20), WHITE).translate(0, 0, 0.4)],
        ];
    },
    Dart: () => [
        [gradient(extruded(polygon(...OUTLINES.Dart), 0.5, 0.07), DUSK, WHITE)],
        [
            plain(extruded(polygon(...OUTLINES.Dart), 0.05, 0), WHITE)
                .scale(0.42, 0.42, 1)
                .translate(0.04, 0, 0.26),
        ],
    ],
    Saucer: (face) => {
        const seat = (part: THREE.BufferGeometry) => part.scale(0.5, 0.5, 0.5).translate(0, 0.16, 0);
        const hull = new THREE.SphereGeometry(0.62, 28, 14).scale(1, 0.34, 0.8).translate(0, -0.12, 0);
        const lamps = [-0.36, 0, 0.36].map((x) =>
            plain(new THREE.SphereGeometry(0.07, 10, 8), VISOR).translate(x, -0.16, 0.42 - Math.abs(x) * 0.25)
        );
        return [
            [gradient(hull, shade(DUSK, 0.5), WHITE), seat(gradient(roundedBox(1, 1, 1, 0.24), DUSK, WHITE))],
            [...face(0.5).map(seat), ...lamps],
        ];
    },
    Bolt: (face) => [
        [gradient(extruded(polygon(...OUTLINES.Bolt), 0.6, 0.06), DUSK, WHITE)],
        face(0.3).map((part) => part.scale(0.5, 0.5, 1).translate(-0.04, 0.12, 0)),
    ],
};

/** The figure of a player or of a robot. */
export function createFigure(color: THREE.ColorRepresentation, { robot = false, opacity = 1 } = {}): Figure {
    const transparency = opacity < 1 ? { transparent: true, opacity } : {};
    const paint = matter({ roughness: 0.4, emissiveIntensity: 0.3, ...transparency });
    const details = light();
    details.setValues(transparency);
    const build = (mode: Mode) => {
        const [painted, own] = PARTS[mode](robot ? visor : smile);
        const vehicle = solid(painted, paint);
        vehicle.castShadow = opacity === 1;
        vehicle.add(shining(own, details));
        return vehicle;
    };
    const vehicles = {
        Cube: build('Cube'),
        Ship: build('Ship'),
        Ball: build('Ball'),
        Dart: build('Dart'),
        Saucer: build('Saucer'),
        Bolt: build('Bolt'),
    };
    const body = new THREE.Group();
    body.add(...Object.values(vehicles));
    const group = new THREE.Group();
    group.add(body);
    const figure = { group, body, vehicles, paint };
    paintFigure(figure, color);
    return figure;
}

export function paintFigure({ paint }: Figure, color: THREE.ColorRepresentation) {
    paint.color.set(color);
    paint.emissive.set(color);
}

export function poseFigure({ group, body, vehicles }: Figure, pose: Pose) {
    const { x, y, size, mode, gravityDirection, rotation } = pose;
    group.position.x = x;
    group.position.y = y;
    body.rotation.z = rotation;
    body.scale.set(size, size * gravityDirection, size);
    for (const name of Object.keys(vehicles) as Mode[]) vehicles[name].visible = name === mode;
}
