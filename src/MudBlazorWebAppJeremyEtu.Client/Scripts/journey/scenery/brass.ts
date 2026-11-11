import type * as THREE from 'three/webgpu';
import type { BrassMaterial, DecorNode } from './types.ts';

// Readability rule: warm = interactive, cool = decor. The GLB shares one
// 'Relic brass' material between the relic pickup and ~8 decor families
// (banners, lanterns, gardens, flowers, stelae, balloon, sanctuary). In ruins,
// and in every storm (weather beacon), the environment makes that material
// glow toward the accent, so decor lanterns looked exactly like relics. Decor
// templates get one matte verdigris bronze instead: old, dormant metal that
// reads as part of the forgotten stone. The relic, the wind streak and the
// fork markers (they telegraph the route choice) keep the living brass.
const SIGNAL_BRASS = new Set([
    'Relic',
    'WindStreak',
    'DesertBanner_00',
    'DesertBanner_06',
    'DesertBanner_09',
    'OasisLantern_03',
    'CanyonStela_04',
]);
const RELIC_BRASS = 'Relic brass';
const DECOR_BRONZE = Object.freeze({
    name: 'Decor bronze',
    color: [0.3, 0.36, 0.33] as [number, number, number],
    metalness: 0.2,
    roughness: 0.72,
});

// The relic keeps a faint warm self-glow in every biome so it never sinks into
// warm sandstone or dusk haze (below any bloom threshold). The environment
// captures this as the material's base emissive and still lifts it in ruins
// and storms (Environment.collectBrass).
const RELIC_GLOW = Object.freeze({ color: [1, 0.7, 0.34] as [number, number, number], intensity: 0.28 });

function glowRelic(scenery: THREE.Object3D) {
    const relic = scenery.getObjectByName?.('Relic');
    relic?.traverse?.((child: DecorNode) => {
        const material = child.isMesh ? child.material : null;
        if (Array.isArray(material) || material?.name !== RELIC_BRASS || !material.emissive) return;
        const base = material.userData?.['journeyBaseEmissive'];
        if (base) {
            // The environment already captured the pristine emissive (and may be
            // lighting it now, e.g. ruins): redefine the pristine value only.
            base.color.setRGB(...RELIC_GLOW.color);
            base.intensity = RELIC_GLOW.intensity;
        } else {
            material.emissive.setRGB(...RELIC_GLOW.color);
            material.emissiveIntensity = RELIC_GLOW.intensity;
        }
    });
}

function createDecorBronze(source: BrassMaterial) {
    const decor = source.clone();
    decor.name = DECOR_BRONZE.name;
    decor.color?.setRGB(...DECOR_BRONZE.color);
    decor.metalness = DECOR_BRONZE.metalness;
    decor.roughness = DECOR_BRONZE.roughness;
    decor.emissive?.setRGB(0, 0, 0);
    decor.userData = { sharedJourneyAsset: true };
    return decor;
}

// Swaps the decor templates' brass once per loaded scenery asset (the clones
// share the template material, so no per-chunk material and the pipeline
// keepers, which traverse assets.scenery, prewarm it). Idempotent; a no-op on
// stubs without traverse/clone.
export function prepareDecorBrass(scenery: THREE.Object3D | null | undefined) {
    if (!scenery || scenery.userData?.['journeyDecorBronze'] !== undefined || typeof scenery.traverse !== 'function')
        return;
    glowRelic(scenery);
    let decor: BrassMaterial | null = null;
    const visit = (object: DecorNode): void => {
        if (SIGNAL_BRASS.has(object.name)) return;
        if (object.isMesh) {
            const list = Array.isArray(object.material) ? object.material : [object.material];
            for (let i = 0; i < list.length; i++) {
                const source = list[i];
                if (source?.name !== RELIC_BRASS || typeof source.clone !== 'function') continue;
                decor ??= createDecorBronze(source);
                if (Array.isArray(object.material)) object.material[i] = decor;
                else object.material = decor;
            }
        }
        for (const child of object.children ?? []) visit(child);
    };
    visit(scenery);
    scenery.userData ??= {};
    scenery.userData['journeyDecorBronze'] = decor;
}
