// What the models are made of: a grain, a relief and a roughness, computed once the models are here. They are mostly noise,
// which no picture makes small: as files, they weighed six times more than the models themselves. Each material says the
// surface that it wants (tools/build_journey_assets.py).
import * as THREE from 'three/webgpu';
import { TURN } from '../shared/math.ts';
import { isMesh } from '../shared/meshes.ts';
import { nextFrame } from '../shared/next-frame.ts';
import { rand } from '../shared/random.ts';
import { required } from '../shared/required.ts';

/** From the place of a texel, its brightness from 0 to 255. */
type Paint = (x: number, y: number) => number;
/** Its slopes, across and along the picture. */
interface Relief {
    readonly across: (x: number) => number;
    readonly along: () => Paint;
}
interface Surface {
    readonly paint: () => Paint;
    /** How much of the brightness green and blue keep. */
    readonly tint: readonly [green: number, blue: number];
    readonly relief: Relief;
}

const GRAIN_SIZE = 1024;
const RELIEF_SIZE = 512;
/** Of the relief, over the slopes that it is drawn with. */
const DEPTH = 0.45;

/** sin(y × pace + bend(x)), without a sine for each texel. */
function wave(pace: number, bend: (x: number) => number): Paint {
    const bends = Array.from({ length: GRAIN_SIZE }, (_, x) => bend(x));
    const [sines, cosines] = [Float32Array.from(bends, Math.sin), Float32Array.from(bends, Math.cos)];
    let [row, sine, cosine] = [-1, 0, 0];
    return (x, y) => {
        if (y !== row) [row, sine, cosine] = [y, Math.sin(y * pace), Math.cos(y * pace)];
        return sine * (cosines[x] ?? 0) + cosine * (sines[x] ?? 0);
    };
}

/** From -reach to reach. */
function noise(seed: number, reach: number) {
    const source = { seed };
    return () => (rand(source) * 2 - 1) * reach;
}

/** Threads that cross. */
const threads: Relief = {
    across: (x) => Math.cos((x * TURN) / 12) * 0.27,
    along: () => {
        const weft = wave(TURN / 12, () => TURN / 4);
        return (x, y) => weft(x, y) * 0.27;
    },
};
/** Layers that the wind has worn. They go on from one side of the picture to the other. */
const layers: Relief = {
    across: (x) => Math.cos((x * 9 * TURN) / RELIEF_SIZE) * 0.12,
    along: () => {
        const strata = wave((20 * TURN) / RELIEF_SIZE, (x) => Math.sin((x * 4 * TURN) / RELIEF_SIZE) + TURN / 4);
        return (x, y) => strata(x, y) * 0.35;
    },
};

const SURFACES: Readonly<Record<string, Surface>> = {
    cloth: {
        paint: () => {
            const wool = noise(1729, 17);
            return (x, y) => 192 + (x % 12 < 6 ? 12 : -12) + (y % 12 < 6 ? 9 : -9) + wool();
        },
        tint: [0.96, 0.97],
        relief: threads,
    },
    strata: {
        paint: () => {
            const [wide, thin] = [wave(0.024, (x) => Math.sin(x * 0.011) * 1.2), wave(0.085, (x) => x * 0.015)];
            const dust = noise(916, 9);
            return (x, y) => 175 + wide(x, y) * 9 + thin(x, y) * 4 + dust();
        },
        tint: [0.81, 0.67],
        relief: layers,
    },
    stone: {
        paint: () => {
            const bands = wave(0.085, (x) => Math.sin(x * 0.013) * 2);
            const dust = noise(819, 12);
            return (x, y) => 195 + bands(x, y) * 8 + dust();
        },
        tint: [0.92, 0.83],
        relief: layers,
    },
};

function texture(size: number, colorSpace: string, texels: Uint32Array<ArrayBuffer>) {
    const made = new THREE.DataTexture(new Uint8Array(texels.buffer), size, size);
    made.colorSpace = colorSpace;
    made.wrapS = made.wrapT = THREE.RepeatWrapping;
    made.magFilter = THREE.LinearFilter;
    made.minFilter = THREE.LinearMipmapLinearFilter;
    made.generateMipmaps = true;
    made.needsUpdate = true;
    return made;
}

/** The four bytes of a texel, written at once. Its numbers are rounded, and never leave 0 to 255. */
const packed = (red: number, green: number, blue: number) =>
    0xff000000 | (red + 0.5) | ((green + 0.5) << 8) | ((blue + 0.5) << 16);

function grainOf({ paint, tint: [green, blue] }: Surface) {
    const brightnessAt = paint();
    const texels = new Uint32Array(GRAIN_SIZE ** 2);
    for (let y = 0, at = 0; y < GRAIN_SIZE; y++)
        for (let x = 0; x < GRAIN_SIZE; x++, at++) {
            const value = brightnessAt(x, y);
            texels[at] = packed(value, value * green, value * blue);
        }
    return texture(GRAIN_SIZE, THREE.SRGBColorSpace, texels);
}

function reliefOf({ across, along }: Relief) {
    const alongAt = along();
    const columns = Float32Array.from({ length: RELIEF_SIZE }, (_, x) => across(x));
    const [normal, roughness] = [new Uint32Array(RELIEF_SIZE ** 2), new Uint32Array(RELIEF_SIZE ** 2)];
    for (let y = 0, at = 0; y < RELIEF_SIZE; y++)
        for (let x = 0; x < RELIEF_SIZE; x++, at++) {
            const [dx, dy] = [columns[x] ?? 0, alongAt(x, y)];
            const half = 127.5 / Math.sqrt(dx * dx + dy * dy + 1);
            normal[at] = packed(127.5 - dx * half, 127.5 - dy * half, 127.5 + half);
            // Only its green is read.
            roughness[at] = packed(0, 215 + (dx + dy) * 18, 0);
        }
    return {
        normal: texture(RELIEF_SIZE, THREE.NoColorSpace, normal),
        roughness: texture(RELIEF_SIZE, THREE.NoColorSpace, roughness),
    };
}

function computedOnce<Key, Made>(make: (key: Key) => Made) {
    const made = new Map<Key, Made>();
    return (key: Key) => {
        const known = made.get(key) ?? make(key);
        made.set(key, known);
        return known;
    };
}

/** Before their first image, one model at a time: the menus stay alive. What several models share is computed once. */
export async function dressModels(models: readonly THREE.Object3D[]) {
    const [grains, reliefs] = [computedOnce(grainOf), computedOnce(reliefOf)];
    const dressed = new Set<THREE.Material>();
    const dress = (material: THREE.MeshStandardMaterial) => {
        const name = material.userData['surface'] as string | undefined;
        if (!name || dressed.has(material)) return;
        dressed.add(material);
        const surface = required(SURFACES[name], `surface ${name}`);
        const { normal, roughness } = reliefs(surface.relief);
        material.map = grains(surface);
        material.normalMap = normal;
        material.normalScale.multiplyScalar(DEPTH);
        material.roughnessMap = roughness;
    };
    for (const model of models) {
        await nextFrame();
        model.traverse((node) => {
            if (isMesh(node))
                for (const material of [node.material].flat()) dress(material as THREE.MeshStandardMaterial);
        });
    }
}
