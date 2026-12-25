// « Arches de lune »: a clock under the stars. A minor, a piano, and a wide melody over drums that walk twice as slowly as
// the sixteenths of the marimba, until they dance; its third section goes down by half-steps.
import { DANCE_IN_FOUR } from '../dance.ts';
import { FOUR_FOUR } from '../notation.ts';
import { bass, beat, counter, figure, melody, pad, stabs } from '../parts.ts';
import { compose } from '../theme.ts';

export const ARCHES = compose({
    id: 'arches-de-lune',
    tempo: [116, 130],
    meter: FOUR_FOUR,
    scale: 'A B C D E F G',
    sections: [
        {
            chords: 'Am | F | C | G | Am | F | Dm | E',
            melody: `A4:4 E5:4 | A5:6 G5:2 | G5:3 E5 C5:4 | D5:6 B4:2
                | C5:4 E5:4 | A5:6 C6:2 | A5:3 G5 F5:2 D5:2 | E5:4 G#4:2 B4:2`,
            counter: `_:4 C5:2 B4:2 | C5:4 A4:4 | G4:4 E4:4 | B4:4 D5:2 G4:2
                | A4:4 C5:4 | C5:4 A4:4 | D5:4 A4:4 | B4:2 C5:2 B4:2 G#4:2`,
        },
        {
            chords: 'F | G | Em7 | Am7 | Dm7 | G | C | E',
            melody: `A4:3 C5 F5:4 | G5:3 F5 D5:4 | B4:3 D5 G5:4 | E5:3 D5 C5:4
                | F5:3 E5 D5:2 F5:2 | G5:3 A5 B5:4 | C6:4 G5:2 E5:2 | E5:3 D5 B4:2 G#4:2`,
            counter: `C5:4 A4:4 | B4:4 D5:4 | G4:4 B4:4 | C5:4 G4:4
                | A4:4 F4:4 | B4:4 D5:4 | E5:4 C5:4 | B4:4 D5:4`,
        },
        {
            chords: 'Am | Am/G | F#m7b5 | F | C/E | Dm7 | E7sus4 | E7',
            melody: `E5:6 C5:2 | E5:6 A4:2 | E5:4 C5:2 A4:2 | A5:6 G5:2
                | G5:4 E5:2 C5:2 | F5:4 E5:2 D5:2 | A5:4 E5:2 D5:2 | G#5:4 B5:2 D5:2`,
            counter: `A4:4 C5:4 | C5:4 A4:4 | C5:4 A4:4 | C5:4 F4:4
                | E4:4 G4:4 | A4:4 D5:4 | B4:4 A4:4 | B4:4 G#4:4`,
        },
    ],
    parts: [
        melody('oboe', 0, 0, { to: 2, pass: 0 }),
        melody('flute', 0, 0, { to: 2, pass: 1 }),
        melody('violins', 1, 0, { from: 2 }),
        melody('cellos', -4, -12, { from: 2, in: 'AC' }),
        melody('horns', 2, -12, { from: 3, players: 2 }),
        melody('trumpets', 0, 0, { from: 4, players: 2 }),
        melody('trombones', -3, -12, { from: 4 }),
        melody('flute', -3, 12, { from: 4 }),
        melody('lead', 0, 0, { from: 4 }),

        counter('cellos', -5, -12, { in: 'B' }),
        counter('violas', -7, 0, { from: 2 }),
        counter('horns', -5, -12, { from: 2, to: 2, in: 'AC' }),
        pad('violas', -14, [53, 69], { to: 1 }),
        pad('violins.trem', -14, [69, 84], { from: 2 }),
        pad('trombones', -12, [46, 62], { from: 4 }),

        figure('marimba', -6, [57, 84], 'XoxoXoxoXoxoXoxo', '2031203120312031', { follow: 'accents' }),
        figure('violins.pizz', -9, [69, 88], '..x...x...x.x.x.', '02132', { to: 3, follow: 'all' }),
        figure('piano', -5, [52, 81], 'X...x...x...x...', '0213', { to: 2, follow: 'all' }),
        stabs('piano', -5, [60, 79], 'X..X..X...X..X..', { from: 3 }),
        figure('guitar', -7, [52, 76], 'x..x..x.x..x..x.', '02132313', { from: 2, follow: 'all' }),
        figure('pluck', -10, [69, 93], 'XxxxXxxxXxxxXxxx', '2031', { from: 4, follow: 'accents' }),
        figure('harp', -4, [62, 89], 'x.x.x.x.x.x.x.x.', '02132313', { from: 2, on: 'air', follow: 'all' }),
        figure('glock', -16, [81, 100], 'x.....x.....x...', '021', { from: 2, on: 'air', follow: 'all' }),
        figure('violas.short', -6, [55, 76], 'XooXooXooXooXoXo', '2102102102102021', { from: 3, follow: 'accents' }),
        figure('violins.short', -8, [67, 88], 'X..X..X..X..X.X.', '2', { from: 4, follow: 'accents' }),

        bass('cellos.pizz', -3, 36, 'X.....x...X...x.', '1158', { to: 1 }),
        bass('basses.pizz', -1, 28, 'X.........X.....', '1', { to: 1, on: 'ground' }),
        bass('cellos.short', -3, 36, 'X.oxX.oxX.oxX.ox', '111111111858', { from: 2 }),
        bass('basses.short', 1, 28, 'X.........X...x.', '115', { from: 2, to: 2, on: 'ground' }),
        stabs('trombones.short', -6, [48, 64], 'X.........X.....', { from: 4 }),

        ...DANCE_IN_FOUR,
        beat('giant', 1, 'X.........x.....|X.......x.x..x..', { from: 2, to: 2, on: 'ground' }),
        beat('sticks', -11, 'X.o.x.o.X.o.x.oo', { to: 2 }),
        beat('shaker', -11, 'xoXoxoXoxoXoxoXo'),
        beat('tambourine', -8, '....X.......X...', { from: 2 }),
        beat('triangle', -16, 'x...............', { to: 3 }),
        bass('timpani', -3, 43, 'X.........x...x.', '115', { from: 2, to: 2, on: 'ground' }),
        beat('snare', -13, 'oooxooxooxoooxxx', { from: 4 }),
    ],
});
