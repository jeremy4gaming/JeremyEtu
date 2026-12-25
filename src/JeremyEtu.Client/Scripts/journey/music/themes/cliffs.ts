// « Les falaises roses »: a ride along the edge. B flat major at a gallop, for the brass and a guitar; it borrows two
// chords from the minor on its way back.
import { DANCE_IN_FOUR } from '../dance.ts';
import { FOUR_FOUR } from '../notation.ts';
import { bass, beat, counter, figure, melody, pad, stabs } from '../parts.ts';
import { compose } from '../theme.ts';

export const CLIFFS = compose({
    id: 'les-falaises-roses',
    tempo: [126, 142],
    meter: FOUR_FOUR,
    scale: 'Bb C D Eb F G A',
    sections: [
        {
            chords: 'Bb | Eb | Gm | F | Bb | Eb | Cm | F7',
            melody: `Bb3:3 F4 Bb4:4 | G4:3 F4 Eb4:2 G4:2 | D5:3 C5 Bb4:4 | C5:3 Bb4 A4:2 F4:2
                | Bb3:3 F4 Bb4:3 C5 | Eb5:3 D5 Bb4:2 G4:2 | C5:3 D5 Eb5:2 C5:2 | F5:4 Eb5:2 C5:2`,
            counter: `_:5 Bb4:.5 Bb4:.5 D5 F5 | Eb5:4 _:4 | _:5 Bb4:.5 Bb4:.5 D5 G5 | F5:4 _:4
                | _:5 Bb4:.5 Bb4:.5 D5 F5 | G5:4 _:4 | _:4 G4 C5 Eb5 G5 | A5:4 _:4`,
        },
        {
            chords: 'Eb | F/Eb | Dm7 | Gm | Cm7 | F | Gb | Ab7',
            melody: `G4:2 Bb4:2 Eb5:3 F5 | F5:3 Eb5 C5:4 | D5:2 F5:2 A5:3 G5 | G5:3 F5 D5:4
                | Eb5:2 D5:2 C5:2 Eb5:2 | F5:3 Eb5 C5:2 A4:2 | Bb4:3 Db5 Gb5:4 | Ab5:3 Gb5 Eb5:2 C5:2`,
            counter: `Bb4:4 G4:4 | A4:4 C5:4 | F4:4 A4:4 | Bb4:4 G4:4
                | G4:4 Bb4:4 | A4:4 F4:4 | Gb4:4 Bb4:4 | Ab4:4 C5:4`,
        },
        {
            chords: 'Gm | F/A | Bb | Eb | Cm | Gm/Bb | Cm7 | F7sus4 F7',
            melody: `D5 D5:.5 D5:.5 D5:2 G5:4 | F5 F5:.5 F5:.5 F5:2 C5:4 | D5 D5:.5 D5:.5 D5:2 F5:4 | G5:3 F5 Eb5:4
                | Eb5 Eb5:.5 Eb5:.5 Eb5:2 G5:4 | D5 D5:.5 D5:.5 D5:2 Bb5:4 | G5:3 F5 Eb5:2 C5:2 | Bb4:4 A4:2 C5:2`,
            counter: 'Bb4:8 | A4:8 | Bb4:4 D5:4 | Bb4:4 G4:4 | C5:8 | Bb4:4 D5:4 | Eb5:4 C5:4 | C5:4 Eb5:4',
        },
    ],
    parts: [
        melody('flute', -1, 12, { to: 2, in: 'A' }),
        melody('oboe', -1, 0, { to: 2, in: 'BC' }),
        melody('horns', 2, 0, { from: 2, in: 'A', players: 2 }),
        melody('trombones', -2, 0, { from: 2, in: 'A', top: 70 }),
        melody('violins', 0, 0, { from: 2, in: 'B' }),
        melody('horns', 0, -12, { from: 2, in: 'BC', players: 2 }),
        melody('trumpets', 0, 0, { from: 2, in: 'C', players: 2 }),
        melody('trumpets', -1, 0, { from: 3, in: 'B', players: 2 }),
        melody('trumpets', 0, 0, { from: 4, in: 'A', players: 2 }),
        melody('violins', -2, 12, { from: 4, in: 'A' }),
        melody('flute', -3, 12, { from: 4, in: 'BC' }),
        melody('lead', 0, 12, { from: 4, in: 'A' }),
        melody('lead', 0, 0, { from: 4, in: 'BC' }),

        counter('trumpets.short', -4, 0, { from: 2, in: 'A', players: 2 }),
        counter('cellos', -5, -12, { in: 'BC' }),
        counter('violas', -7, 0, { from: 2, in: 'BC' }),
        pad('violas', -14, [53, 69], { in: 'A' }),
        pad('violins', -7, [76, 88], { from: 3, in: 'AC', voices: 1 }),
        pad('trombones', -12, [46, 62], { from: 4 }),

        figure('guitar', -4, [50, 76], 'X.xxX.xxX.xxX.xx', '021302130213', { to: 2, follow: 'accents' }),
        stabs('guitar', -9, [50, 69], 'X.xoX.xoX.xoX.xo', { from: 3, voices: 4 }),
        stabs('piano', -7, [58, 77], 'X.....X.....X...', { from: 2, to: 2 }),
        stabs('piano', -5, [60, 79], 'X..X..X...X.X...', { from: 3 }),
        figure('pluck', -10, [69, 93], 'X.xxX.xxX.xxX.xx', '021302130213', { from: 4, follow: 'accents' }),
        figure('harp', -4, [62, 89], 'x.x.x.x.x.x.x.x.', '01232343', { from: 3, on: 'air', follow: 'all' }),
        figure('violas.short', -9, [55, 77], 'X.ooX.ooX.ooX.oo', '201', { to: 1, follow: 'accents' }),
        figure('violas.short', -5, [55, 77], 'X.xxX.xxX.xxX.xx', '201', { from: 2, follow: 'accents' }),
        figure('violins.short', -7, [67, 89], 'X...X...X...X...', '2', { from: 2, to: 2, follow: 'accents' }),
        figure('violins.short', -7, [67, 89], 'X.xxX.xxX.xxX.xx', '201', { from: 3, follow: 'accents' }),

        bass('cellos.pizz', -4, 36, 'X...X...X...X.x.', '11515', { to: 1 }),
        bass('basses.pizz', -2, 28, 'X.......X.......', '1', { to: 1, on: 'ground' }),
        bass('cellos.short', -2, 36, 'X.xxX.xxX.xxX.xx', '111111111585', { from: 2 }),
        bass('basses.short', 1, 28, 'X...x...X...x.x.', '1', { from: 2, to: 2, on: 'ground' }),
        stabs('horns.short', -8, [50, 66], 'X.....X.....X...', { from: 3, in: 'BC' }),
        stabs('trombones.short', -6, [48, 64], 'X.....X.....X...', { from: 4 }),

        ...DANCE_IN_FOUR,
        beat('giant', 0, 'X.....xxX.....x.|X.....xxX..x..xx', { from: 2, to: 2, on: 'ground' }),
        beat('tenor', -9, '....X.......X..x', { from: 3 }),
        beat('snare', -13, 'X.ooX.ooX.ooX.oo', { to: 2 }),
        beat('snare', -9, 'X.xxX.xxX.xxX.xx|X.xxX.xxX.xxXxxx', { from: 3 }),
        beat('tambourine', -10, '..x...x...x...x.', { from: 2 }),
        beat('shaker', -10, 'X.xoX.xoX.xoX.xo'),
        bass('timpani', -3, 43, 'X.......X...x.x.', '1151', { from: 2, to: 2, on: 'ground' }),
    ],
});
