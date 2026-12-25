// The models of the game, read as the browser does, but without their textures: Node cannot decode them.
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shareModel } from '../../../Scripts/journey/dispose.ts';

interface Material {
    name: string;
    pbrMetallicRoughness?: { baseColorFactor?: number[] };
}

export async function readModel(model: string) {
    const bytes = await readFile(new URL(`../../../Scripts/journey/models/${model}.glb`, import.meta.url));
    const loader = new GLTFLoader().register(({ json }) => ({
        name: 'plain-colours',
        async beforeRoot() {
            json.materials = json.materials.map(({ name, pbrMetallicRoughness }: Material) => ({
                name,
                pbrMetallicRoughness: { baseColorFactor: pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1] },
            }));
        },
    }));
    const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '');
    shareModel(scene);
    return scene;
}
