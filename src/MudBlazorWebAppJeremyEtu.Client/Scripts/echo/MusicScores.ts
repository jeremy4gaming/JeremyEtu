// Original compositions for Échos, written as data. Nothing here is borrowed: every
// progression, motif and rhythm was written for this game. The module is pure (no Web
// Audio, no randomness: humanisation is a hash of position), so a score always plays
// the same way and can be tested in Node.
//
// Form. Each score is a loop of bars made of sections. A bar is a grid of steps
// (16 sixteenths, or 12 triplet eighths for the rolling 12/8 feel). Parts are
// grouped in four LAYERS that fade in with intensity:
//   0 pad + bass + motif   1 plucks / arpeggios   2 drums   3 lead + counter-melody
// Cadence scores add a one-off count-in bar (the level's 4-beat lead-in) before the loop.

import { SCORE_IDS } from './musicscores/catalog.ts';

export type {
    LinePart,
    ScoreSection,
    ScorePatterns,
    ScoreData,
    LineNote,
    PatternNote,
    Chord,
    CompiledSection,
    MusicScore,
    ScoreEventFields,
    ScoreEvent,
} from './musicscores/types.ts';
export { SCORE_IDS } from './musicscores/catalog.ts';
export { getMusicScore } from './musicscores/compile.ts';
export { hash } from './musicscores/util.ts';
export { barEvents } from './musicscores/events.ts';
export { position, stepEvents, harmonyAt } from './musicscores/playback.ts';
export { validateMusicScore } from './musicscores/validate.ts';

// Which composition plays for a track. Cadences have their own, histoire and infini use
// their theme, and the gallery mood always plays the quiet music box.
export function resolveScoreId(track: { id?: string; theme?: string } | null | undefined, mood = 'level'): string {
    if (mood === 'gallery') return 'galerie';
    if (track?.id !== undefined && SCORE_IDS.includes(track.id) && track.id !== 'galerie') return track.id;
    if (track?.theme !== undefined && SCORE_IDS.includes(track.theme) && track.theme !== 'galerie') return track.theme;
    return 'jardins';
}

export function layerWeights(intensity: number): number[] {
    const value = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
    const smooth = (from: number, to: number): number => {
        const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
        return t * t * (3 - 2 * t);
    };
    return [1, smooth(0.12, 0.36), smooth(0.38, 0.62), smooth(0.64, 0.88)];
}
