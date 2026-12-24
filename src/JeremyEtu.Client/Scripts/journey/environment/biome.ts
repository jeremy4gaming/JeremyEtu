// Materials of the biome: the glow of the brass relics, and the weather and night beacon, on the shared GLB
// materials.
import * as THREE from 'three/webgpu';
import type { JourneyAssets } from '../assets.ts';
import { clamp01, lerp } from './math.ts';
import { NIGHT_BEACON, RUINS_LIGHT, WEATHER_LOOK } from './tuning.ts';
import type { Look } from './types.ts';

export function createBiomeMaterials(
    lookA: Look,
    sandHighlight: { readonly value: THREE.Color },
    assets?: JourneyAssets
) {
    // Biome material overrides on shared GLB materials. The pristine values are
    // stored once on the material itself, so overlapping environments or a
    // repeated apply can never capture an already-lit value as the "original".
    // The glow is a weight (look.brass): 1 in ruins, 0 elsewhere; blended with
    // the ground layer during a transition. Weight 0 never touches the material.
    const brassEmissive = lookA.brassColor.clone();
    const litMaterials = new Set<THREE.MeshStandardMaterial>();
    let brassAssets: JourneyAssets | null = null;
    let brassWeight = 0;
    // Weather beacon (0..1, quantized): brass toward accent x beaconGlow in storms.
    let beaconWeight = 0;
    const beaconEmissive = lookA.accent.clone().multiplyScalar(WEATHER_LOOK.beaconGlow);

    function collectBrass() {
        if (!brassAssets) return;
        for (const model of Object.values(brassAssets))
            model.traverse((child) => {
                if (!('isMesh' in child) || !child.isMesh) return;
                const mesh = child as THREE.Mesh;
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const candidate of materials) {
                    if (candidate.name !== RUINS_LIGHT.brassName || !('emissive' in candidate) || !candidate.emissive)
                        continue;
                    const material = candidate as THREE.MeshStandardMaterial;
                    if (litMaterials.has(material)) continue;
                    material.userData['journeyBaseEmissive'] ??= {
                        color: material.emissive.clone(),
                        intensity: material.emissiveIntensity,
                    };
                    litMaterials.add(material);
                }
            });
    }

    function writeBrass() {
        if (brassWeight <= 0 && beaconWeight <= 0) {
            resetBiomeMaterials();
            return;
        }
        if (!litMaterials.size) collectBrass();
        for (const material of litMaterials) {
            const base: { color: THREE.Color; intensity: number } = material.userData['journeyBaseEmissive'];
            if (brassWeight >= 1) material.emissive.copy(brassEmissive);
            else material.emissive.copy(base.color).lerp(brassEmissive, brassWeight);
            let intensity = brassWeight >= 1 ? 1 : lerp(base.intensity, 1, brassWeight);
            if (beaconWeight > 0) {
                material.emissive.lerp(beaconEmissive, beaconWeight);
                intensity = lerp(intensity, 1, beaconWeight);
            }
            material.emissiveIntensity = intensity;
        }
    }

    function applyBiomeMaterials(loadedAssets: JourneyAssets | null | undefined) {
        if (!loadedAssets) return;
        brassAssets = loadedAssets;
        brassWeight = lookA.brass;
        if (brassWeight > 0) writeBrass();
    }

    function resetBiomeMaterials() {
        for (const material of litMaterials) {
            const base: { color: THREE.Color; intensity: number } | undefined =
                material.userData['journeyBaseEmissive'];
            if (!base) continue;
            material.emissive.copy(base.color);
            material.emissiveIntensity = base.intensity;
        }
        litMaterials.clear();
    }

    // Weight of the brass in the look that dominates during a transition (see applyPalette).
    function setBrass(brass: number) {
        if (brassAssets && (brass !== brassWeight || brass > 0)) {
            brassWeight = brass;
            writeBrass();
        }
    }

    // Relic beacon weight: the weather beacon, floored by the night beacon.
    function setBeaconWeight(weatherBeacon: number, nightFactor: number) {
        const weight = Math.max(weatherBeacon, Math.round(clamp01(nightFactor) * NIGHT_BEACON * 50) / 50);
        if (weight === beaconWeight) return;
        beaconWeight = weight;
        beaconEmissive.copy(sandHighlight.value).multiplyScalar(WEATHER_LOOK.beaconGlow);
        if (brassAssets) writeBrass();
    }

    function clearBeacon() {
        if (beaconWeight !== 0) {
            beaconWeight = 0;
            writeBrass();
        }
    }

    applyBiomeMaterials(assets);

    return {
        brassEmissive,
        applyBiomeMaterials,
        resetBiomeMaterials,
        setBrass,
        setBeaconWeight,
        clearBeacon,
        get brass() {
            return brassWeight;
        },
        get beacon() {
            return beaconWeight;
        },
    };
}

export type BiomeMaterials = ReturnType<typeof createBiomeMaterials>;
