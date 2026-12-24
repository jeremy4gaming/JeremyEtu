import type * as THREE from 'three/webgpu';
import { OUTFIT_MATERIAL, SCARF_GLOW } from './rig.ts';
import { isMesh, type OwnedMesh } from './shared.ts';

/** Null keeps the look of the game: the colours of the model, and for the scarf the accent of the landscape. */
export interface WornColors {
    outfit: THREE.Color | null;
    board: THREE.Color | null;
    scarf: THREE.Color | null;
}

type Material = OwnedMesh['material'];
const withOriginal = (material: Material) => ({ material, original: material.color.clone() });

// The scarf and the deck already have materials of their own. The outfit (coat, hood, sleeves, trousers) shares the one of
// the model with every rider: it only takes its own at the first color, and the riders of the others never do.
export function createCosmetics(
    group: THREE.Object3D,
    wing: THREE.Object3D,
    scarfMaterials: readonly Material[],
    deckMaterials: readonly Material[]
) {
    const scarves = scarfMaterials.map(withOriginal);
    const decks = deckMaterials.map(withOriginal);
    const clothes = clothesOf(group, wing);
    let cloth: ReturnType<typeof withOriginal> | null = null;

    function ownCloth() {
        const [first] = clothes;
        if (!first) return null;
        const material = first.material.clone();
        material.userData['sharedJourneyAsset'] = false;
        for (const mesh of clothes) {
            mesh.material = material;
            mesh.userData['ownedMaterial'] = true;
        }
        return withOriginal(material);
    }

    return ({ outfit, board, scarf }: WornColors) => {
        for (const { material, original } of scarves) {
            material.color.copy(scarf ?? original);
            material.emissive.copy(material.color).multiplyScalar(SCARF_GLOW);
        }
        for (const { material, original } of decks) material.color.copy(board ?? original);
        if (outfit) cloth ??= ownCloth();
        cloth?.material.color.copy(outfit ?? cloth.original);
    };
}

/** The wing keeps its own sail. */
function clothesOf(object: THREE.Object3D, wing: THREE.Object3D): OwnedMesh[] {
    if (object === wing) return [];
    const inside = object.children.flatMap((child) => clothesOf(child, wing));
    return isMesh(object) && object.material.name === OUTFIT_MATERIAL ? [object, ...inside] : inside;
}
