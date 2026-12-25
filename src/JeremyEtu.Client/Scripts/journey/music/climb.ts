// What the orchestra plays on its way to a crest, whatever the theme: the basses strike each group, the strings climb the
// dominant, the drums roll louder and louder, a cymbal and the horns swell. All of them hold their breath for the last
// eighth, where only the run of the high strings goes on.
import { above, ladderOf, type Chord } from './notation.ts';
import type { Engine } from './engine.ts';
import type { Climb } from './form.ts';
import type { Note } from './voices.ts';

/** Of the run of the high strings, in eighths. */
const RUN = 4;

type Line = (note: Omit<Note, 'at' | 'length'> & { length?: number }) => void;

export function playClimb(e: Engine, climb: Climb, pulse: number, height: number) {
    const { cursor, voices } = e;
    const { eighth } = cursor.theme.meter;
    const { step, left, chord } = climb;
    const share = step / (step + left);
    const play: Line = ({ length = 1, ...note }) => voices.play({ ...note, at: cursor.time, length: length * pulse });
    if (climb.fresh) swell(e, climb, pulse);
    if (cursor.intensity > 1.5 && left <= RUN * eighth) run(e, climb, play);
    if (left <= eighth) return;
    strings(climb, share, height, play);
    if (step % eighth === 0) basses(climb, chord, share, play);
    if (cursor.intensity > 1.5) drums(climb, chord, share, play);
}

/** The horns hold the chord until the next one, and grow. On the first step, the cymbal starts too, to peak on the crest. */
function swell({ cursor, voices }: Engine, { step, left, chord }: Climb, pulse: number) {
    const { time: at, intensity } = cursor;
    const first = step === 0;
    const length = (first ? Math.ceil(left / 2) : left) * pulse;
    const gain = first ? -13 : -9;
    for (const note of ladderOf(chord, 53, 66).slice(0, 3))
        voices.play({ desk: 'horns', note, at, length, gain, grow: 6 });
    if (intensity < 1.5) return;
    for (const note of ladderOf(chord, 70, 82).slice(0, 3))
        voices.play({ desk: 'violins.trem', note, at, length, gain: gain - 3, grow: 6 });
    if (intensity > 2.5)
        for (const note of ladderOf(chord, 46, 58).slice(0, 3))
            voices.play({ desk: 'trombones', note, at, length, gain: gain - 2, grow: 8 });
    const lead = left * pulse;
    if (first) voices.play({ desk: 'swell', note: null, at: at + lead, length, gain: -6, lead });
}

/** Up the chord, by sixteenths, from where the rider is. */
function strings({ step, chord }: Climb, share: number, height: number, play: Line) {
    const ladder = ladderOf(chord, 55, 74);
    const from = Math.round((share * 0.7 + height * 0.3) * (ladder.length - 3));
    const note = ladder[from + ([0, 2, 1, 2][step % 4] ?? 0)];
    if (note === undefined) return;
    const gain = -11 + 7 * share + (step % 4 === 0 ? 3 : 0);
    play({ desk: 'violas.short', note, gain });
    if (share > 0.4) play({ desk: 'violins.short', note: note + 12, gain: gain - 2 });
}

/** The dominant, by eighths: the first of each group is an accent. */
function basses({ group, groupLeft }: Climb, { bass }: Chord, share: number, play: Line) {
    const accent = group === groupLeft;
    play({ desk: 'cellos.short', note: above(36, bass), gain: -10 + 6 * share + (accent ? 5 : 0), length: 2 });
    if (accent) play({ desk: 'basses.short', note: above(28, bass), gain: -5 + 5 * share, length: 2 });
}

function drums({ group, groupLeft, step }: Climb, { bass }: Chord, share: number, play: Line) {
    if (group === groupLeft) play({ desk: 'giant', note: null, gain: -8 + 6 * share });
    play({ desk: 'snare', note: null, gain: -26 + 17 * share + (step % 2 ? 0 : 2) });
    if (share > 0.4) play({ desk: 'timpani', note: above(43, bass), gain: -20 + 15 * share });
}

/** Up the scale, to the first note of what comes next. */
function run({ cursor: { theme } }: Engine, { left, next, goal, chord }: Climb, play: Line) {
    const { scale } = next?.theme ?? theme;
    const leads = (note: number) => chord.tones.includes(note % 12);
    // Where the scale and the dominant do not agree, the dominant wins.
    const notes = Array.from({ length: 24 }, (_, index) => above(79, goal) - 24 + index).filter(
        (note) => leads(note) || (scale.includes(note % 12) && !leads(note - 1) && !leads(note + 1))
    );
    const note = notes.at(-left);
    if (note === undefined) return;
    const gain = -10 + (12 - left) * 0.5;
    play({ desk: 'violins.short', note, gain });
    play({ desk: 'flute.short', note: note + (note < 84 ? 12 : 0), gain: gain - 3 });
}
