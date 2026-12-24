import * as THREE from 'three/webgpu';
import { isBigCoin } from '../util.ts';
import { extruded, faceted, glowing, gradient, halo, painted, plain, roundedBox, solid } from './shapes.ts';
import type { MeshObjectData } from './types.ts';

type ObjectProfile = { accent: string; horizon: string; kind: string };
type ObjectBuilder = (object: MeshObjectData, color: THREE.Color, profile: ObjectProfile) => THREE.Object3D;

const WHITE = new THREE.Color('#ffffff');
const INK = new THREE.Color('#080b16');
const STEEL = new THREE.Color('#dbe4f3');

const OBJECT_BUILDERS = new Map<string, ObjectBuilder>([
    ['Block', buildBlock],
    ['Spike', buildSpike],
    ['Saw', buildSaw],
    ['Pad', buildPad],
    ['Ring', buildRing],
    ['Portal', buildPortal],
    ['Coin', buildCoin],
    ['Decoration', buildDecoration],
]);

export function buildMeshForObject(object: MeshObjectData, profile: ObjectProfile): THREE.Object3D | null {
    const build = OBJECT_BUILDERS.get(object.type);
    if (!build) {
        return null;
    }

    const mesh = build(object, new THREE.Color(object.color || '#38bdf8'), profile);
    mesh.position.x += object.x + object.width / 2;
    mesh.position.y += object.y + object.height / 2;
    if (object.type !== 'Decoration') {
        mesh.rotation.z += THREE.MathUtils.degToRad(object.rotation || 0);
    }
    mesh.userData = { ...mesh.userData, type: object.type, id: object.id };
    return mesh;
}

function shade(color: THREE.Color, amount: number) {
    return color.clone().multiplyScalar(amount);
}

function tint(color: THREE.Color, amount: number) {
    return color.clone().lerp(WHITE, amount);
}

// The ground goes on far below the screen: a pit is a hole in it, not a gap between two thin planks.
const GROUND_DEPTH = 16;
/** Thickness of the bright strip the cube runs on. */
const CAP = 0.12;

function isGround(object: MeshObjectData) {
    return object.y <= -0.9 && object.height >= 1.9;
}

function buildBlock(object: MeshObjectData, color: THREE.Color, profile: ObjectProfile) {
    return isGround(object) ? buildGround(object, color, profile) : buildPlatform(object, color, profile);
}

function buildGround({ width, height }: MeshObjectData, authored: THREE.Color, profile: ObjectProfile) {
    // Neighbouring pieces keep a hint of their own colour, without a visible cut.
    const color = new THREE.Color(profile.horizon).lerp(authored, 0.18);
    const top = height / 2;
    const low = shade(color, 0.12);
    const mixed = new THREE.Color();
    const body = painted(new THREE.BoxGeometry(width, GROUND_DEPTH, 2.4, 1, 8, 1), (_x, y) =>
        mixed.lerpColors(low, color, Math.max(0, 1 - (GROUND_DEPTH / 2 - y) / 6))
    ).translate(0, top - CAP / 2 - GROUND_DEPTH / 2, 0);
    const layers = [0.75, 1.7, 3].map((depth, index) =>
        plain(new THREE.BoxGeometry(width, 0.09, 2.44), shade(color, 0.55 - index * 0.13)).translate(0, top - depth, 0)
    );
    const edge = new THREE.Color(profile.accent).lerp(color, 0.25);
    const cap = plain(new THREE.BoxGeometry(width, CAP, 2.46), edge).translate(0, top - CAP / 2, 0);
    return solid([body, ...layers, cap], { roughness: 0.85 });
}

function buildPlatform({ y, width, height }: MeshObjectData, color: THREE.Color, profile: ObjectProfile) {
    const mesh = solid([gradient(roundedBox(width, height, 1.5, 0.2), shade(color, 0.4), color)]);
    const edge = new THREE.Color(profile.accent).lerp(color, 0.2);
    // A high platform is also run on upside down, once gravity has turned.
    const sides = y >= 5 ? [1, -1] : [1];
    const strips = sides.map((side) =>
        plain(roundedBox(Math.max(0.2, width - 0.3), 0.1, 1.3, 0.05), edge).translate(0, side * (height / 2 - 0.03), 0)
    );
    mesh.add(glowing(strips));
    return mesh;
}

