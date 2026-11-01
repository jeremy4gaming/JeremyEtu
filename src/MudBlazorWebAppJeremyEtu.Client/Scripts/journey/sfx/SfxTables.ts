import type { RareKind, SfxSpec } from './SfxTypes.ts';

// Tonic (MIDI) per biome, one octave above each theme's first chord root in
// Music.js (D, Bb and E major), so tonal cues stay in the key of the score.
// Every cue is built from major intervals (ladder, 16 = major tenth), so the
// A-minor 'arches-de-lune' uses its relative major C (60). C major pentatonic
// has the same notes as A minor pentatonic, so there is no C# or F# clash.
export const BIOME_ROOTS: Readonly<Record<string, number>> = Object.freeze({
    'aube-des-dunes': 62,
    'les-falaises-roses': 58,
    'jardins-du-ciel': 64,
    'arches-de-lune': 60,
    'aube-retrouvee': 55,
});

// Major-pentatonic ladder (semitones above the tonic): consonant over every
// chord of the major themes, rising 1.3 octaves before it alternates at the top.
export const PICKUP_LADDER = Object.freeze([0, 2, 4, 7, 9, 12, 14, 16]);

// Without an explicit chainIndex, pickups further apart than this restart the ladder.
export const PICKUP_CHAIN_WINDOW = 1.8;

// priority: who may steal whom when the global cap is reached (higher wins).
// level: relative loudness of the whole event (the balance lives here).
// gap: minimum spacing between two starts of the same event (seconds).
// queue: how far a too-close start may be deferred instead of dropped
//        (rapid pickups become a short arpeggio rather than a harsh stack).
// max: simultaneous voices of the same event; the oldest one is faded out.
// R4 level analysis (K-weighted short-term RMS from the code, table in
// .opencode/notes/agents/audio.md § R4): pickup -3 dB (was 8 dB above the other
// frequent cues), grab +4 dB, glideOpen +5.4 dB, glideClose +6.8 dB (8-12 dB
// under their roles), thermalNear +3 dB (a telegraph 24 dB under the score).
export const EVENTS: Record<string, SfxSpec> = {
    jump: { priority: 1, level: 0.45, gap: 0.09, queue: 0, max: 2 },
    landOrdinary: { priority: 1, level: 0.6, gap: 0.08, queue: 0, max: 2 },
    landClean: { priority: 2, level: 0.75, gap: 0.12, queue: 0, max: 1 },
    landDifficult: { priority: 2, level: 0.6, gap: 0.12, queue: 0, max: 1 },
    wipeout: { priority: 3, level: 0.72, gap: 0.5, queue: 0, max: 1 },
    pickup: { priority: 1, level: 0.42, gap: 0.05, queue: 0.16, max: 3 },
    comboBank: { priority: 2, level: 0.75, gap: 0.25, queue: 0, max: 1 },
    comboLost: { priority: 2, level: 0.6, gap: 0.25, queue: 0, max: 1 },
    skyway: { priority: 2, level: 0.6, gap: 0.6, queue: 0, max: 1 },
    milestone: { priority: 3, level: 0.7, gap: 0.4, queue: 0, max: 1 },
    act: { priority: 3, level: 0.7, gap: 1, queue: 0, max: 1 },
    uiClick: { priority: 2, level: 0.35, gap: 0.03, queue: 0, max: 2 },
    pause: { priority: 2, level: 0.45, gap: 0.08, queue: 0, max: 1 },
    resume: { priority: 2, level: 0.45, gap: 0.08, queue: 0, max: 1 },
    // R2 mechanics: Chant de pierre (grind), grab, thermal glide.
    grindStart: { priority: 1, level: 0.45, gap: 0.15, queue: 0, max: 1 },
    grindJoint: { priority: 1, level: 0.55, gap: 0.09, queue: 0.05, max: 3 },
    cadence: { priority: 2, level: 0.65, gap: 0.4, queue: 0, max: 1 },
    grab: { priority: 1, level: 0.8, gap: 0.1, queue: 0, max: 2 },
    glideOpen: { priority: 2, level: 1.3, gap: 0.3, queue: 0, max: 1 },
    glideLoop: { priority: 2, level: 0.5, gap: 0.2, queue: 0.25, max: 1 },
    glideClose: { priority: 2, level: 1.1, gap: 0.2, queue: 0, max: 1 },
    thermalNear: { priority: 1, level: 0.56, gap: 1.5, queue: 0, max: 1 },
    // R3 living world: one soft, in-key cue when a rare event appears.
    rareEvent: { priority: 2, level: 0.55, gap: 2, queue: 0, max: 1 },
    // Horizons 3.0 Flow V4: board carve (managed loop), perfect launch, landing
    // boost, spin whirr, named chains, near misses, hazards, Flow and the storm.
    carve: { priority: 1, level: 0.4, gap: 0.2, queue: 0.25, max: 1 },
    perfect: { priority: 2, level: 0.75, gap: 0.25, queue: 0, max: 1 },
    boost: { priority: 1, level: 0.9, gap: 0.2, queue: 0, max: 1 },
    spin: { priority: 1, level: 1, gap: 0.12, queue: 0.06, max: 2 },
    chain: { priority: 2, level: 0.85, gap: 0.5, queue: 0, max: 1 },
    closeCall: { priority: 2, level: 1.1, gap: 0.35, queue: 0, max: 1 },
    gapClear: { priority: 2, level: 0.65, gap: 0.5, queue: 0, max: 1 },
    rockHit: { priority: 2, level: 0.7, gap: 0.3, queue: 0, max: 1 },
    flowStart: { priority: 3, level: 0.75, gap: 1.5, queue: 0, max: 1 },
    flowEnd: { priority: 2, level: 1.1, gap: 1.5, queue: 0, max: 1 },
    stormWarn: { priority: 2, level: 1.35, gap: 1.2, queue: 0, max: 1 },
    stormCaught: { priority: 3, level: 0.75, gap: 2, queue: 0, max: 1 },
};
export const SFX_EVENTS = Object.freeze(Object.keys(EVENTS));

