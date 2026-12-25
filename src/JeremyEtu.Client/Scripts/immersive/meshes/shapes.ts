// Shared geometries: rounded blocks, colours on the vertices and merging, so that a detailed object costs one or two draw
// calls.
import * as THREE from 'three/webgpu';
import { TURN } from '../../shared/math.ts';
import { required } from '../../shared/required.ts';

export const WHITE = new THREE.Color('#ffffff');
export const INK = new THREE.Color('#080b16');
const BLACK = new THREE.Color(0, 0, 0);

export const shade = (color: THREE.Color, amount: number) => color.clone().multiplyScalar(amount);
export const tint = (color: THREE.Color, amount: number) => color.clone().lerp(WHITE, amount);

function roundedRect(width: number, height: number, radius: number) {
    const x = width / 2;
    const y = height / 2;
    const r = Math.min(radius, x, y);
    const shape = new THREE.Shape();
    shape.moveTo(-x + r, -y);
    shape.lineTo(x - r, -y);
    shape.quadraticCurveTo(x, -y, x, -y + r);
    shape.lineTo(x, y - r);
    shape.quadraticCurveTo(x, y, x - r, y);
    shape.lineTo(-x + r, y);
    shape.quadraticCurveTo(-x, y, -x, y - r);
    shape.lineTo(-x, -y + r);
    shape.quadraticCurveTo(-x, -y, -x + r, -y);
    return shape;
}

/** Extrudes a shape around z = 0, its bevel included in the depth. */
export function extruded(shape: THREE.Shape, depth: number, bevel: number, curveSegments = 4) {
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.01, depth - bevel * 2),
        bevelEnabled: bevel > 0,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelOffset: -bevel,
        bevelSegments: 2,
        curveSegments,
    });
    geometry.translate(0, 0, -depth / 2 + bevel);
    return geometry;
}

export function roundedBox(width: number, height: number, depth: number, radius: number) {
    const corner = Math.min(radius, width / 2, height / 2);
    return extruded(roundedRect(width, height, corner), depth, Math.min(corner, depth / 2) * 0.5);
}

/** An upright ring as thick at its top as on its sides. */
export function ellipse(width: number, height: number, thickness: number) {
    const shape = new THREE.Shape().absellipse(0, 0, width / 2, height / 2, 0, TURN);
    const hole = new THREE.Path().absellipse(0, 0, width / 2 - thickness, height / 2 - thickness, 0, TURN);
    shape.holes.push(hole);
    return extruded(shape, 0.2, 0, 24);
}

/** A closed shape with these corners. */
export function polygon(...corners: readonly (readonly [x: number, y: number])[]) {
    return new THREE.Shape(corners.map(([x, y]) => new THREE.Vector2(x, y)));
}

type ColorAt = (x: number, y: number, z: number) => THREE.Color;

/** Gives every vertex a colour; the result is not indexed, ready to be merged. */
export function painted(source: THREE.BufferGeometry, colorAt: ColorAt) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) {
        source.dispose();
    }
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    for (let index = 0; index < position.count; index += 1) {
        colorAt(position.getX(index), position.getY(index), position.getZ(index)).toArray(colors, index * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
}

export function plain(source: THREE.BufferGeometry, color: THREE.Color) {
    return painted(source, () => color);
}

export function gradient(source: THREE.BufferGeometry, bottom: THREE.Color, top: THREE.Color) {
    source.computeBoundingBox();
    const box = source.boundingBox ?? new THREE.Box3();
    const span = Math.max(box.max.y - box.min.y, 0.001);
    const mixed = new THREE.Color();
    const low = box.min.y;
    return painted(source, (_x, y) => mixed.lerpColors(bottom, top, (y - low) / span));
}

/** Faceted look: every triangle gets its own normal. */
export function faceted(source: THREE.BufferGeometry) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) {
        source.dispose();
    }
    geometry.computeVertexNormals();
    return geometry;
}

/** Behind the runners, before the landscape. */
const BEHIND = -0.6;

/** A round light, brighter at its centre. */
export function halo(radius: number, color: THREE.Color, strength: number) {
    const bright = shade(color, strength);
    const disc = new THREE.CircleGeometry(radius, 28).translate(0, 0, BEHIND);
    return painted(disc, (x, y) => (Math.hypot(x, y) < radius / 2 ? bright : BLACK));
}

/** The light that a surface throws up to this height, or down when it is below 0. It goes round both ends. */
export function beam(width: number, height: number, color: THREE.Color, strength: number) {
    const bright = shade(color, strength);
    const reach = Math.abs(height);
    const spill = Math.min(reach, width / 2);
    const corner = (side: number, start: number, tall: number) =>
        new THREE.CircleGeometry(1, 8, start, Math.PI / 2).scale(spill, tall, 1).translate((side * width) / 2, 0, 0);
    const parts = [
        new THREE.PlaneGeometry(width, reach).translate(0, reach / 2, 0),
        corner(1, 0, reach),
        corner(-1, Math.PI / 2, reach),
        corner(-1, Math.PI, spill),
        corner(1, -Math.PI / 2, spill),
    ];
    const onSurface = (x: number, y: number) => Math.abs(y) < 0.01 && Math.abs(x) < (width + spill) / 2;
    const whole = merged(parts.map((part) => painted(part, (x, y) => (onSurface(x, y) ? bright : BLACK))));
    return (height < 0 ? whole.rotateZ(Math.PI) : whole).translate(0, 0, BEHIND);
}

/** What an object is made of, by the way it shines: ready to be joined with its neighbours. */
export interface Parts {
    /** Under the lamps of the scene. */
    solid: THREE.BufferGeometry[];
    /** By itself. */
    light: THREE.BufferGeometry[];
    /** On what is behind it. */
    glow: THREE.BufferGeometry[];
}

/** What a vertex knows; only those of a course know the last two (paint.ts). */
const ATTRIBUTES = ['position', 'normal', 'color', 'place', 'jump'];

/** Joins painted geometries in one and frees them. */
function merged(parts: readonly THREE.BufferGeometry[]) {
    const first = required(parts[0], 'geometry to join');
    const geometry = new THREE.BufferGeometry();
    for (const name of ATTRIBUTES.filter((known) => first.hasAttribute(known))) {
        const arrays = parts.map((part) => part.getAttribute(name).array);
        const values = new Float32Array(arrays.reduce((total, array) => total + array.length, 0));
        let offset = 0;
        for (const array of arrays) {
            values.set(array, offset);
            offset += array.length;
        }
        geometry.setAttribute(name, new THREE.BufferAttribute(values, first.getAttribute(name).itemSize));
    }
    for (const part of parts) {
        part.dispose();
    }
    return geometry;
}

/** What the lamps of the scene light. */
export const matter = (options: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, ...options });

/** What shines by itself. */
export const light = () => new THREE.MeshBasicMaterial({ vertexColors: true });

/** The light around it, added to what is behind. */
export const glow = () =>
    new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

export function solid(parts: readonly THREE.BufferGeometry[], material: THREE.Material = matter()) {
    const mesh = new THREE.Mesh(merged(parts), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

export const shining = (parts: readonly THREE.BufferGeometry[], material: THREE.Material = light()) =>
    new THREE.Mesh(merged(parts), material);
