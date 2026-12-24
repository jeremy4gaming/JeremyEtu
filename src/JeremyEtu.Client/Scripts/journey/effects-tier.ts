// How much there is to see in Horizons: the player chooses in the settings, or leaves the choice to the game, which looks at
// the screen, at the pointer and at what the machine has shown. All of it applies at once, except the size of the maps of
// the sand and the rock, chosen when a landscape is built.
import type { Strain } from '../shared/render-quality.ts';

export const GRAPHICS_MODES = ['auto', 'full', 'reduced'] as const;
type GraphicsMode = (typeof GRAPHICS_MODES)[number];

export interface EffectsTier {
    readonly name: 'full' | 'reduced' | 'minimal';
    readonly reducedEffects: boolean;
    /** The glow of the lights and the smooth edges: half of the time of an image when the processor draws alone. */
    readonly finish: boolean;
    /** Particles of the weather. */
    readonly streaks: number;
    readonly banks: number;
    /** Density of the fauna. */
    readonly wildlife: number;
    /** The fog and the haze never hide more than this. */
    readonly visibilityFloor: number;
    /** Side of the maps of the sand and the rock, in pixels, and on a wide screen. */
    readonly surfaceSize: number;
    readonly surfaceSizeWide: number;
}

const FULL: EffectsTier = Object.freeze({
    name: 'full',
    reducedEffects: false,
    finish: true,
    streaks: 220,
    banks: 5,
    wildlife: 1,
    visibilityFloor: 0,
    surfaceSize: 1024,
    surfaceSizeWide: 2048,
});
const REDUCED: EffectsTier = Object.freeze({
    name: 'reduced',
    reducedEffects: true,
    finish: true,
    streaks: 110,
    banks: 3,
    wildlife: 0.5,
    visibilityFloor: 0.5,
    surfaceSize: 1024,
    surfaceSizeWide: 1024,
});
export const EFFECT_TIERS = Object.freeze({
    full: FULL,
    reduced: REDUCED,
    minimal: Object.freeze<EffectsTier>({ ...REDUCED, name: 'minimal', finish: false }),
});

export function effectsTier(
    mode: GraphicsMode,
    { narrow, coarsePointer, strain }: { narrow: boolean; coarsePointer: boolean; strain: Strain }
): EffectsTier {
    if (mode === 'full') return EFFECT_TIERS.full;
    if (strain === 'overwhelmed') return EFFECT_TIERS.minimal;
    return mode === 'reduced' || narrow || coarsePointer || strain === 'slow'
        ? EFFECT_TIERS.reduced
        : EFFECT_TIERS.full;
}

/** The effects in use, and what they were chosen for. */
interface Effects {
    tier: EffectsTier;
    chosenFor: { mode: GraphicsMode; narrow: boolean; strain: Strain } | null;
}
export const createEffects = (): Effects => ({ tier: EFFECT_TIERS.full, chosenFor: null });

interface EffectsInput {
    effects: Effects;
    settings: { graphics: GraphicsMode };
    size: { width: number };
    performance: { strain: Strain };
}

/** Asked at every image: nothing is chosen again as long as nothing has changed. */
export function chooseEffects({ effects, settings, size, performance }: EffectsInput): EffectsTier {
    const { chosenFor } = effects,
        { graphics: mode } = settings,
        { strain } = performance;
    const narrow = size.width < 700;
    if (chosenFor?.mode === mode && chosenFor.narrow === narrow && chosenFor.strain === strain) return effects.tier;
    effects.chosenFor = { mode, narrow, strain };
    effects.tier = effectsTier(mode, { narrow, coarsePointer: matchMedia('(pointer: coarse)').matches, strain });
    return effects.tier;
}

export const surfaceTextureSize = (tier: EffectsTier, width: number) =>
    width >= 1200 ? tier.surfaceSizeWide : tier.surfaceSize;

/** Lifts the visibility of the weather to `floor`, and thins its particles in proportion. Only the display reads them. */
export function applyVisibilityFloor(
    weather: { visibility: number },
    fx: { thin: number; rawVisibility: number },
    floor: number
) {
    if (weather.visibility >= floor) return false;
    weather.visibility = floor;
    fx.thin = fx.rawVisibility < 1 ? Math.min(1, (1 - floor) / (1 - fx.rawVisibility)) : 1;
    return true;
}
