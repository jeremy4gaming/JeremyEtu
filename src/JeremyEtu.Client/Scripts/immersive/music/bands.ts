// The styles: which instruments play, and the patterns that make people move. One sign per sixteenth note.
import { PATCHES } from './patches.ts';
import type { Drum, KickShape } from './synth/kit.ts';
import type { Patch } from './synth/voice.ts';

/** `x` is a full hit, `o` a soft one, `,` hardly one. */
export type Beat = Partial<Record<Drum, string>>;

export interface Band {
    kick: Omit<KickShape, 'note'>;
    sounds: {
        bass: Patch;
        /** Bass of the drops, when it is not the same. */
        heavyBass?: Patch;
        chords: Patch;
        lead: Patch;
        /** Sings the verses and the breaks. */
        voice: Patch;
        arpeggio: Patch;
    };
    /** Drums that start a song, those of a verse and those of a drop. */
    drums: { light: Beat; groove: Beat; full: Beat };
    /** Degrees above the chord of the bar: 1 is its root, 8 the octave. */
    bass: { groove: string; full: string };
    /** When the chords are hit. */
    chords: { groove: string; full: string };
    /** Times per beat that the filter of the heavy bass closes, note after note. */
    wobble?: string;
}

const FOUR = 'x...x...x...x...';
const BACKBEAT = '....x.......x...';

const house: Band = {
    kick: { punch: 170, length: 0.16, drive: 0.35 },
    sounds: {
        bass: PATCHES.roundBass,
        chords: PATCHES.wall,
        lead: PATCHES.sawLead,
        voice: PATCHES.pluck,
        arpeggio: PATCHES.pluck,
    },
    drums: {
        light: { kick: FOUR, hat: '..o...o...o...o.' },
        groove: { kick: FOUR, clap: BACKBEAT, hat: 'o.x.o.x.o.x.o.x,' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: '..x...x...x...x.', hat: 'o,o,o,o,o,o,o,o,' },
    },
    bass: { groove: '1--1--1-1--1--8-', full: '..1-..1-..1-..81' },
    chords: { groove: 'x.....x.....x...', full: 'x--x--x-x--x--x-' },
};

const trance: Band = {
    kick: { punch: 190, length: 0.13, drive: 0.4 },
    sounds: {
        bass: PATCHES.quickBass,
        chords: PATCHES.wall,
        lead: PATCHES.sawLead,
        voice: PATCHES.pluck,
        arpeggio: PATCHES.pluck,
    },
    drums: {
        light: { kick: FOUR, hat: '..x...x...x...x.' },
        groove: { kick: FOUR, clap: BACKBEAT, openHat: '..o...o...o...o.', hat: 'o.,.o.,.o.,.o.,.' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: '..x...x...x...x.', hat: 'oo,ooo,ooo,ooo,o' },
    },
    bass: { groove: '..1...1...1...1.', full: '.111.111.111.181' },
    chords: { groove: 'x---------------', full: 'x-xx-xx-x-xx-xx-' },
};

const electro: Band = {
    kick: { punch: 210, length: 0.15, drive: 0.55 },
    sounds: {
        bass: PATCHES.quickBass,
        heavyBass: PATCHES.growl,
        chords: PATCHES.stab,
        lead: PATCHES.sawLead,
        voice: PATCHES.chipLead,
        arpeggio: PATCHES.chipPluck,
    },
    drums: {
        light: { kick: FOUR, hat: 'o.o.o.o.o.o.o.o.' },
        groove: { kick: 'x...x...x..xx...', snare: BACKBEAT, hat: 'x.o.x.o.x.o.x.oo' },
        full: {
            kick: 'x...x...x..xx.x.',
            snare: BACKBEAT,
            clap: BACKBEAT,
            openHat: '..x...x...x...x.',
            hat: 'xooxxooxxooxxoox',
        },
    },
    bass: { groove: '1.1.8.1.1.1.8.7.', full: '1-.1-.8.1-.1-.7.' },
    chords: { groove: 'x..x..x...x.....', full: 'x..x..x.x..x..x.' },
    wobble: '24328416',
};