// rareEvent kinds (living-world § 4.3). Names are matched case-insensitively,
// ignoring '-', '_' and spaces; a few aliases are accepted. Anything else
// (including fogbow and bloom, which are meant to stay quiet) plays the
// generic shimmer.
export const RARE_EVENT_KINDS = Object.freeze([
    'leviathan',
    'cranes',
    'mirage',
    'caravan',
    'constellation',
    'moonVeil',
    'archChoir',
    'shimmer',
]);
const RARE_ALIASES: Readonly<Record<string, RareKind>> = Object.freeze({
    leviathan: 'leviathan',
    leviathans: 'leviathan',
    sandwhales: 'leviathan',
    whales: 'leviathan',
    baleines: 'leviathan',
    baleinesdesable: 'leviathan',
    cranes: 'cranes',
    crane: 'cranes',
    migration: 'cranes',
    migrationdesgrues: 'cranes',
    grues: 'cranes',
    mirage: 'mirage',
    caravan: 'caravan',
    caravane: 'caravan',
    lanterns: 'caravan',
    lanterncaravan: 'caravan',
    caravanedelanternes: 'caravan',
    constellation: 'constellation',
    constellationduveilleur: 'constellation',
    moonveil: 'moonVeil',
    voiledelune: 'moonVeil',
    veil: 'moonVeil',
    archchoir: 'archChoir',
    choeurdesarches: 'archChoir',
    choir: 'archChoir',
});
export function rareEventKind(kind: unknown): RareKind {
    if (typeof kind !== 'string' || kind.length > 40) return 'shimmer';
    return RARE_ALIASES[kind.toLowerCase().replace(/[\s_-]/g, '')] ?? 'shimmer';
}

// Flow V4 voicings (semitones above the tonic, major chord tones / pentatonic).
// Spin whirr: one chord tone per completed turn, rising (single .. quad+).
export const SPIN_STEPS = Object.freeze([7, 12, 16, 19, 24]);
