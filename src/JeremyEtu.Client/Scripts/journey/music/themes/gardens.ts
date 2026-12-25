// « Jardins du ciel »: a dance above the clouds. E major in 12/8, for the flute, the marimba, the piano and the plucked
// strings; its third section counts in three where the others count in four.
import { DANCE_IN_THREES } from '../dance.ts';
import { TWELVE_EIGHT } from '../notation.ts';
import { bass, beat, counter, figure, melody, pad, stabs } from '../parts.ts';
import { compose } from '../theme.ts';

export const GARDENS = compose({
    id: 'jardins-du-ciel',
    tempo: [112, 126],
    meter: TWELVE_EIGHT,
    scale: 'E F# G# A B C# D#',
    sections: [
        {
            chords: 'E | A/E | E | B | C#m7 | A | F#m7 | B7sus4 B7',
            melody: `E4:2 B4 E5:3 D#5:2 C#5 B4:3 | C#5:2 B4 A4:2 C#5 E5:3 C#5:3
                | B4:2 G#4 E4:2 G#4 B4:2 C#5 B4:3 | F#4:3 B4:2 C#5 D#5:6
                | E4:2 B4 E5:3 D#5:2 E5 G#5:3 | F#5:2 E5 C#5:2 A4 E5:3 C#5:3
                | A4:2 C#5 E5:2 C#5 F#5:3 E5:3 | E5:3 B4:3 D#5:3 F#5:3`,
            counter: `G#4:6 B4:6 | A4:6 E4:6 | G#4:6 E4:6 | F#4:6 B4:6
                | G#4:6 B4:6 | A4:6 C#5:6 | A4:6 C#5:6 | A4:6 B4:3 A4:3`,
        },
        {
            chords: 'C#m | G#m/B | A | E/G# | F#m | E/G# | A | B',
            melody: `G#5:6 F#5:2 E5 G#5:3 | D#5:6 B4:3 D#5:3 | E5:2 F#5 E5:2 C#5 A4:6 | B4:3 E5:3 G#5:6
                | A5:6 G#5:2 F#5 A5:3 | G#5:6 E5:3 B4:3 | C#5:2 E5 A5:3 G#5:2 F#5 E5:3 | F#5:6 D#5:3 B4:3`,
            counter: `E4:3 G#4:3 C#5:6 | B4:6 G#4:6 | A4:3 C#5:3 E5:6 | B4:6 B4:3 G#4:3
                | C#5:6 A4:6 | B4:3 G#4:3 E4:6 | A4:6 C#5:6 | B4:6 F#4:6`,
        },
        {
            chords: 'A | B/A | G#m7 | C#m | A | E/G# | F#m7 | B7',
            melody: `E5:3 C#5:3 E5:2 F#5:2 A5:2 | F#5:3 D#5:3 F#5:2 G#5:2 B5:2
                | G#5:3 D#5:3 B4:2 D#5:2 F#5:2 | E5:6 C#5:3 G#4:3
                | C#5:3 E5:3 A5:2 G#5:2 F#5:2 | G#5:3 E5:3 B4:2 C#5:2 E5:2
                | F#5:3 E5:3 C#5:2 E5:2 A5:2 | F#5:6 A5:3 D#5:3`,
            counter: `C#5:3 A4:3 C#5:6 | D#5:3 B4:3 D#5:6 | B4:6 G#4:6 | G#4:6 E4:6
                | A4:3 C#5:3 C#5:6 | B4:6 G#4:6 | A4:6 C#5:6 | B4:6 A4:6`,
        },
    ],
    parts: [
        melody('flute', 0, 12, { to: 3, in: 'A' }),
        melody('flute', 0, 0, { to: 3, in: 'BC' }),
        melody('oboe', -1, 0, { from: 2, to: 3, in: 'A' }),
        melody('violins', 1, 0, { from: 2, in: 'BC' }),
        melody('violins', 0, 0, { from: 3, in: 'A' }),
        melody('trumpets', -1, 0, { from: 3, in: 'AC', players: 2 }),
        melody('horns', 0, -12, { from: 3 }),
        melody('glock', -13, 12, { from: 2 }),
        melody('trumpets', -1, 0, { from: 4, in: 'B', players: 2 }),
        melody('violins', -3, 12, { from: 4, in: 'A' }),
        melody('trombones', -4, -12, { from: 4 }),
        melody('lead', 0, 0, { from: 4 }),

        counter('cellos', -6, -12),
        counter('horns', -5, -12, { from: 2, to: 2 }),
        counter('violas', -7, 0, { from: 3 }),
        pad('violas', -14, [53, 69], { to: 2 }),
        pad('violins', -10, [76, 88], { from: 3, in: 'AC', voices: 1 }),
        pad('trombones', -13, [46, 62], { from: 4 }),

        figure('marimba', -5, [57, 84], 'XooXooXooXoo', '201302201312', { in: 'AB', follow: 'accents' }),
        figure('marimba', -5, [57, 84], 'XooXooXoXoXo', '201302203120', { in: 'C', follow: 'accents' }),
        figure('harp', -6, [52, 83], 'x.xx.xx.xx.x', '01232343', { to: 2, follow: 'all' }),
        figure('harp', -4, [64, 89], 'xxxxxxxxxxxx', '012321012321', { from: 3, on: 'air', follow: 'all' }),
        stabs('piano', -7, [56, 75], 'X..x.xX..x.x', { from: 2, to: 2 }),
        stabs('piano', -5, [59, 78], 'X.xX.xX.X.X.', { from: 3 }),
        stabs('guitar', -9, [49, 68], 'X.xX.xX.xX.x', { from: 3, voices: 4 }),
        figure('pluck', -10, [68, 92], 'XxxXxxXxxXxx', '012321', { from: 4, follow: 'accents' }),
        stabs('violins.pizz', -9, [64, 80], '..x..x..x..x', { to: 3, in: 'AB' }),
        stabs('violas.pizz', -8, [54, 70], '..x..x..x..x', { to: 3, in: 'AB' }),
        stabs('violas.pizz', -7, [54, 70], 'X..X..X.X.X.', { to: 3, in: 'C' }),
        figure('violas.short', -6, [55, 76], 'XooXooXooXoo', '210', { from: 3, follow: 'accents' }),
        figure('violins.short', -8, [67, 88], 'X.oX.oX.oX.o', '20', { from: 4, follow: 'accents' }),

        bass('cellos.pizz', -3, 36, 'X..x..X..x..', '1515', { to: 2 }),
        bass('basses.pizz', -1, 28, 'X.....X.....', '1', { to: 2, on: 'ground' }),
        bass('cellos.short', -2, 36, 'X.xX.xX.xX.x', '11511581', { from: 2 }),
        stabs('horns.short', -9, [50, 66], 'X.....X.....', { from: 4 }),
        stabs('trombones.short', -7, [48, 64], 'X..X..X.X.X.', { from: 4, in: 'C' }),

        ...DANCE_IN_THREES,
        beat('giant', 0, 'X....xX.....|X....xX..x.x', { from: 2, to: 2, on: 'ground' }),
        beat('conga', -7, '..x..X..x..X'),
        beat('tumba', -7, 'X.....X.....'),
        beat('tambourine', -9, 'x.oX.ox.oX.x', { from: 2 }),
        beat('shaker', -10, 'XoxXoxXoxXox'),
        beat('triangle', -17, '...x.....x..', { to: 2 }),
        beat('snare', -12, 'x.oX.ox.oXoo', { from: 4 }),
    ],
});
