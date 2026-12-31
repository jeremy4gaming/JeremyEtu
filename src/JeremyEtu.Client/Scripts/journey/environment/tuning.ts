// Tuning of the biomes and the weather: weights of the looks, light, weather terms.

/** In clear weather: the far ridges sink into the air, the rider does not. */
export const FOG_DENSITY = 0.0065;
/** How much the patches, the grain and the slopes change the colour of the sand. */
export const SAND = Object.freeze({ noise: 0.18, detail: 0.017, slope: 0.09 });

// The light of the ruins. The other biomes have DEFAULT_LIGHT.
export const RUINS_LIGHT = Object.freeze({
    nightCap: 0.35,
    sunsetCap: 0.15,
    moon: '#e9ecff',
    stars: '#dfe3ff',
    hemisphereSky: '#b4acec',
    hemisphereGround: '#6a4a2e',
    hemisphereIntensity: 1.2,
    directional: '#cdd2ff',
    directionalScale: 0.65,
    brassName: 'Relic brass',
    brassEmissive: 0.45,
    // Upper route (aqueduct deck): a warm lantern-lit lip, a pale moonlit tread
    // and a darker stone face (same family as the piers) that separates from
    // the pale lower sky. `deckLipZ` is the front row z of buildSkywayGeometry
    // (runtime/world.ts, -2.57 - row * .23; back row at -3.03); if that moves
    // the gradient shifts but the stone tint remains.
    deckStone: '#c9c3e6',
    deckBody: '#4f4566',
    deckMix: 0.8,
    deckStoneGlow: 0.05,
    deckLipZ: -2.57,
    deckLipWidth: 0.16,
    deckRim: 0.5,
    // Visual deck thickness (world units) read by buildSkywayGeometry (see SKYWAY_FASCIA).
    deckFascia: 0.55,
    starBand: [0.5, 0.58],
});

// The look of a biome is every colour and weight that the environment needs, read from the JSON of its level. There are
// two: that of the current level, and that of the target of a transition. Both are written in place, only when the level
// changes. What the ruins have of their own (clouds, stars, moon, lights, deck, brass) is a weight, so that a run can
// blend into them and out of them.
export const DEFAULT_LIGHT = Object.freeze({ directional: '#fff2d4', hemisphereIntensity: 1.35 });
// Thickness of the deck outside the ruins: the upper route must read as a surface, not as a hairline.
export const SKYWAY_FASCIA = 0.3;
// Relic / fork-marker night beacon: up to .4 at full night, quantized
// like the weather beacon (50 steps) so writeBrass runs at most ~20 times a night.
export const NIGHT_BEACON = 0.4;

// The look of the weather: weights, which leave the picture as it is at 0. The colours derive from the fog and the palette
// on each frame, and dust and rain darken with the night as the fog does.
export const WEATHER_LOOK = Object.freeze({
    mistTint: [0.92, 0.93, 0.95],
    rainTint: [0.5, 0.56, 0.64],
    rainStreak: [0.86, 0.9, 0.95],
    // Sky haze strength per state, fog pull toward the haze, sun veil, overcast (sun dim).
    haze: Object.freeze({ mist: 0.55, drizzle: 0.4, sandstorm: 0.75, heat: 0.1 }),
    fogPull: 0.7,
    veil: Object.freeze({ mist: 0.4, drizzle: 0.6, sandstorm: 0.8 }),
    overcast: Object.freeze({ mist: 0.25, drizzle: 0.45, sandstorm: 0.55 }),
    // Far layers go hazy first: ridge veil per layer (far, mid, near) for haze and front.
    ridgeHaze: Object.freeze([0.55, 0.4, 0.25]),
    ridgeFront: Object.freeze([0.6, 0.35, 0.1]),
    // Fog density = FOG_DENSITY x (1 + fogBoost x (1 - visibility)).
    fogBoost: 1.2,
    // Relic beacon: brass emissive toward accent x beaconGlow as visibility drops.
    beaconGlow: 0.55,
    beaconLip: 0.3,
});
