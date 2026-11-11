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
import type { Material } from 'three/webgpu';
import { COSMETIC_SLOTS, DEFAULT_EQUIPPED, cosmeticById } from '../meta/Catalog.ts';
import { required } from '../../shared/required.ts';

export type CosmeticSlot = 'outfit' | 'board' | 'scarf' | 'trail';
export type LinearColor = { r: number; g: number; b: number };
export type EquippedIds = Partial<Record<CosmeticSlot, unknown>>;
export interface ResolvedCosmetics {
    ids: Record<CosmeticSlot, string>;
    outfit: LinearColor | null;
    board: LinearColor | null;
    scarf: LinearColor | null;
    trail: LinearColor | null;
}
export interface CosmeticsState {
    rider?: {
        userData: {
            setCosmetics?: (colors: {
                scarf: LinearColor | null;
                board: LinearColor | null;
                outfit: LinearColor | null;
            }) => void;
        };
    } | null;
    trailMaterial?:
        | (Material & {
              color?: { r: number; g: number; b: number; setRGB?: (r: number, g: number, b: number) => unknown };
          })
        | null;
}

// Readability band per slot: linear relative luminance of the colour factor
// (it multiplies the authored cloth/wood texture). Tuned against the five biome
// palettes (pale dawn sand and sky bottoms up to Y ~0.6, night ruins down to
// Y ~0.01): the coat keeps a mid-dark silhouette, the board stays darker than
// the sand it rides on, the scarf never turns pure white or ink-black.
// Authored defaults sit inside every band (coat 0.25, board 0.40, scarf ~0.3-0.4).
export const COSMETIC_LUMA = Object.freeze({
    outfit: Object.freeze([0.06, 0.4]),
    board: Object.freeze([0.05, 0.5]),
    scarf: Object.freeze([0.04, 0.6]),
    trail: Object.freeze([0.12, 1]),
});

const toLinear = (c: number) => (c <= 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));

// '#rrggbb' / '#rgb' -> linear {r, g, b} written into `out`; null when invalid.
export function hexToLinear(hex: unknown, out: LinearColor = { r: 0, g: 0, b: 0 }): LinearColor | null {
    if (typeof hex !== 'string') return null;
    let value = hex.trim();
    if (value[0] === '#') value = value.slice(1);
    if (value.length === 3)
        value = value
            .split('')
            .map((digit) => digit + digit)
            .join('');
    if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
    const n = parseInt(value, 16);
    out.r = toLinear(((n >> 16) & 255) / 255);
    out.g = toLinear(((n >> 8) & 255) / 255);
    out.b = toLinear((n & 255) / 255);
    return out;
}

export function luminance(color: LinearColor) {
    return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

// Scale a linear colour in place (hue kept) into the slot's luminance band.
// Unknown slots are left as is. Allocation-free.
export function clampLuminance<T extends LinearColor | null | undefined>(color: T, slot: string): T {
    const band = (COSMETIC_LUMA as Readonly<Record<string, readonly number[] | undefined>>)[slot];
    if (!band || !color) return color;
    const low = required(band[0], 'band[0]'),
        high = required(band[1], 'band[1]');
    const y = luminance(color);
    let target = y;
    if (y < low) target = low;
    else if (y > high) target = high;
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
export function cosmeticColor(id: unknown, slot: string): LinearColor | null {
    const item = typeof id === 'string' ? cosmeticById(id) : null;
    if (!item || item.slot !== slot || !item.color) return null;
    const color = hexToLinear(item.color);
    return color ? clampLuminance(color, slot) : null;
}

// Equipped ids -> { ids, outfit, board, scarf, trail }. Unknown or wrong-slot ids
// fall back to the slot default (ids reports what is actually shown).
export function resolveCosmetics(equipped: EquippedIds | null | undefined): ResolvedCosmetics {
    const source = equipped && typeof equipped === 'object' ? equipped : DEFAULT_EQUIPPED;
    const ids = { ...DEFAULT_EQUIPPED };
    const resolved: ResolvedCosmetics = { ids, outfit: null, board: null, scarf: null, trail: null };
    for (const slot of COSMETIC_SLOTS as readonly CosmeticSlot[]) {
        const id = source[slot];
        const item = typeof id === 'string' ? cosmeticById(id) : null;
        ids[slot] = typeof id === 'string' && item && item.slot === slot ? id : DEFAULT_EQUIPPED[slot];
        resolved[slot] = cosmeticColor(ids[slot], slot);
    }
    return resolved;
}

const lastEquipped = new WeakMap<object, EquippedIds>();

export function applyCosmetics(
    state: CosmeticsState | null | undefined,
    equipped?: EquippedIds
): ResolvedCosmetics | null {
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
        const base =
            trail.userData['cosmeticDefault'] ??
            (trail.userData['cosmeticDefault'] = { r: trail.color.r, g: trail.color.g, b: trail.color.b });
        const color = resolved.trail ?? base;
        trail.color.setRGB(color.r, color.g, color.b);
    }
    return resolved;
}
