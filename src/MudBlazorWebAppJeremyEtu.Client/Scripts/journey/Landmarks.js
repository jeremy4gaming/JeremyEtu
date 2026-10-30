// @ts-check
import * as THREE from 'three/webgpu';
import { biomeKind } from './WorldSequence.js';
import { deckFloor, DECK_CLEARANCE } from './Scenery.js';

// Distant sandstone silhouettes behind the scenery. Slot count leaves sky room;
// the skipped slot keeps the act hero (x = 20 of each act's first chunk) clear.
/** @type {Record<string, { slots: number, skip: number }>} */
const layouts = {
    desert: { slots: 8, skip: 3 },
    canyon: { slots: 8, skip: 3 },
    oasis: { slots: 5, skip: 2 },
    // Moonlit ruins: fewer, low and wide rubble masses so the night sky, stars
    // and the moon gate stay open above the terraces.
    ruins: { slots: 6, skip: 2 }
};

// Stone tint per biome (multiplies the authored base colour; strata textures
// stay). Warm is reserved for interactives: the orange sandstone was the most
// saturated warm mass in the teal oasis and under the ruins moon, louder than
// the relics. Desert and canyon keep their authored sandstone (their identity).
/** @type {Readonly<Record<string, readonly number[]>>} */
export const LANDMARK_TINTS = Object.freeze({
    oasis: Object.freeze([0.5, 0.74, 0.95]),   // weathered blue-grey limestone
    ruins: Object.freeze([0.6, 0.72, 1.12])    // moonlit lilac stone
});
// Authored top of the formation (local y max 1.29) and its half width (x ±0.8).
const FORMATION_TOP = 1.29;
const FORMATION_HALF = 0.8;
// A formation whose visible part under a deck would be lower than this is left
// out: a sunk stub at a ramp foot read as a crate on the lane (oasis capture).
const MIN_VISIBLE = 0.9;

// One tinted clone per (source material, biome), shared by every chunk: colour
// is a uniform in three's node materials, so the clones reuse the pipeline.
/** @type {WeakMap<object, Record<string, THREE.Material>>} */
const tinted = new WeakMap();
/**
 * @param {THREE.Mesh['material']} material
 * @param {string} kind
 */
function tintedMaterial(material, kind) {
    const tint = LANDMARK_TINTS[kind];
    if (Array.isArray(material)) return material;
    const source = /** @type {THREE.MeshStandardMaterial} */ (material);
    if (!tint || !source?.color || typeof source.clone !== 'function') return material;
    /** @type {Record<string, THREE.Material> | undefined} */
    let byKind = tinted.get(source);
    if (!byKind) tinted.set(source, byKind = {});
    if (!byKind[kind]) {
        const copy = /** @type {THREE.MeshStandardMaterial} */ (source.clone());
        copy.color.setRGB(source.color.r * tint[0], source.color.g * tint[1], source.color.b * tint[2]);
        copy.userData = { sharedJourneyAsset: true };
        byKind[kind] = copy;
    }
    return byKind[kind];
}

// Distant silhouettes change biome well ahead of the playfield (far layers first).
const LANDMARK_LEAD = 32;

// `sequence` (optional, Voyage): the chunk's slot layout and each silhouette's
// style follow a deterministic dither across a transition; without it the
// historical single-biome path is unchanged.
/**
 * @typedef {{ id: string }} LandmarkLevel
 * @typedef {import('./WorldSequence.js').LayoutSource & { pickAt: (x: number, key: number, lead?: number) => { levelId: string } }} LandmarkSequence
 */

/**
 * @param {LandmarkLevel} level
 * @param {number} start
 * @param {number} end
 * @param {(x: number) => number} heightAt
 * @param {THREE.Object3D} sandstone
 * @param {LandmarkSequence | null} [sequence]
 */
export function createLandmarks(level, start, end, heightAt, sandstone, sequence = null) {
    const group = new THREE.Group();
    const chunk = Math.floor(start / 48);
    const kind = sequence ? biomeKind(sequence.pickAt(start + 24, chunk, LANDMARK_LEAD).levelId) : biomeKind(level.id);
    const { slots, skip } = layouts[kind] ?? layouts.desert;
    let style = kind;
    // Geometry and baked material maps are shared with the GLB. Only transforms
    // are copied, so streaming five chunks does not duplicate their textures.
    for (let index = 0; index < slots; index++) {
        // The central slot crowds the biome scenery (and the act's hero silhouette
        // in its first chunk). Leave the other slots exactly where they were.
        if (index === skip) continue;
        const landmark = chunk * 12 + index;
        const x = start + (index + 0.2 + Math.abs(Math.sin(landmark * 17.17)) * .5) * (end - start) / slots;
        if (sequence) style = biomeKind(sequence.pickAt(x, landmark, LANDMARK_LEAD).levelId);
        const canyon = style === 'canyon', ruins = style === 'ruins';
        const scale = 0.52 + Math.abs(Math.sin(landmark * 3.91)) * 1.15;
        const depth = -10 - Math.abs(Math.sin(landmark * 8.7)) * 6;
        const ground = heightAt(x);
        let y, top, halfWidth;
        if (ruins) {
            // A fallen pillar: the formation lies on its side (local x -0.82..0.76
            // becomes height), so strata run along the ground and the top stays
            // ≤ ~1.5 u above it (desert hoodoos reach ~3.5). Squashing it upright
            // instead read as a slab on a stem in screenshots.
            y = ground - .25 + scale * .45;
            top = y + .76 * .75 * scale;
            halfWidth = 1.29 * 1.1 * scale;
        } else {
            y = ground - 1 + scale;
            top = y + FORMATION_TOP * scale * (canyon ? 1.9 : 1.3);
            halfWidth = FORMATION_HALF * scale * (canyon ? 1.4 : 1);
        }
        // Route silhouette: under a skyway the mass sinks behind the terrain so
        // its top clears the deck (the upper route reads against the sky).
        const deck = deckFloor(sequence ?? level, x, halfWidth, heightAt);
        if (deck !== null && top > deck - DECK_CLEARANCE) {
            const sink = top - (deck - DECK_CLEARANCE);
            if (top - sink - ground < MIN_VISIBLE) continue;
            y -= sink;
        }
        const model = sandstone.clone(true);
        if (ruins) {
            model.position.set(x, y, depth);
            model.scale.set(scale * .75, scale * 1.1, scale);
            model.rotation.z = Math.PI / 2;
        } else {
            model.position.set(x, y, depth);
            model.scale.set(scale * (canyon ? 1.4 : 1), scale * (canyon ? 1.9 : 1.3), scale);
        }
        model.rotation.y = landmark * 0.63;
        model.traverse(object => {
            const child = /** @type {THREE.Mesh} */ (object);
            if (!child.isMesh) return;
            child.receiveShadow = true;
            if (LANDMARK_TINTS[style]) child.material = tintedMaterial(child.material, style);
        });
        group.add(model);
    }
    return group;
}
