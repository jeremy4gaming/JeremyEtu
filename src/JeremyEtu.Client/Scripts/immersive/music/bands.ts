// The styles: which instruments play, and the patterns that make people move. One sign per sixteenth note.
import { PATCHES } from './patches.ts';
import type { Drum, KickShape } from './synth/kit.ts';
import type { Patch } from './synth/voice.ts';

/** `x` is a full hit, `o` a soft one, `,` hardly one. */
export type Beat = Partial<Record<Drum, string>>;

export interface Band {
    kick: Omit<KickShape, 'note'>;
    /** Share of a sixteenth by which every other one comes late. */
    swing: number;
    sounds: {
        bass: Patch;
        /** Bass of the drops, when it is not the same. */
        heavyBass?: Patch;
        /** Chords of the quiet parts, then those of the drops. */
        keys: Patch;
        chords: Patch;
        /** Sings the hook in the drops. */
        lead: Patch;
        /** Announces it before, and sings along. */
        double: Patch;
        /** Sings the verses. */
        voice: Patch;
        arpeggio: Patch;
    };
    /** Seconds between two strings, when the chords are strummed. */
    strum: number;
    /** Drums that start a song, those of a verse and those of a drop. */
    drums: { light: Beat; groove: Beat; full: Beat };
    /** Degrees above the bass of the bar: 1 is its root, 8 the octave. */
    bass: { groove: string; full: string };
    /** When the chords are hit. */
    chords: { groove: string; full: string };
    /** Times per beat that the filter of the heavy bass closes, note after note. */
    wobble?: string;
}

const FOUR = 'x...x...x...x...';
const BACKBEAT = '....x.......x...';
const OFFBEAT = '..x...x...x...x.';

/** A guitar and feet on the floor, then the whole room sings. */
const folk: Band = {
    kick: { punch: 165, length: 0.17, drive: 0.3 },
    swing: 0.14,
    sounds: {
        bass: PATCHES.roundBass,
        keys: PATCHES.guitar,
        chords: PATCHES.wall,
        lead: PATCHES.anthem,
        double: PATCHES.guitar,
        voice: PATCHES.piano,
        arpeggio: PATCHES.guitar,
    },
    strum: 0.013,
    drums: {
        light: { stomp: 'x.......x.......', clap: BACKBEAT, shaker: 'o.,.o.,.o.,.o.,.' },
        groove: { kick: FOUR, stomp: 'x.......x.......', clap: BACKBEAT, shaker: 'o,x,o,x,o,x,o,x,' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: OFFBEAT, shaker: 'o,x,o,x,o,x,o,x,' },
    },
    bass: { groove: '1-----1-1---1---', full: '1--1--1-1--1--8-' },
    chords: { groove: 'x---x-x---x-x-x-', full: 'x--x--x-x--x--x-' },
};

/** Piano chords that push, and a lead as wide as a stadium. */
const house: Band = {
    kick: { punch: 170, length: 0.16, drive: 0.35 },
    swing: 0.08,
    sounds: {
        bass: PATCHES.roundBass,
        keys: PATCHES.piano,
        chords: PATCHES.wall,
        lead: PATCHES.anthem,
        double: PATCHES.piano,
        voice: PATCHES.pluck,
        arpeggio: PATCHES.pluck,
    },
    strum: 0,
    drums: {
        light: { kick: FOUR, hat: '..o...o...o...o.' },
        groove: { kick: FOUR, clap: BACKBEAT, hat: 'o.x.o.x.o.x.o.x,', shaker: ',,o,,,o,,,o,,,o,' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: OFFBEAT, hat: 'o,o,o,o,o,o,o,o,' },
    },
    bass: { groove: '1--1--1-1--1--8-', full: '..1-..1-..1-..81' },
    chords: { groove: 'x--x--x-x---x---', full: 'x--x--x-x--x--x-' },
};

/** Sticks on wood, and a flute over the sea. */
const tropical: Band = {
    kick: { punch: 150, length: 0.17, drive: 0.2 },
    swing: 0.12,
    sounds: {
        bass: PATCHES.roundBass,
        keys: PATCHES.piano,
        chords: PATCHES.stab,
        lead: PATCHES.breeze,
        double: PATCHES.mallet,
        voice: PATCHES.mallet,
        arpeggio: PATCHES.mallet,
    },
    strum: 0,
    drums: {
        light: { kick: 'x.......x.......', shaker: 'o,o,o,o,o,o,o,o,' },
        groove: { kick: FOUR, clap: BACKBEAT, shaker: 'o,x,o,x,o,x,o,x,', tom: '......,.......,,' },
        full: { kick: FOUR, clap: BACKBEAT, openHat: OFFBEAT, shaker: 'ooxoooxoooxoooxo', tom: '...,......,...,.' },
    },
    bass: { groove: '1-----1---1-----', full: '1--1--.-1-..1-8-' },
    chords: { groove: 'x-----x---x-----', full: '..x-..x-..x-..x-' },
};

const trance: Band = {
    kick: { punch: 190, length: 0.13, drive: 0.4 },
    swing: 0,
    sounds: {
        bass: PATCHES.quickBass,
        keys: PATCHES.piano,
        chords: PATCHES.wall,
        lead: PATCHES.anthem,
        double: PATCHES.piano,
        voice: PATCHES.pluck,
        arpeggio: PATCHES.pluck,
    },
    strum: 0,
    drums: {
        light: { kick: FOUR, hat: OFFBEAT },
        groove: { kick: FOUR, clap: BACKBEAT, openHat: '..o...o...o...o.', hat: 'o.,.o.,.o.,.o.,.' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: OFFBEAT, hat: 'oo,ooo,ooo,ooo,o' },
    },
    bass: { groove: '..1...1...1...1.', full: '.111.111.111.181' },
    chords: { groove: 'x-------x-------', full: 'x-xx-xx-x-xx-xx-' },
};

