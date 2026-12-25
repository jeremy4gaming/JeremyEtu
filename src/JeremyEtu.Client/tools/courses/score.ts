// A course is written like a song: one sign per half beat, eight per bar, a space between two bars. Its parts follow
// the form of the song, bar for bar, so that what is heard is also what is played (Scripts/immersive/music/songs.ts).
import type { Mode } from '../../Scripts/immersive/gameplay.ts';
import type { SectionKind, Song } from '../../Scripts/immersive/music/song.ts';
import { barsOf } from '../../Scripts/immersive/music/song.ts';
import type { ThemeKind } from '../../Scripts/immersive/themes.ts';

export interface Score {
    name: string;
    /** From 1 to 10: it decides how early or late each press may be (rhythm.ts). */
    difficulty: number;
    theme: ThemeKind;
    parts: readonly Part[];
}

/**
 * The signs of a cube:
 * - `^`, `b`, `s`, `o`: jumps over spikes, blocks, a saw or a hole, as large as the difficulty allows;
 * - `1`, `2`: jumps onto a step, one or two cubes higher;
 * - `q`, `p`, `P`: runs onto a pad, which throws it for one beat, one and a half, or two;
 * - `u`: runs onto a pad that turns gravity over;
 * - `r`, `i`: takes a ring in the air, which throws it for a whole jump, or a hop;
 * - `v`, `w`: takes a ring that turns gravity over: it falls to the other side at once, or takes a jump to get there;
 * - `l`, `d`: the ground falls by one cube, or down to where the part started;
 * - `g`: gravity turns over in a portal;
 * - `n`: runs under spikes that hang, and stop whoever jumps there;
 * - `c`: a big coin, for those who jump there although nothing asks for it;
 * - `.`: goes on. A platform catches the cube when the next sign comes before the end of its flight.
 *
 * A ball turns gravity over at each `x` (spikes on the side that it leaves) and `o` (a hole there); a figure does the same,
 * and says how far the other side is. A bolt has the same signs, and is there at once.
 * A saucer hops on `x`, and on `X` through a gate.
 * A dart climbs on `x`, and dives on `.`.
 * A ship flies through a gate at the height that each figure gives; `A` to `I` are big coins at heights 1 to 9.
 */
export interface Part {
    mode?: Mode;
    /** Units per beat: 4 when it is not said. */
    speed?: number;
    /** Side of the vehicle: 1 when it is not said. */
    size?: number;
    /** On the ceiling. */
    flipped?: boolean;
    /** What a cube lands on, when it is not solid ground: over a pit, or over spikes, on columns or on slabs that float. */
    on?: 'islands' | 'columns' | 'slabs';
    /** A roof follows a cube; walls follow what flies, instead of a floor and a ceiling. */
    tunnel?: boolean;
    /** Spikes cover the floor and the ceiling that a ship or a saucer flies between. */
    spiked?: boolean;
    bars: string;
}

const SIGNS_PER_BAR = 8;

/** A sign, and the time until the next one. */
export interface Figure {
    sign: string;
    /** Half beats since the start of the part. */
    at: number;
    length: number;
    /** The rings taken on the way, and when: half beats since the start of the part as well. */
    rings: readonly { sign: string; at: number }[];
}

export function signsOf({ bars }: Part) {
    const cut = bars.trim().split(/\s+/);
    for (const [index, bar] of cut.entries()) {
        if (bar.length !== SIGNS_PER_BAR) throw new Error(`Bar ${index + 1} « ${bar} » has ${bar.length} signs`);
    }
    return cut.join('');
}

/** What a cube or a ball does, one thing after the other. */
export const figuresOf = (part: Part): Figure[] =>
    Array.from(signsOf(part).matchAll(/^\.+|[^rivw.][rivw.]*/g), ({ 0: signs, index }) => ({
        sign: signs.charAt(0),
        at: index,
        length: signs.length,
        rings: Array.from(signs.matchAll(/[rivw]/g), (ring) => ({ sign: ring[0], at: index + ring.index })),
    }));

/** The section of the song that each part plays. The last bar is the last chord: the finish line is on its first beat. */
export function followSong({ parts }: Score, song: Song): { part: Part; kind: SectionKind }[] {
    const sections = song.form.flatMap(([kind, bars]) => Array.from({ length: bars }, (_, bar) => ({ kind, bar })));
    let next = 0;
    const followed = parts.map((part) => {
        const length = signsOf(part).length / SIGNS_PER_BAR;
        const place = sections[next];
        if (!place) throw new Error('The course is longer than its song');
        if (sections.slice(next + 1, next + length).some(({ bar }) => bar === 0)) {
            throw new Error(`The part that starts at bar ${next + 1} goes over the end of its ${place.kind}`);
        }
        next += length;
        return { part, kind: place.kind };
    });
    if (next !== barsOf(song) - 1) throw new Error(`${next} bars for a song of ${barsOf(song)}`);
    return followed;
}
