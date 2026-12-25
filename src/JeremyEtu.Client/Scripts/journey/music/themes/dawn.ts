// « Aube retrouvée »: the end of the Voyage. The call of the dunes comes back in G major, wide and bright, for the whole
// orchestra; its last two chords, borrowed from the minor, lift it towards its return.
import { DANCE_IN_FOUR } from '../dance.ts';
import { FOUR_FOUR } from '../notation.ts';
import { bass, beat, counter, figure, melody, pad, stabs } from '../parts.ts';
import { compose } from '../theme.ts';

export const DAWN = compose({
    id: 'aube-retrouvee',
    tempo: [120, 136],
    meter: FOUR_FOUR,
    scale: 'G A B C D E F#',
    sections: [
        {
            chords: 'G | D/F# | C/E | G/D | Em7 | C | Am7 | Dsus4 D',
            melody: `G4:3 D5 G5:4 | A5:3 G5 F#5:2 D5:2 | G5:3 E5 C5:4 | D5:8
                | G4:3 D5 G5:4 | C6:3 B5 G5:4 | A5:2 G5:2 E5:2 C5:2 | D5:4 E5:2 F#5:2`,
            counter: `B4:4 D5:4 | D5:4 A4:4 | C5:4 G4:4 | B4:2 C5:2 D5:2 B4:2
                | B4:4 E5:4 | E5:4 C5:4 | C5:4 E5:4 | G4:4 A4:4`,
        },
        {
            chords: 'C | G/B | Am7 | G | C | D/C | Bm7 | Em',
            melody: `E5:4 G5:4 | D5:6 B4:2 | C5:3 D5 E5:4 | D5:6 G4 A4
                | E5:4 G5:4 | A5:6 F#5:2 | B5:3 A5 F#5:2 D5:2 | G5:6 E5:2`,
            counter: `C5:4 E5:4 | B4:4 D5:4 | A4:4 C5:4 | B4:2 A4:2 G4:2 B4:2
                | C5:4 E5:4 | F#5:4 D5:4 | D5:4 B4:4 | B4:4 G4:4`,
        },
        {
            chords: 'Em | C | G | D | Em | C | Eb | F',
            melody: `B4:3 E5 G5:4 | E5:3 G5 C6:4 | B5:3 A5 G5:2 D5:2 | F#5:4 A5:4
                | B5:3 A5 G5:2 E5:2 | G5:3 E5 C5:4 | Bb4:3 Eb5 G5:4 | A5:3 G5 F5:2 C5:2`,
            counter: `G4:4 B4:4 | C5:4 E5:4 | D5:4 B4:4 | A4:4 D5:4
                | G4:4 B4:4 | E5:4 C5:4 | Eb5:4 Bb4:4 | C5:4 A4:4`,
        },
    ],
    parts: [
        melody('flute', 0, 0, { to: 2, in: 'AC' }),
        melody('oboe', 0, 0, { to: 2, in: 'B' }),
        melody('violins', 0, 0, { from: 2 }),
        melody('horns', 1, -12, { from: 2, players: 2 }),
        melody('trumpets', 0, 0, { from: 3, players: 2 }),
        melody('trombones', -3, -12, { from: 4 }),
        melody('flute', -3, 12, { from: 4 }),
        melody('glock', -15, 12, { from: 3 }),
        melody('lead', 0, 0, { from: 4 }),

        counter('cellos', -5, -12),
        counter('violas', -6, 0, { from: 2 }),
        pad('violas', -13, [53, 69], { to: 1 }),
        pad('violins', -11, [76, 88], { from: 2, voices: 1 }),
        pad('trombones', -12, [46, 62], { from: 3 }),

        figure('harp', -5, [50, 84], 'xxxxxxxxxxxxxxxx', '0123432101234321', { to: 3, follow: 'all' }),
        figure('harp', -4, [62, 89], 'x.x.x.x.x.x.x.x.', '01232343', { from: 4, on: 'air', follow: 'all' }),
        stabs('piano', -6, [55, 74], 'X.....X.X...X...', { to: 2 }),
        stabs('piano', -5, [59, 78], 'X..X..X.X..X..X.', { from: 3 }),
        stabs('guitar', -9, [50, 69], 'X.xoX.xoX.xoX.xo', { from: 2, voices: 4 }),
        figure('pluck', -10, [69, 93], 'XxxxXxxxXxxxXxxx', '0123', { from: 4, follow: 'accents' }),
        figure('violas.short', -6, [55, 76], 'XoooXoooXoooXooo', '2101210121012101', { from: 2, follow: 'accents' }),
        figure('violins.short', -8, [67, 88], 'X.ooX.ooX.ooX.oo', '201', { from: 3, follow: 'accents' }),

        bass('cellos.pizz', -3, 36, 'X.....X.X...X.X.', '11585', { to: 1 }),
        bass('basses.pizz', -1, 28, 'X.......X.......', '1', { to: 1, on: 'ground' }),
        bass('cellos.short', -2, 36, 'X.x.x.x.X.x.x.x.', '11151185', { from: 2 }),
        bass('basses.short', 1, 28, 'X.......X...x...', '115', { from: 2, to: 2, on: 'ground' }),
        stabs('horns.short', -9, [50, 66], 'X.....X.X.......', { from: 4 }),
        stabs('trombones.short', -6, [48, 64], 'X.....X.X...X...', { from: 4 }),

        ...DANCE_IN_FOUR,
        beat('giant', 0, 'X.....x.X.......|X.....x.X...x.xx', { from: 2, to: 2, on: 'ground' }),
        beat('conga', -8, '..x.x...x.x.x..x', { to: 2 }),
        beat('snare', -13, 'X..oX.o.X..oX.oo', { to: 2 }),
        beat('snare', -9, 'X..xX.x.X..xX.xx', { from: 3 }),
        beat('shaker', -10, 'XoxoXoxoXoxoXoxo'),
        beat('tambourine', -10, '....X.......X...', { from: 2 }),
        beat('triangle', -16, 'x.......x.......', { to: 2 }),
        bass('timpani', -2, 43, 'X.......x...x.x.', '1151', { from: 2, to: 2, on: 'ground' }),
    ],
});
