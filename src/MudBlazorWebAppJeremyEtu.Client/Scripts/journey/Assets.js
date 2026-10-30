// @ts-check
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** @typedef {{ rider: THREE.Group, sandstone: THREE.Group, landscape: THREE.Group, scenery: THREE.Group, sky: THREE.Group }} JourneyAssets */

const loader = new GLTFLoader();

/** @returns {Promise<JourneyAssets>} */
export async function loadJourneyAssets() {
    const [rider, sandstone, landscape, scenery, sky] = await Promise.all([
        loader.loadAsync('/models/journey/rider.glb?v=5'),
        loader.loadAsync('/models/journey/sandstone.glb?v=4'),
        loader.loadAsync('/models/journey/landscape.glb?v=5'),
        loader.loadAsync('/models/journey/scenery.glb?v=7'),
        loader.loadAsync('/models/journey/sky.glb?v=2')
    ]);
    const assets = { rider: rider.scene, sandstone: sandstone.scene, landscape: landscape.scene,
        scenery: scenery.scene, sky: sky.scene };
    for (const model of Object.values(assets)) model.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.userData.sharedJourneyAsset = true;
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.userData.sharedJourneyAsset = true;
    });
    return assets;
}

/** @param {JourneyAssets | null | undefined} assets */
export function disposeJourneyAssets(assets) {
    if (!assets) return;
    /** @type {Set<THREE.Texture>} */
    const textures = new Set();
    for (const model of Object.values(assets)) {
        model.traverse(child => {
            if (!(child instanceof THREE.Mesh)) return;
            child.geometry.dispose();
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) {
                for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
                material.dispose();
            }
        });
    }
    for (const texture of textures) texture.dispose();
}
