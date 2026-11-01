// Horizons 2.0 meta catalog (H2-008): frozen data only, plus the XP curve.
// Missions, cosmetic unlockables, achievements, biome unlock rules and story
// chapters. Original French names and texts. No I/O, no mutable state.
//
// Feature flags: shipped mechanics (grind + cadence, grab, glide, and since
// Horizons 3.0 Flow V2 the obstacles of the seeded terrain, since Flow V4 the
// back flip « salto arrière » of V3) and the Voyage mode are ON by default. Every mission/achievement/unlockable that
// `requires` a disabled flag is hidden (never drawn, never listed, never
// granted) until the flag is enabled.
//
// Thresholds are tuned against the gameplay numbers (R4, progression.md):
// spin 7.4 rad/s after 0.23 s of air, so a clean double needs ≥ 1.86 s of air
// (charged jumps from the passage deck, or one turn kept through a thermal) and
// a triple needs 2.71 s, which no line reaches: no goal asks for 3 turns.
// Rails are 12–28 u (parapets up to 36–44 u in the ruins), glides last ~4–7 s
// (≥ 8 s with a good line), speed:peak only reports 16, 20 and 24 m/s.

// Point d'entrée : les données sont réparties dans ./catalog/ et réexportées ici.
export * from './catalog/Features.ts';
export * from './catalog/Xp.ts';
export * from './catalog/Biomes.ts';
export * from './catalog/Missions.ts';
export * from './catalog/Cosmetics.ts';
export * from './catalog/Titles.ts';
export * from './catalog/Achievements.ts';
export * from './catalog/Story.ts';
