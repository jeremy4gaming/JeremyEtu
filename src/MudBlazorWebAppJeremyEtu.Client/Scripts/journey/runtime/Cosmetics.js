// @ts-check
// Equipped cosmetics -> local rider and trail colours (R3, AssetAgent).
//
// Pure resolution (catalog id -> readable linear colour) plus a thin applier.
// No three.js import, so node tests can load it. Rider.js imports the luminance
// clamp from here; this module must never import Rider.js (hash-version cycle).
//
//   applyCosmetics(state, equipped?)  equipped = { outfit, board, scarf, trail }
//     (MetaBridge snapshot().equipped). Touches state.rider (setCosmetics) and
//     state.trailMaterial only; remote riders are never tinted. Safe with no
//     rider/trail yet: the last equipped set is remembered per state, and
//     applyCosmetics(state) re-applies it after a new level scene.
//
// Colours are returned in linear sRGB (three's working colour space), so the
// rider can write them with color.setRGB without conversion or allocation.
// A null colour means "default look" (authored rider colours, level accent trail).
import { COSMETIC_SLOTS, DEFAULT_EQUIPPED, cosmeticById } from '../meta/Catalog.js';

/** @typedef {'outfit' | 'board' | 'scarf' | 'trail'} CosmeticSlot */
/** @typedef {{ r: number, g: number, b: number }} LinearColor */
/** @typedef {Partial<Record<CosmeticSlot, unknown>>} EquippedIds */
/**
 * @typedef {object} ResolvedCosmetics
 * @property {Record<CosmeticSlot, string>} ids
 * @property {LinearColor | null} outfit
 * @property {LinearColor | null} board
 * @property {LinearColor | null} scarf
 * @property {LinearColor | null} trail
 */
/**
 * @typedef {object} CosmeticsState
 * @property {{ userData: { setCosmetics?: (colors: { scarf: LinearColor | null, board: LinearColor | null, outfit: LinearColor | null }) => void } } | null} [rider]
 * @property {(import('three/webgpu').Material & { color?: { r: number, g: number, b: number, setRGB?: (r: number, g: number, b: number) => unknown } }) | null} [trailMaterial]
 */

// Readability band per slot: linear relative luminance of the colour factor
// (it multiplies the authored cloth/wood texture). Tuned against the five biome
// palettes (pale dawn sand and sky bottoms up to Y ~0.6, night ruins down to
// Y ~0.01): the coat keeps a mid-dark silhouette, the board stays darker than
// the sand it rides on, the scarf never turns pure white or ink-black.
// Authored defaults sit inside every band (coat 0.25, board 0.40, scarf ~0.3-0.4).
export const COSMETIC_LUMA = Object.freeze({
    outfit: Object.freeze([0.06, 0.40]),
    board: Object.freeze([0.05, 0.50]),
    scarf: Object.freeze([0.04, 0.60]),
    trail: Object.freeze([0.12, 1])
});

/** @param {number} c */
const toLinear = c => (c <= 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));

// '#rrggbb' / '#rgb' -> linear {r, g, b} written into `out`; null when invalid.
/**
 * @param {unknown} hex
 * @param {LinearColor} [out]
 * @returns {LinearColor | null}
 */
export function hexToLinear(hex, out = { r: 0, g: 0, b: 0 }) {
    if (typeof hex !== 'string') return null;
    let value = hex.trim();
    if (value[0] === '#') value = value.slice(1);
    if (value.length === 3) value = value[0] + value[0] + value[1] + value[1] + value[2] + value[2];
    if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
    const n = parseInt(value, 16);
    out.r = toLinear(((n >> 16) & 255) / 255);
    out.g = toLinear(((n >> 8) & 255) / 255);
    out.b = toLinear((n & 255) / 255);
    return out;
}

/** @param {LinearColor} color */
export function luminance(color) {
    return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

// Scale a linear colour in place (hue kept) into the slot's luminance band.
// Unknown slots are left as is. Allocation-free.
/**
 * @template {LinearColor | null | undefined} T
 * @param {T} color
 * @param {string} slot
 * @returns {T}
 */
export function clampLuminance(color, slot) {
    const band = /** @type {Readonly<Record<string, readonly number[] | undefined>>} */ (COSMETIC_LUMA)[slot];
    if (!band || !color) return color;
    const y = luminance(color);
    let target = y;
    if (y < band[0]) target = band[0];
    else if (y > band[1]) target = band[1];
    if (target === y) return color;
    if (y <= 1e-6) {
        color.r = color.g = color.b = target;
        return color;
    }
    const k = target / y;
    color.r = Math.min(1, color.r * k);
    color.g = Math.min(1, color.g * k);
    color.b = Math.min(1, color.b * k);
    return color;
}

// Catalog id -> readable linear colour for `slot`, or null for the default look
// (null catalog colour, unknown id, or an id that belongs to another slot).
/**
 * @param {unknown} id
 * @param {string} slot
 * @returns {LinearColor | null}
 */
export function cosmeticColor(id, slot) {
    const item = typeof id === 'string' ? cosmeticById(id) : null;
    if (!item || item.slot !== slot || !item.color) return null;
    const color = hexToLinear(item.color);
    return color ? clampLuminance(color, slot) : null;
}

// Equipped ids -> { ids, outfit, board, scarf, trail }. Unknown or wrong-slot ids
// fall back to the slot default (ids reports what is actually shown).
/**
 * @param {EquippedIds | null | undefined} equipped
 * @returns {ResolvedCosmetics}
 */
export function resolveCosmetics(equipped) {
    const source = equipped && typeof equipped === 'object' ? equipped : DEFAULT_EQUIPPED;
    const ids = { ...DEFAULT_EQUIPPED };
    /** @type {ResolvedCosmetics} */
    const resolved = { ids, outfit: null, board: null, scarf: null, trail: null };
    for (const slot of /** @type {readonly CosmeticSlot[]} */ (COSMETIC_SLOTS)) {
        const id = source[slot];
        const item = typeof id === 'string' ? cosmeticById(id) : null;
        ids[slot] = typeof id === 'string' && item && item.slot === slot ? id : DEFAULT_EQUIPPED[slot];
        resolved[slot] = cosmeticColor(ids[slot], slot);
    }
    return resolved;
}

/** @type {WeakMap<object, EquippedIds>} */
const lastEquipped = new WeakMap();

/**
 * @param {CosmeticsState | null | undefined} state
 * @param {EquippedIds} [equipped]
 * @returns {ResolvedCosmetics | null}
 */
export function applyCosmetics(state, equipped) {
    if (!state || typeof state !== 'object') return null;
    if (equipped && typeof equipped === 'object') lastEquipped.set(state, { ...equipped });
    const resolved = resolveCosmetics(lastEquipped.get(state) ?? DEFAULT_EQUIPPED);
    const rider = state.rider?.userData;
    if (typeof rider?.setCosmetics === 'function') {
        rider.setCosmetics({ scarf: resolved.scarf, board: resolved.board, outfit: resolved.outfit });
    }
    const trail = state.trailMaterial;
    if (trail?.color && typeof trail.color.setRGB === 'function') {
        trail.userData ??= {};
        // The level accent the material was created with = the T0 look (captured once per material).
        const base = trail.userData.cosmeticDefault
            ?? (trail.userData.cosmeticDefault = { r: trail.color.r, g: trail.color.g, b: trail.color.b });
        const color = resolved.trail ?? base;
        trail.color.setRGB(color.r, color.g, color.b);
    }
    return resolved;
}
