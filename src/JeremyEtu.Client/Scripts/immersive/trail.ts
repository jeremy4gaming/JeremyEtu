// The light that a runner leaves behind: a ribbon that goes out little by little.
import * as THREE from 'three/webgpu';
import type { Mode } from './gameplay.ts';
import type { Pose } from './motion.ts';
import { glow } from './meshes/shapes.ts';

/** Places kept: one for each image. */
const POINTS = 90;
/** How bright, how wide and how long the ribbon of each vehicle is. A cube only leaves one when something throws it. */
const RIBBONS: Readonly<Record<Mode, { light: number; width: number; length: number }>> = {
    Cube: { light: 0.5, width: 0.7, length: 5 },
    Ship: { light: 0.45, width: 0.35, length: 5 },
    Ball: { light: 0, width: 0, length: 1 },
    Dart: { light: 0.9, width: 0.42, length: 11 },
    Saucer: { light: 0.4, width: 0.5, length: 4 },
    Bolt: { light: 0.8, width: 0.45, length: 7 },
};

interface Point {
    x: number;
    y: number;
    width: number;
    light: number;
    length: number;
}

export class Trail {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    readonly #positions = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3);
    readonly #colors = new THREE.BufferAttribute(new Float32Array(POINTS * 6), 3);
    /** The last place comes first. */
    #points: Point[] = [];

    constructor() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', this.#positions);
        geometry.setAttribute('color', this.#colors);
        const corners = Array.from({ length: POINTS - 1 }, (_, index) => index * 2);
        geometry.setIndex(corners.flatMap((at) => [at, at + 1, at + 2, at + 2, at + 1, at + 3]));
        const material = glow();
        material.side = THREE.DoubleSide;
        this.mesh = new THREE.Mesh(geometry, material);
        this.mesh.frustumCulled = false;
        this.mesh.position.z = -0.55;
        this.clear();
    }

    clear() {
        this.#points = [];
        this.mesh.visible = false;
    }

    /** `thrown`: a pad or a ring has just sent the cube up. */
    follow({ x, y, size, mode }: Pose, thrown: boolean) {
        const { light, width, length } = RIBBONS[mode];
        const shines = mode !== 'Cube' || thrown;
        const point = { x, y, width: width * size, light: shines ? light : 0, length };
        this.#points = [point, ...this.#points.slice(0, POINTS - 1)];
        this.#lay();
    }

    #lay() {
        const [first] = this.#points;
        if (!first) return;
        let previous = first;
        this.#points.forEach((point, index) => {
            const next = this.#points[index + 1] ?? point;
            // Across the way from the place before to the next one.
            const [along, up] = [previous.x - next.x, previous.y - next.y];
            const half = point.width / 2 / (Math.hypot(along, up) || 1);
            const [dx, dy] = [-up * half, along * half];
            this.#positions.setXYZ(index * 2, point.x + dx, point.y + dy, 0);
            this.#positions.setXYZ(index * 2 + 1, point.x - dx, point.y - dy, 0);
            const light = point.light * Math.max(0, 1 - (first.x - point.x) / point.length);
            this.#colors.setXYZ(index * 2, light, light, light);
            this.#colors.setXYZ(index * 2 + 1, light, light, light);
            previous = point;
        });
        this.#positions.needsUpdate = true;
        this.#colors.needsUpdate = true;
        this.mesh.visible = this.#points.length > 1;
        this.mesh.geometry.setDrawRange(0, (this.#points.length - 1) * 6);
    }
}
