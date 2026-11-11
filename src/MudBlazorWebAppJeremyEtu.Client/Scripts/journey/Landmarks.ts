import * as THREE from 'three/webgpu';
import { biomeKind, type LayoutSource } from './WorldSequence.ts';
import { deckFloor, DECK_CLEARANCE } from './Scenery.ts';
import { required } from '../shared/required.ts';

// Distant sandstone silhouettes behind the scenery. Slot count leaves sky room;
// the skipped slot keeps the act hero (x = 20 of each act's first chunk) clear.
const layouts: Record<string, { slots: number; skip: number }> = {
    desert: { slots: 8, skip: 3 },
    canyon: { slots: 8, skip: 3 },
    oasis: { slots: 5, skip: 2 },
    // Moonlit ruins: fewer, low and wide rubble masses so the night sky, stars
    // and the moon gate stay open above the terraces.
    ruins: { slots: 6, skip: 2 },
};
const DEFAULT_LAYOUT = required(layouts['desert'], 'layouts.desert');

// Stone tint per biome (multiplies the authored base colour; strata textures
// stay). Warm is reserved for interactives: the orange sandstone was the most
// saturated warm mass in the teal oasis and under the ruins moon, louder than
// the relics. Desert and canyon keep their authored sandstone (their identity).
type StoneTint = readonly [number, number, number];
const LANDMARK_TINTS: Readonly<Record<string, StoneTint>> = Object.freeze({
    oasis: Object.freeze<StoneTint>([0.5, 0.74, 0.95]), // weathered blue-grey limestone
    ruins: Object.freeze<StoneTint>([0.6, 0.72, 1.12]), // moonlit lilac stone
});
// Authored top of the formation (local y max 1.29) and its half width (x ±0.8).
const FORMATION_TOP = 1.29;
const FORMATION_HALF = 0.8;
// A formation whose visible part under a deck would be lower than this is left
// out: a sunk stub at a ramp foot read as a crate on the lane (oasis capture).
const MIN_VISIBLE = 0.9;

// One tinted clone per (source material, biome), shared by every chunk: colour
// is a uniform in three's node materials, so the clones reuse the pipeline.
const tinted: WeakMap<object, Record<string, THREE.Material>> = new WeakMap();
function tintedMaterial(material: THREE.Mesh['material'], kind: string) {
    const tint = LANDMARK_TINTS[kind];
    if (Array.isArray(material)) return material;
    const source = material as THREE.MeshStandardMaterial;
    if (!tint || !source?.color || typeof source.clone !== 'function') return material;
    let byKind: Record<string, THREE.Material> | undefined = tinted.get(source);
    if (!byKind) tinted.set(source, (byKind = {}));
    if (!byKind[kind]) {
        const copy = source.clone() as THREE.MeshStandardMaterial;
        copy.color.setRGB(source.color.r * tint[0], source.color.g * tint[1], source.color.b * tint[2]);
        copy.userData = { sharedJourneyAsset: true };
        byKind[kind] = copy;
    }
    return byKind[kind];
}

// Distant silhouettes change biome well ahead of the playfield (far layers first).
const LANDMARK_LEAD = 32;

// Base height `y`, crown height `top` and half width of one silhouette (before deck clearance).
function silhouetteShape(ruins: boolean, canyon: boolean, scale: number, ground: number) {
    if (ruins) {
        // A fallen pillar: the formation lies on its side (local x -0.82..0.76
        // becomes height), so strata run along the ground and the top stays
        // ≤ ~1.5 u above it (desert hoodoos reach ~3.5). Squashing it upright
        // instead read as a slab on a stem in screenshots.
        const y = ground - 0.25 + scale * 0.45;
        return { y, top: y + 0.76 * 0.75 * scale, halfWidth: 1.29 * 1.1 * scale };
    }
    const y = ground - 1 + scale;
    return {
        y,
        top: y + FORMATION_TOP * scale * (canyon ? 1.9 : 1.3),
        halfWidth: FORMATION_HALF * scale * (canyon ? 1.4 : 1),
    };
}

function orientSilhouette(
    model: THREE.Object3D,
    ruins: boolean,
    canyon: boolean,
    x: number,
    y: number,
    depth: number,
    scale: number
) {
    if (ruins) {
        model.position.set(x, y, depth);
        model.scale.set(scale * 0.75, scale * 1.1, scale);
        model.rotation.z = Math.PI / 2;
    } else {
        model.position.set(x, y, depth);
        model.scale.set(scale * (canyon ? 1.4 : 1), scale * (canyon ? 1.9 : 1.3), scale);
    }
}

function tintSilhouette(model: THREE.Object3D, style: string) {
    model.traverse((object) => {
        const child = object as THREE.Mesh;
        if (!child.isMesh) return;
        child.receiveShadow = true;
        if (LANDMARK_TINTS[style]) child.material = tintedMaterial(child.material, style);
    });
}

// `sequence` (optional, Voyage): the chunk's slot layout and each silhouette's
// style follow a deterministic dither across a transition; without it the
// historical single-biome path is unchanged.
export type LandmarkLevel = { id: string };
export type LandmarkSequence = LayoutSource & {
    pickAt: (x: number, key: number, lead?: number) => { levelId: string };
};

export function createLandmarks(
    level: LandmarkLevel,
    start: number,
    end: number,
    heightAt: (x: number) => number,
    sandstone: THREE.Object3D,
    sequence: LandmarkSequence | null = null
) {
    const group = new THREE.Group();
    const chunk = Math.floor(start / 48);
    const kind = sequence ? biomeKind(sequence.pickAt(start + 24, chunk, LANDMARK_LEAD).levelId) : biomeKind(level.id);
    const { slots, skip } = layouts[kind] ?? DEFAULT_LAYOUT;
    let style = kind;
    // Geometry and baked material maps are shared with the GLB. Only transforms
    // are copied, so streaming five chunks does not duplicate their textures.
    for (let index = 0; index < slots; index++) {
        // The central slot crowds the biome scenery (and the act's hero silhouette
        // in its first chunk). Leave the other slots exactly where they were.
        if (index === skip) continue;
        const landmark = chunk * 12 + index;
        const x = start + ((index + 0.2 + Math.abs(Math.sin(landmark * 17.17)) * 0.5) * (end - start)) / slots;
        if (sequence) style = biomeKind(sequence.pickAt(x, landmark, LANDMARK_LEAD).levelId);
        const canyon = style === 'canyon',
            ruins = style === 'ruins';
        const scale = 0.52 + Math.abs(Math.sin(landmark * 3.91)) * 1.15;
        const depth = -10 - Math.abs(Math.sin(landmark * 8.7)) * 6;
        const ground = heightAt(x);
        const shape = silhouetteShape(ruins, canyon, scale, ground);
        let y = shape.y;
        // Route silhouette: under a skyway the mass sinks behind the terrain so
        // its top clears the deck (the upper route reads against the sky).
        const deck = deckFloor(sequence ?? level, x, shape.halfWidth, heightAt);
        if (deck !== null && shape.top > deck - DECK_CLEARANCE) {
            const sink = shape.top - (deck - DECK_CLEARANCE);
            if (shape.top - sink - ground < MIN_VISIBLE) continue;
            y -= sink;
        }
        const model = sandstone.clone(true);
        orientSilhouette(model, ruins, canyon, x, y, depth, scale);
        model.rotation.y = landmark * 0.63;
        tintSilhouette(model, style);
        group.add(model);
    }
    return group;
}
