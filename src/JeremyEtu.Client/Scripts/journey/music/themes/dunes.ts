// « Aube des dunes »: a caravan under way. D mixolydian, in groups of three, three and two; hand drums, a guitar and an
// oboe, then a whole dance floor.
import { DANCE_IN_FOUR } from '../dance.ts';
import { FOUR_FOUR } from '../notation.ts';
import { bass, beat, counter, figure, melody, pad, stabs } from '../parts.ts';
import { compose } from '../theme.ts';

export const DUNES = compose({
    id: 'aube-des-dunes',
    tempo: [122, 138],
    meter: FOUR_FOUR,
    scale: 'D E F# G A B C',
    sections: [
        {
            chords: 'D | C/D | G/B | D | Bm7 | G | Em7 | Asus4 A',
            melody: `D4:3 A4:3 D5:2 | E5:3 D5:3 C5:2 | D5:3 B4:3 G4:2 | A4:6 _:2
                | D4:3 A4:3 D5:2 | G5:3 F#5:3 D5:2 | E5:2 D5:2 B4:2 G4:2 | A4:4 B4:2 C#5:2`,
            counter: `F#5:8 | G5:8 | G5:4 F#5:2 E5:2 | F#5:2 A5:2 C6:2 B5:2
                | F#5:4 A5:4 | B5:8 | G5:4 B5:4 | A5:4 G5:2 E5:2`,
        },
        {
            chords: 'G | D/F# | Em7 | D | C | G/B | Asus4 | A',
            melody: `B4:2 D5:2 G5:3 A5 | F#5:6 D5:2 | E5:2 G5:2 B5:3 A5 | A5:3 G5 F#5:4
                | G5:2 E5:2 C5:3 D5 | D5:6 B4:2 | E5:2 D5:2 E5:2 G5:2 | A5:6 C#5:2`,
            counter: `G4:4 B4:4 | A4:4 D4:4 | G4:4 E4:4 | F#4:3 G4 A4:4
                | G4:4 E4:4 | G4:2 A4:2 B4:2 G4:2 | D4:4 E4:4 | E4:2 C#4:2 E4:4`,
        },
        {
            chords: 'D5 | F | C | G | D5 | F | G7 | A',
            melody: `D5 D5 _ D5 C5 D5 _ A4 | F5:3 E5 C5:2 A4:2 | E5 E5 _ E5 D5 E5 _ C5 | D5:3 B4 G4:4
                | D5 D5 _ D5 C5 D5 _ E5 | A5:3 G5 F5:2 C5:2 | B4 D5 G5 _ F5 D5 B4:2 | E5:4 C#5:2 A4:2`,
            counter: 'A4:8 | C5:8 | G4:8 | B4:4 D5:4 | A4:8 | C5:4 F5:4 | D5:8 | E5:4 C#5:4',
        },
    ],
    parts: [
        melody('oboe', -1, 0, { to: 2, pass: 0 }),
        melody('flute', -1, 12, { to: 2, pass: 1, in: 'AC' }),
        melody('flute', -1, 0, { to: 2, in: 'B' }),
        melody('horns', 1, -12, { from: 2, in: 'A', players: 2 }),
        melody('violins', 1, 0, { from: 2, in: 'B' }),
        melody('violins', 0, 0, { from: 2, to: 2, in: 'C' }),
        melody('violas', -5, -12, { from: 2, in: 'B' }),
        melody('trumpets', -1, 0, { from: 3, in: 'AC', players: 2 }),
        melody('horns', -1, -12, { from: 3, in: 'BC' }),
        melody('violins', -3, 12, { from: 4, in: 'A' }),
        melody('flute', -3, 12, { from: 4, in: 'C' }),
        melody('trombones', -5, -12, { from: 4 }),
        melody('lead', 0, 0, { from: 4 }),

        counter('violins', -7, 0, { from: 2, in: 'A' }),
        counter('cellos', -5, -12, { in: 'BC' }),
        counter('horns', -5, -12, { from: 2, in: 'BC' }),
        pad('violas', -14, [53, 69]),
        pad('violins', -11, [76, 88], { from: 3, in: 'C', voices: 1 }),
        pad('trombones', -14, [46, 62], { from: 4 }),

        figure('guitar', -4, [50, 76], 'X.x.x.X.x.x.X.x.', '02132313', { to: 2, follow: 'all' }),
        stabs('guitar', -9, [50, 69], 'X.ox.oX.X.ox.oX.', { from: 3, voices: 4 }),
        stabs('piano', -7, [57, 76], 'X.....X.....X...', { from: 2, to: 2 }),
        stabs('piano', -5, [60, 79], 'X..X..X.X..X..X.', { from: 3 }),
        figure('pluck', -10, [69, 93], 'XxxXxxXxXxxXxxXx', '0213', { from: 4, follow: 'accents' }),
        figure('harp', -4, [62, 89], 'x.x.x.x.x.x.x.x.', '02132313', { from: 3, on: 'air', follow: 'all' }),
        figure('violas.short', -9, [55, 76], 'XooXooXoXooXooXo', '2102102021021020', { to: 1, follow: 'accents' }),
        figure('violas.short', -5, [55, 76], 'XooXooXoXooXooXo', '2102102021021020', { from: 2, follow: 'accents' }),
        figure('violins.short', -7, [67, 88], 'X..X..X.X..X..X.', '2', { from: 3, follow: 'accents' }),
        stabs('violins.pizz', -9, [62, 79], '..x...x...x...x.', { to: 3, in: 'C' }),

        bass('cellos.pizz', -4, 36, 'X.....X.....X...', '115', { to: 1 }),
        bass('basses.pizz', -2, 28, 'X.....X.....X...', '1', { to: 1, on: 'ground' }),
        bass('cellos.short', -2, 36, 'X.o.o.X.o.o.X.o.', '11111585', { from: 2 }),
        bass('basses.short', 1, 28, 'X.....X.....X...', '1', { from: 2, to: 2, on: 'ground' }),
        stabs('horns.short', -8, [50, 66], 'X.....X.....X...', { from: 3, in: 'BC' }),
        stabs('trombones.short', -7, [48, 64], 'X.....X.....X...', { from: 4 }),

        ...DANCE_IN_FOUR,
        beat('giant', 0, 'X.....x.X.......|X.....x.X...x.x.', { from: 2, to: 2, on: 'ground' }),
        beat('tumba', -5, 'X.......X..x....'),
        beat('conga', -5, '..X...X...o.X..o'),
        beat('quinto', -8, '...xo..xo.x..xox', { from: 2 }),
        beat('shaker', -9, 'xoXoxoXoxoXoxoXo'),
        beat('tambourine', -9, '....X.......X.x.', { from: 2 }),
        beat('snare', -12, 'xooxooxoxooxooxx', { from: 4 }),
    ],
});
