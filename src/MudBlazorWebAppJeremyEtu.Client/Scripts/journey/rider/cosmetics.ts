import type * as THREE from 'three/webgpu';
import { cosmeticInput, isMesh, type CosmeticsInput, type OwnedMesh, type Rgb } from './shared.ts';
import { OUTFIT_MATERIAL, SCARF_GLOW } from './rig.ts';
import { required } from '../../shared/required.ts';

// R3 cosmetics: setCosmetics({ scarf, board, outfit }), each a colour (see
// cosmeticInput) or null/undefined = default look (level-accent scarf,
// shaded authored deck, authored coat). Called for the local rider only
// (runtime/Cosmetics.js); remote riders keep the default look and never pay
// for the outfit clone. Scarf and deck reuse the clones made above; the outfit
// gets one owned material on the first non-default outfit, shared by
// coat + hood, sleeves and trousers, then reused. Colour writes only.
export function createCosmetics(
    group: THREE.Object3D,
    wing: THREE.Object3D | undefined,
    scarfMeshes: OwnedMesh[],
    deck: OwnedMesh | null
) {
    const outfitMeshes: OwnedMesh[] = [];
    const collectOutfit = (object: THREE.Object3D): void => {
        if (object === wing) return; // the canopy keeps its cream clone
        if (isMesh(object) && object.material?.name === OUTFIT_MATERIAL) outfitMeshes.push(object);
        for (const child of object.children) collectOutfit(child);
    };
    collectOutfit(group);
    const scarfDefaults = scarfMeshes.map((mesh) => mesh.material.color.clone());
    const deckDefault = deck ? deck.material.color.clone() : null;
    const outfitDefault = outfitMeshes.length
        ? required(outfitMeshes[0], 'outfitMeshes[0]').material.color.clone()
        : null;
    let outfitMaterial: THREE.MeshStandardMaterial | null = null;
    const picked: Rgb = { r: 0, g: 0, b: 0 };

    const applyScarf = (value: unknown) => {
        const scarfColor = cosmeticInput(value, 'scarf', picked);
        for (let i = 0; i < scarfMeshes.length; i++) {
            const mesh = required(scarfMeshes[i], 'scarfMeshes[i]');
            const color = mesh.material.color;
            if (scarfColor) color.setRGB(scarfColor.r, scarfColor.g, scarfColor.b);
            else color.copy(required(scarfDefaults[i], 'scarfDefaults[i]'));
            mesh.material.emissive?.copy(color).multiplyScalar(SCARF_GLOW);
        }
    };

    const applyBoard = (value: unknown) => {
        const boardColor = cosmeticInput(value, 'board', picked);
        if (deck) {
            if (boardColor) deck.material.color.setRGB(boardColor.r, boardColor.g, boardColor.b);
            else if (deckDefault) deck.material.color.copy(deckDefault);
        }
    };

    const applyOutfit = (value: unknown) => {
        const outfitColor = cosmeticInput(value, 'outfit', picked);
        if (outfitColor && !outfitMaterial && outfitMeshes.length) {
            outfitMaterial = required(outfitMeshes[0], 'outfitMeshes[0]').material.clone();
            outfitMaterial.userData['sharedJourneyAsset'] = false;
            for (const mesh of outfitMeshes) {
                mesh.material = outfitMaterial;
                mesh.userData['ownedMaterial'] = true;
            }
        }
        if (outfitMaterial) {
            if (outfitColor) outfitMaterial.color.setRGB(outfitColor.r, outfitColor.g, outfitColor.b);
            else if (outfitDefault) outfitMaterial.color.copy(outfitDefault);
        }
    };

    return (cosmetics: CosmeticsInput | null | undefined) => {
        applyScarf(cosmetics?.scarf);
        applyBoard(cosmetics?.board);
        applyOutfit(cosmetics?.outfit);
    };
}
