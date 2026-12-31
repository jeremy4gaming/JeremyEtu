// The models of the game, read as the browser does, but without the surfaces that it computes.
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shareModel } from '../../../Scripts/journey/dispose.ts';

export async function readModel(model: string) {
    const bytes = await readFile(new URL(`../../../Scripts/journey/models/${model}.glb`, import.meta.url));
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
    shareModel(scene);
    return scene;
}