function pyramid(width: number, height: number, bottom: THREE.Color, top: THREE.Color) {
    return gradient(faceted(new THREE.ConeGeometry(width / 2, height, 4, 3)), bottom, top);
}

function buildSpike({ width, height }: MeshObjectData, color: THREE.Color) {
    const base = shade(color, 0.28);
    const tip = tint(color, 0.28);
    const mesh = solid(
        [
            pyramid(width * 0.94, height * 0.96, base, tip),
            pyramid(width * 0.42, height * 0.45, base, color).translate(-width * 0.34, -height * 0.26, 0.42),
            pyramid(width * 0.42, height * 0.45, base, color).translate(width * 0.34, -height * 0.26, 0.42),
            plain(roundedBox(width * 1.08, 0.14, 1.2, 0.07), INK).translate(0, -height / 2 + 0.07, 0),
        ],
        { emissive: color, emissiveIntensity: 0.16, roughness: 0.35 }
    );
    mesh.add(halo(Math.max(width, height) * 0.95, color, 0.28));
    return mesh;
}

function sawShape(radius: number, teeth: number) {
    const shape = new THREE.Shape();
    for (let index = 0; index < teeth; index += 1) {
        const from = (index / teeth) * Math.PI * 2;
        const to = ((index + 0.72) / teeth) * Math.PI * 2;
        const inner = radius * 0.78;
        if (index === 0) {
            shape.moveTo(inner, 0);
        } else {
            shape.lineTo(Math.cos(from) * inner, Math.sin(from) * inner);
        }
        shape.lineTo(Math.cos(to) * radius, Math.sin(to) * radius);
    }
    shape.closePath();
    for (let index = 0; index < 5; index += 1) {
        const angle = (index / 5) * Math.PI * 2;
        const hole = new THREE.Path();
        hole.absarc(Math.cos(angle) * radius * 0.5, Math.sin(angle) * radius * 0.5, radius * 0.12, 0, Math.PI * 2);
        shape.holes.push(hole);
    }
    return shape;
}

function buildSaw({ width }: MeshObjectData, color: THREE.Color) {
    const radius = width * 0.52;
    const dark = shade(STEEL, 0.4);
    const mixed = new THREE.Color();
    const blade = painted(extruded(sawShape(radius, 14), 0.24, 0.03, 8), (x, y) =>
        mixed.lerpColors(dark, STEEL, Math.min(1, Math.hypot(x, y) / radius))
    );
    const danger = new THREE.Color('#ff5f7a');
    const hub = plain(new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, 0.4, 20), danger).rotateX(Math.PI / 2);
    const mesh = solid([blade, hub], { roughness: 0.3, metalness: 0.25, emissive: color, emissiveIntensity: 0.06 });
    mesh.add(halo(width, danger, 0.45));
    return mesh;
}

function chevron(size: number) {
    const shape = new THREE.Shape();
    shape.moveTo(-size, -size * 0.5);
    shape.lineTo(0, size * 0.35);
    shape.lineTo(size, -size * 0.5);
    shape.lineTo(size, 0);
    shape.lineTo(0, size * 0.85);
    shape.lineTo(-size, 0);
    shape.closePath();
    return extruded(shape, 0.12, 0.02);
}

function buildPad({ width, height }: MeshObjectData, color: THREE.Color) {
    const mesh = solid([gradient(roundedBox(width, height, 1.3, 0.14), INK, shade(color, 0.6))]);
    mesh.add(
        glowing([
            plain(roundedBox(width * 0.84, 0.12, 1.1, 0.06), tint(color, 0.3)).translate(0, height / 2, 0),
            plain(chevron(0.3), color).translate(0, height / 2 + 0.4, 0),
            plain(chevron(0.3), tint(color, 0.5)).translate(0, height / 2 + 0.78, 0),
        ]),
        halo(width * 0.8, color, 0.4)
    );
    mesh.userData['pulse'] = 0.5;
    return mesh;
}

