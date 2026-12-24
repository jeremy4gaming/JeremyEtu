import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type JourneyAssets = {
    rider: THREE.Group;
    sandstone: THREE.Group;
    landscape: THREE.Group;
    scenery: THREE.Group;
    sky: THREE.Group;
};

const loader = new GLTFLoader();
/** The build names each file after its content: the browser keeps it for good, until the model changes. */
const load = (file: URL) => loader.loadAsync(file.href);

export async function loadJourneyAssets(): Promise<JourneyAssets> {
    const [rider, sandstone, landscape, scenery, sky] = await Promise.all([
        load(new URL('./models/rider.glb', import.meta.url)),
        load(new URL('./models/sandstone.glb', import.meta.url)),
        load(new URL('./models/landscape.glb', import.meta.url)),
        load(new URL('./models/scenery.glb', import.meta.url)),
        load(new URL('./models/sky.glb', import.meta.url)),
    ]);
    const assets = {
        rider: rider.scene,
        sandstone: sandstone.scene,
        landscape: landscape.scene,
        scenery: scenery.scene,
        sky: sky.scene,
    };
    for (const model of Object.values(assets))
        model.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            child.geometry.userData.sharedJourneyAsset = true;
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) material.userData.sharedJourneyAsset = true;
        });
    return assets;
}

function isTexture(value: unknown): value is THREE.Texture {
    return typeof value === 'object' && value !== null && 'isTexture' in value && Boolean(value.isTexture);
}

export function disposeJourneyAssets(assets: JourneyAssets | null | undefined) {
    if (!assets) return;
    const textures = new Set<THREE.Texture>();
    for (const model of Object.values(assets)) {
        model.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            child.geometry.dispose();
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) {
                for (const value of Object.values(material)) if (isTexture(value)) textures.add(value);
                material.dispose();
            }
        });
    }
    for (const texture of textures) texture.dispose();
}