const electro: Band = {
    kick: { punch: 210, length: 0.15, drive: 0.55 },
    swing: 0,
    sounds: {
        bass: PATCHES.quickBass,
        heavyBass: PATCHES.growl,
        keys: PATCHES.piano,
        chords: PATCHES.stab,
        lead: PATCHES.anthem,
        double: PATCHES.chipLead,
        voice: PATCHES.chipLead,
        arpeggio: PATCHES.chipPluck,
    },
    strum: 0,
    drums: {
        light: { kick: FOUR, hat: 'o.o.o.o.o.o.o.o.' },
        groove: { kick: FOUR, snare: BACKBEAT, clap: BACKBEAT, hat: 'x.o.x.o.x.o.x.oo' },
        full: {
            kick: 'x...x...x..xx.x.',
            snare: BACKBEAT,
            clap: BACKBEAT,
            openHat: OFFBEAT,
            hat: 'xooxxooxxooxxoox',
        },
    },
    bass: { groove: '1.1.8.1.1.1.8.7.', full: '1-.1-.8.1-.1-.7.' },
    chords: { groove: 'x..x..x...x.....', full: 'x..x..x.x..x..x.' },
    wobble: '24328416',
};

const chip: Band = {
    kick: { punch: 230, length: 0.11, drive: 0.4 },
    swing: 0,
    sounds: {
        bass: PATCHES.chipBass,
        keys: PATCHES.piano,
        chords: PATCHES.stab,
        lead: PATCHES.chipLead,
        double: PATCHES.bell,
        voice: PATCHES.chipLead,
        arpeggio: PATCHES.chipPluck,
    },
    strum: 0,
    drums: {
        light: { kick: FOUR, hat: '..o...o...o...o.' },
        groove: { kick: FOUR, snare: BACKBEAT, hat: 'o.o.o.o.o.o.o.oo' },
        full: {
            kick: 'x...x.x.x...x...',
            snare: BACKBEAT,
            clap: BACKBEAT,
            openHat: OFFBEAT,
            hat: 'xoxoxoxoxoxoxoxo',
        },
    },
    bass: { groove: '1.8.1.8.1.8.1.8.', full: '1.81.81.1.81.818' },
    chords: { groove: '..x...x...x...x.', full: '..x..x..x.x..x..' },
};

/** Half as many beats, twice as heavy: the melody has all the room. */
const dubstep: Band = {
    kick: { punch: 220, length: 0.2, drive: 0.6 },
    swing: 0,
    sounds: {
        bass: PATCHES.roundBass,
        heavyBass: PATCHES.growl,
        keys: PATCHES.piano,
        chords: PATCHES.wall,
        lead: PATCHES.anthem,
        double: PATCHES.piano,
        voice: PATCHES.bell,
        arpeggio: PATCHES.pluck,
    },
    strum: 0,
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
    chords: { groove: 'x-------x-------', full: 'x-----x-x---x---' },
    wobble: '23464823',
};

const drumAndBass: Band = {
    kick: { punch: 230, length: 0.11, drive: 0.5 },
    swing: 0,
    sounds: {
        bass: PATCHES.roundBass,
        heavyBass: PATCHES.reese,
        keys: PATCHES.piano,
        chords: PATCHES.wall,
        lead: PATCHES.anthem,
        double: PATCHES.piano,
        voice: PATCHES.piano,
        arpeggio: PATCHES.pluck,
    },
    strum: 0,
    drums: {
        light: { kick: 'x.......x.......', hat: 'x.o.x.o.x.o.x.o.' },
        groove: { kick: 'x.........x.....', snare: '....x..,.,..x...', hat: 'x.o.x.o.x.o.x.o.' },
        full: {
            kick: 'x.x.......x.....',
            snare: '....x..o.o..x..o',
            clap: BACKBEAT,
            openHat: '......x.......x.',
            hat: 'x.x.x.x.x.x.x.x.',
            shaker: ',,o,,,o,,,o,,,o,',
        },
    },
    bass: { groove: '1-------1---1---', full: '1--1----1-1-7-8-' },
    chords: { groove: 'x-----x-----x---', full: 'x-----x---------' },
};

/** The kick is the bass: its tail is torn, and plays the root of the song. */
const hardstyle: Band = {
    kick: { punch: 330, length: 0.24, drive: 1.2 },
    swing: 0,
    sounds: {
        bass: PATCHES.quickBass,
        heavyBass: PATCHES.reese,
        keys: PATCHES.piano,
        chords: PATCHES.wall,
        lead: PATCHES.screech,
        double: PATCHES.piano,
        voice: PATCHES.pluck,
        arpeggio: PATCHES.pluck,
    },
    strum: 0,
    drums: {
        light: { kick: FOUR, hat: OFFBEAT },
        groove: { kick: FOUR, clap: BACKBEAT, openHat: OFFBEAT, hat: 'o.o.o.o.o.o.o.o.' },
        full: { kick: FOUR, clap: BACKBEAT, snare: BACKBEAT, openHat: OFFBEAT, hat: 'ooxoooxoooxoooxo' },
    },
    bass: { groove: '..1...1...1...1.', full: '..1-..1-..1-..11' },
    chords: { groove: 'x-------x-------', full: 'x--x--x-x--x--x-' },
};

export const BANDS = { folk, house, tropical, trance, electro, chip, dubstep, drumAndBass, hardstyle } as const;
export type BandName = keyof typeof BANDS;