function buildRing({ width }: MeshObjectData, color: THREE.Color) {
    const radius = width * 0.45;
    const beads = [0, 1, 2].map((index) => {
        const angle = (index / 3) * Math.PI * 2;
        return plain(new THREE.SphereGeometry(0.13, 12, 8), WHITE).translate(
            Math.cos(angle) * radius,
            Math.sin(angle) * radius,
            0
        );
    });
    const mesh = glowing([
        plain(new THREE.TorusGeometry(radius, 0.1, 10, 40), color),
        plain(new THREE.TorusGeometry(radius * 0.62, 0.035, 8, 32), tint(color, 0.5)),
        ...beads,
    ]);
    mesh.add(halo(width, color, 0.55));
    mesh.userData['pulse'] = 0.8;
    return mesh;
}

// The frame stays an upright ellipse; only the arcs inside turn.
function buildPortal({ width, height }: MeshObjectData, color: THREE.Color) {
    const radius = width * 0.4;
    const group = new THREE.Group();
    const frame = glowing([
        plain(new THREE.TorusGeometry(radius, 0.13, 12, 48), color),
        plain(new THREE.TorusGeometry(radius * 1.2, 0.03, 8, 48), tint(color, 0.6)),
    ]);
    const spinner = glowing(
        [0.78, 0.56, 0.34].map((size, index) =>
            plain(new THREE.TorusGeometry(radius * size, 0.04, 8, 24, Math.PI * 1.1), tint(color, 0.35)).rotateZ(
                index * 2.1
            )
        )
    );
    group.add(frame, spinner, halo(radius * 1.7, color, 0.8));
    group.scale.y = height / Math.max(width, 0.01);
    group.userData = { pulse: 1, spinner };
    return group;
}

function buildCoin(object: MeshObjectData, color: THREE.Color) {
    const big = isBigCoin(object);
    const radius = object.width * 0.5;
    const thickness = big ? 0.3 : 0.18;
    const gem = faceted(new THREE.OctahedronGeometry(radius * 0.42)).scale(0.8, 1.15, 1);
    const mesh = solid(
        [
            plain(
                new THREE.CylinderGeometry(radius * 0.88, radius * 0.88, thickness * 0.6, 32),
                shade(color, 0.72)
            ).rotateX(Math.PI / 2),
            plain(new THREE.TorusGeometry(radius * 0.88, thickness * 0.5, 10, 32), color),
            plain(gem, tint(color, 0.65)),
        ],
        { emissive: color, emissiveIntensity: big ? 0.5 : 0.32, roughness: 0.3 }
    );
    if (!big) {
        mesh.userData['pulse'] = 0.65;
        return mesh;
    }

    // The coin turns, its light does not.
    const group = new THREE.Group();
    group.add(mesh, halo(radius * 2.1, color, 0.6));
    group.userData = { pulse: 1.15, spinner: mesh };
    return group;
}

// Everything decorative stands behind the run, so that it is never taken for a coin or an obstacle.
const DECORATION_Z = -2.2;

function buildDecoration(object: MeshObjectData, color: THREE.Color) {
    const mesh = object.payload?.includes('warning') ? buildWarningSign(object) : buildFloatingGem(object, color);
    mesh.position.z = DECORATION_Z;
    return mesh;
}

function buildWarningSign({ y, height }: MeshObjectData) {
    const amber = new THREE.Color('#fbbf24');
    const triangle = new THREE.Shape();
    triangle.moveTo(-0.56, -0.42);
    triangle.lineTo(0.56, -0.42);
    triangle.lineTo(0, 0.56);
    triangle.closePath();
    const post = Math.max(0.2, y + height / 2 - 1);
    const mesh = solid([
        plain(extruded(triangle, 0.16, 0.05), amber),
        plain(roundedBox(0.1, 0.36, 0.06, 0.05), INK).translate(0, 0.06, 0.1),
        plain(roundedBox(0.11, 0.11, 0.06, 0.05), INK).translate(0, -0.24, 0.1),
        plain(new THREE.BoxGeometry(0.1, post, 0.1), shade(STEEL, 0.4)).translate(0, -post / 2 - 0.4, -0.05),
    ]);
    mesh.userData['still'] = true;
    return mesh;
}

function buildFloatingGem({ width }: MeshObjectData, color: THREE.Color) {
    const radius = Math.min(0.75, width * 0.42);
    const body = faceted(new THREE.OctahedronGeometry(radius)).scale(0.72, 1.2, 0.72);
    const mesh = solid([gradient(body, shade(color, 0.35), tint(color, 0.2))], { roughness: 0.25 });
    mesh.castShadow = false;
    return mesh;
}
