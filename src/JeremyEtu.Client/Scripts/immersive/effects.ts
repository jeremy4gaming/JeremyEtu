// What a blow gives off: sparks that fly away, and waves that widen. Each kind is drawn at once, however many there are.
import * as THREE from 'three/webgpu';
import { TURN } from '../shared/math.ts';
import type { Pose } from './motion.ts';
import { DANGER } from './meshes/walls.ts';
import { glow } from './meshes/shapes.ts';

interface Bit {
    x: number;
    y: number;
    velocityX: number;
    velocityY: number;
    /** Seconds left, out of those that it lasts. */
    left: number;
    life: number;
    size: number;
    /** Units per second by which it widens. */
    growth: number;
    color: THREE.Color;
}

/** Units per second, lost at each second. */
const WEIGHT = 9;
const MOST_SPARKS = 240;
const MOST_WAVES = 16;
const FIREWORK = ['#22d3ee', '#facc15', '#fb7185', '#a3e635', '#c084fc', '#ffffff'].map(
    (color) => new THREE.Color(color)
);
const FLAME = new THREE.Color('#ffb347');

const matrix = new THREE.Matrix4();
const shown = new THREE.Color();

/** Things of the same shape. */
class Swarm {
    readonly mesh: THREE.InstancedMesh;
    readonly #most: number;
    readonly #weight: number;
    #bits: Bit[] = [];

    constructor(shape: THREE.BufferGeometry, most: number, weight = 0) {
        const material = glow();
        material.vertexColors = false;
        this.mesh = new THREE.InstancedMesh(shape, material, most);
        this.mesh.frustumCulled = false;
        this.mesh.setColorAt(0, shown);
        this.mesh.count = 0;
        this.#most = most;
        this.#weight = weight;
    }

    add(bit: Bit) {
        if (this.#bits.length < this.#most) this.#bits.push(bit);
    }

    update(delta: number) {
        this.#bits = this.#bits.filter((bit) => (bit.left -= delta) > 0);
        this.#bits.forEach((bit, index) => {
            bit.velocityY -= this.#weight * delta;
            bit.x += bit.velocityX * delta;
            bit.y += bit.velocityY * delta;
            bit.size += bit.growth * delta;
            matrix.makeScale(bit.size, bit.size, 1).setPosition(bit.x, bit.y, 0.7);
            this.mesh.setMatrixAt(index, matrix);
            this.mesh.setColorAt(index, shown.copy(bit.color).multiplyScalar(bit.left / bit.life));
        });
        this.mesh.count = this.#bits.length;
        this.mesh.instanceMatrix.needsUpdate = true;
        if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }

    clear() {
        this.#bits = [];
        this.update(0);
    }
}

type Place = Pick<Pose, 'x' | 'y'>;

const between = (low: number, high: number) => low + Math.random() * (high - low);

export class Effects {
    readonly group = new THREE.Group();
    readonly #sparks = new Swarm(new THREE.PlaneGeometry(1, 1), MOST_SPARKS, WEIGHT);
    readonly #waves = new Swarm(new THREE.RingGeometry(0.42, 0.5, 40), MOST_WAVES);
    /** Seconds since the last spark of a run. */
    #since = 0;

    constructor() {
        this.group.add(this.#sparks.mesh, this.#waves.mesh);
    }

    /** `speed`: units per second, at most. */
    burst({ x, y }: Place, color: THREE.Color, count: number, speed: number) {
        for (let index = 0; index < count; index += 1) {
            const angle = Math.random() * TURN;
            const pace = between(speed / 4, speed);
            const life = between(0.3, 0.8);
            this.#sparks.add({
                x,
                y,
                velocityX: Math.cos(angle) * pace,
                velocityY: Math.sin(angle) * pace,
                left: life,
                life,
                size: between(0.08, 0.24),
                growth: -0.1,
                color,
            });
        }
    }

    wave({ x, y }: Place, color: THREE.Color, width: number) {
        const life = 0.45;
        const still = { velocityX: 0, velocityY: 0 };
        this.#waves.add({ x, y, ...still, left: life, life, size: 0.8, growth: width / life, color });
    }

    crash(place: Place, color: THREE.Color) {
        this.burst(place, color, 36, 11);
        this.burst(place, DANGER, 16, 7);
        this.wave(place, DANGER, 7);
    }

    celebrate(place: Place) {
        for (const color of FIREWORK) this.burst(place, color, 14, 13);
        this.wave(place, new THREE.Color('#ffffff'), 12);
    }

    /** What a run leaves behind: dust from the ground, or the flame of a ship. */
    run({ x, y, size, mode, grounded, gravityDirection }: Pose, color: THREE.Color, delta: number) {
        this.#since += delta;
        const flies = mode === 'Ship';
        if (this.#since < (flies ? 0.02 : 0.05) || (!flies && !grounded)) return;
        this.#since = 0;
        const life = between(0.2, 0.45);
        const feet = y - (size / 2) * gravityDirection;
        this.#sparks.add({
            x: x - (flies ? 0.9 : 0.5) * size,
            y: flies ? y - 0.1 * size * gravityDirection : feet + 0.08 * gravityDirection,
            velocityX: between(-4, -1),
            velocityY: flies ? between(-1.2, 1.2) : between(0.5, 2.5) * gravityDirection,
            left: life,
            life,
            size: between(0.07, 0.17) * size,
            growth: 0,
            color: flies ? FLAME : color,
        });
    }

    update(delta: number) {
        this.#sparks.update(delta);
        this.#waves.update(delta);
    }

    clear() {
        this.#sparks.clear();
        this.#waves.clear();
    }
}