const chip: Band = {
    kick: { punch: 230, length: 0.11, drive: 0.4 },
    sounds: {
        bass: PATCHES.chipBass,
        chords: PATCHES.stab,
        lead: PATCHES.chipLead,
        voice: PATCHES.chipLead,
        arpeggio: PATCHES.chipPluck,
    },
    drums: {
        light: { kick: FOUR, hat: '..o...o...o...o.' },
        groove: { kick: 'x...x...x...x...', snare: BACKBEAT, hat: 'o.o.o.o.o.o.o.oo' },
        full: {
            kick: 'x...x.x.x...x...',
            snare: BACKBEAT,
            clap: BACKBEAT,
            openHat: '..x...x...x...x.',
            hat: 'xoxoxoxoxoxoxoxo',
        },
    },
    bass: { groove: '1.8.1.8.1.8.1.8.', full: '1.81.81.1.81.818' },
    chords: { groove: '..x...x...x...x.', full: '..x..x..x.x..x..' },
};

/** Half as many beats, twice as heavy. */
const dubstep: Band = {
    kick: { punch: 220, length: 0.2, drive: 0.6 },
    sounds: {
        bass: PATCHES.roundBass,
        heavyBass: PATCHES.growl,
        chords: PATCHES.stab,
        lead: PATCHES.screech,
        voice: PATCHES.bell,
        arpeggio: PATCHES.pluck,
    },
    drums: {
        light: { kick: 'x.......x.......', hat: 'o.o.o.o.o.o.o.o.' },
        groove: { kick: 'x.....x...x.....', snare: '........x.......', hat: 'x.o.x.o.x.o.x.oo' },
        full: {
            kick: 'x..x..x...x..x..',
            snare: '........x.......',
            clap: '........x.......',
            hat: 'x.oox.oox.oox.ox',
            openHat: '....x.......x...',
        },
    },
    bass: { groove: '1-----1---1-----', full: '1---1---1-1-1-8-' },
    chords: { groove: 'x.......x.......', full: 'x.......x..x....' },
    wobble: '23464823',
};

const drumAndBass: Band = {
    kick: { punch: 230, length: 0.11, drive: 0.5 },
    sounds: {
        bass: PATCHES.roundBass,
        heavyBass: PATCHES.reese,
        chords: PATCHES.wall,
        lead: PATCHES.sawLead,
        voice: PATCHES.bell,
        arpeggio: PATCHES.pluck,
    },
    drums: {
        light: { kick: 'x.......x.......', hat: 'x.o.x.o.x.o.x.o.' },
        groove: { kick: 'x.........x.....', snare: '....x..,.,..x...', hat: 'x.o.x.o.x.o.x.o.' },
        full: {
            kick: 'x.x.......x.....',
            snare: '....x..o.o..x..o',
            clap: BACKBEAT,
            openHat: '......x.......x.',
            hat: 'x.x.x.x.x.x.x.x.',
        },
    },
    bass: { groove: '1-------1---1---', full: '1--1----1-1-7-8-' },
    chords: { groove: 'x---------------', full: 'x-----x---------' },
};

/** The kick is the bass: its tail is torn, and plays the root of the song. */
const hardstyle: Band = {
    kick: { punch: 330, length: 0.24, drive: 1.2 },
    sounds: {
        bass: PATCHES.quickBass,
        heavyBass: PATCHES.reese,
        chords: PATCHES.wall,
        lead: PATCHES.screech,
        voice: PATCHES.pluck,
        arpeggio: PATCHES.pluck,
    },
    drums: {
        light: { kick: FOUR, hat: '..x...x...x...x.' },
        groove: { kick: FOUR, clap: BACKBEAT, openHat: '..x...x...x...x.', hat: 'o.o.o.o.o.o.o.o.' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: '..x...x...x...x.', hat: 'ooxoooxoooxoooxo' },
    },
    bass: { groove: '..1...1...1...1.', full: '..1-..1-..1-..11' },
    chords: { groove: 'x---------------', full: 'x--x--x-x--x--x-' },
};

export const BANDS = { house, trance, electro, chip, dubstep, drumAndBass, hardstyle } as const;
export type BandName = keyof typeof BANDS;
