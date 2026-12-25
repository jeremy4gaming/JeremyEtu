// What the song does to the picture: a flash on each beat, a dark landscape in the quiet parts, all its colours in the
// drops.
import { lerp, smooth } from '../shared/math.ts';
import { BEATS_PER_BAR, barsOf, placeOf } from './music/song.ts';
import type { SectionKind, Song } from './music/song.ts';

export interface Light {
    /** Brightness of the landscape: 1 is how it is painted. */
    landscape: number;
    /** From 0 to 1: how much the second colour of the theme takes over. */
    turn: number;
    /** 1 right on the beat, more on the first one of a drop, then down to 0. */
    flash: number;
}

/** Without any song: in the menu, and for those who ask for fewer effects. */
export const CALM_LIGHT: Light = { landscape: 1, turn: 0, flash: 0 };

const SECTIONS: Readonly<Record<SectionKind, { landscape: number; flash: number }>> = {
    intro: { landscape: 0.75, flash: 0.35 },
    verse: { landscape: 0.85, flash: 0.5 },
    build: { landscape: 0.55, flash: 0.75 },
    drop: { landscape: 1.35, flash: 1 },
    break: { landscape: 0.6, flash: 0.25 },
    outro: { landscape: 1.15, flash: 0.75 },
};

/** Flash of the first beat of a drop, and beats in which it fades. */
const IMPACT = 1.8;
const IMPACT_BEATS = 2;
/** Beats in which the light of a part follows the one before. */
const PASSAGE = 2;

/** From 1 to 0, fast then slowly. */
const fade = (share: number) => Math.max(0, 1 - share) ** 2;

/** The landscape of the part where this bar is. */
function landscapeOf(song: Song, bar: number) {
    const { kind, again } = placeOf(song, Math.max(0, bar));
    return { landscape: SECTIONS[kind].landscape, turn: kind === 'drop' ? again % 2 : 0 };
}

/** `beat`: since the start of the song. */
export function lightAt(song: Song, beat: number): Light {
    const bar = Math.floor(beat / BEATS_PER_BAR);
    if (bar < 0 || bar >= barsOf(song)) return CALM_LIGHT;
    const place = placeOf(song, bar);
    const first = bar - place.bar;
    const into = beat - first * BEATS_PER_BAR;
    const before = landscapeOf(song, first - 1);
    const now = landscapeOf(song, first);
    const falls = place.kind === 'drop';
    const share = falls ? 1 : smooth(into / PASSAGE);
    return {
        landscape: lerp(before.landscape, now.landscape, share),
        turn: lerp(before.turn, now.turn, share),
        flash: Math.max(SECTIONS[place.kind].flash * fade(beat % 1), falls ? IMPACT * fade(into / IMPACT_BEATS) : 0),
    };
}
