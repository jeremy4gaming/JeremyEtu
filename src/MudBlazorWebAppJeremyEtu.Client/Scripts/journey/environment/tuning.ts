// Réglages de biome et de météo de l'environnement (poids de look, lumière, termes météo).

// Biome-specific lighting. Only 'ruins' (arches-de-lune) differs; every other
// biome uses the historical values.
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
    // (runtime/World.js, -2.57 - row * .23; back row at -3.03); if that moves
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

// "Look" of a biome: every palette colour and feature weight the environment
// needs, derived from the level JSON. Slot A is the current level, slot B the
// target of a seamless transition (R2b). Both are preallocated and rewritten in
// place, only when the level changes. Ruins features (clouds x.5, stars,
// permanent moon, caps, cool lights, aqueduct deck, brass glow, deck fascia)
// are weights, so a run can blend into and out of them; with a single level
// every value equals the historical creation-time constant.
export const DEFAULT_LIGHT = Object.freeze({ directional: '#fff2d4', hemisphereIntensity: 1.35 });
// Deck thickness outside the ruins (ArtDirection R4 P1): the upper route reads
// as a surface in every biome, not a 1-2 px hairline. Same vertices, no cost.
export const SKYWAY_FASCIA = 0.3;
// Relic / fork-marker night beacon (R4 P3): up to .4 at full night, quantized
// like the weather beacon (50 steps) so writeBrass runs at most ~20 times a night.
export const NIGHT_BEACON = 0.4;

// R3 weather look (living-world §2). All weather terms are uniform-weighted and
// exactly neutral at 0 (mix(x, y, 0) = x, + 0), so clear weather keeps today's
// pixels. Colours are derived from the current fog/palette each frame (no new
// texture); dust/rain tints darken with the night like the fog does.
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
    // Fog density = art density x (1 + fogBoost x (1 - visibility)).
    fogBoost: 1.2,
    // Relic beacon: brass emissive toward accent x beaconGlow as visibility drops.
    beaconGlow: 0.55,
    beaconLip: 0.3,
});
