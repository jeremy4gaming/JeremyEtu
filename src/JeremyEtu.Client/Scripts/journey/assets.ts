import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { isMesh } from '../shared/meshes.ts';
import { shareModel } from './dispose.ts';
import { dressModels } from './model-surfaces.ts';

export type JourneyAssets = {
    rider: THREE.Group;
    sandstone: THREE.Group;
    landscape: THREE.Group;
    scenery: THREE.Group;
    sky: THREE.Group;
};

const loader = new GLTFLoader();

/** The build names each file after its content: the browser keeps it for good, until the model changes. */
async function load(file: URL) {
    const { scene } = await loader.loadAsync(file.href);
    shareModel(scene);
    return scene;
}

export async function loadJourneyAssets(): Promise<JourneyAssets> {
    const [rider, sandstone, landscape, scenery, sky] = await Promise.all([
        load(new URL('./models/rider.glb', import.meta.url)),
        load(new URL('./models/sandstone.glb', import.meta.url)),
        load(new URL('./models/landscape.glb', import.meta.url)),
        load(new URL('./models/scenery.glb', import.meta.url)),
        load(new URL('./models/sky.glb', import.meta.url)),
    ]);
    await dressModels([rider, sandstone, scenery]);
    return { rider, sandstone, landscape, scenery, sky };
}

export function disposeJourneyAssets(assets: JourneyAssets) {
    const resources = new Set<{ dispose: () => void }>();
    for (const model of Object.values(assets))
        model.traverse((child) => {
            if (!isMesh(child)) return;
            resources.add(child.geometry);
            for (const material of [child.material].flat()) {
                resources.add(material);
                for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.add(value);
            }
        });
    for (const resource of resources) resource.dispose();
}
