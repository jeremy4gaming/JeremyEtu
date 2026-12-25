// The desks of the orchestra: which recordings of VSCO 2 Community Edition each of them keeps, or which instrument of
// Immersive it plays.
import type { PATCHES } from '../../Scripts/immersive/music/patches.ts';
import type { Drum } from '../../Scripts/immersive/music/synth/kit.ts';
import type { Bell } from './signal.ts';

interface Kept {
    /** Kept of each recording. */
    readonly seconds: number;
    /** Bowed or blown for as long as the note lasts. */
    readonly held?: true;
    readonly stereo?: true;
}

/** An instrument of Immersive, on these MIDI notes. */
export interface SynthSource extends Kept {
    readonly patch: keyof typeof PATCHES;
    readonly notes: readonly number[];
}

export interface KitSource extends Kept {
    readonly hit: Drum;
}

export interface RecordedSource extends Kept {
    /** A folder of the library, and which of its files. */
    readonly from: string;
    readonly takes: RegExp;
    /** Without a pitch. */
    readonly drum?: true;
    /** In hertz: under it, a microphone only heard the room. */
    readonly cut: number;
    readonly bells?: readonly Bell[];
    /** In seconds. A bow is heard a little after its attack, a drum at once: the note starts that much earlier. */
    readonly early?: number;
    /** The harp and the piano are named an octave too high. */
    readonly octave?: number;
    /** The drums that have a pitch, and no note in their name. */
    readonly tuned?: Readonly<Record<string, number>>;
}

export type DeskSource = RecordedSource | SynthSource | KitSource;

const VSCO1 = 'VSCO 1 Percussion';
const GIANT = `${VSCO1}/drums/other/ethnic/giant`;

export const DESKS: Readonly<Record<string, DeskSource>> = {
    violins: {
        from: 'Strings/Violin Section/susVib',
        takes: /_v2$/,
        seconds: 2.4,
        held: true,
        cut: 190,
        bells: [[3000, 1.5, 0.7]],
    },
    violas: {
        from: 'Strings/Viola Section/susvib',
        takes: /_(C2|E2|G2|B2|D3|F3|A3|C4)_v2_/,
        seconds: 2.4,
        held: true,
        cut: 130,
    },
    cellos: {
        from: 'Strings/Cello Section/susvib',
        takes: /_(C1|E1|G1|B1|D2|F2|A2|C3|E3|G3)_v1_/,
        seconds: 2.4,
        held: true,
        cut: 60,
        bells: [[250, -2, 1]],
    },
    'violins.trem': {
        from: 'Strings/Violin Section/Trem',
        takes: /_(B2|D3|A3|C4|E4|G4|B4)_v2/,
        seconds: 2.4,
        held: true,
        cut: 190,
    },
    'violins.short': {
        from: 'Strings/Violin Section/Spic',
        takes: /_v2_/,
        seconds: 0.6,
        cut: 170,
        bells: [[3200, 2, 0.8]],
        early: 0.018,
    },
    'violas.short': {
        from: 'Strings/Viola Section/spic',
        takes: /_v2_/,
        seconds: 0.55,
        cut: 130,
        bells: [[2600, 2.5, 0.8]],
        early: 0.022,
    },
    'cellos.short': {
        from: 'Strings/Cello Section/spic',
        takes: /_v2_/,
        seconds: 0.65,
        cut: 60,
        bells: [
            [260, -2.5, 1],
            [2000, 2, 0.8],
        ],
        early: 0.018,
    },
    'basses.short': {
        from: 'Strings/Solo Contrabass/Spic',
        takes: /_(E0|F#0|A#0|C1|D1|E1)_v3_|_G0_v3_rr2|_(F#1|G#1|A1)_v1_/,
        seconds: 0.75,
        cut: 32,
        bells: [
            [70, 3, 0.8],
            [220, -2, 1],
        ],
        early: 0.045,
    },
    'violins.pizz': {
        from: 'Strings/Violin Section/Pizz',
        takes: /_(B2|D3|F#3|A3|C4|E4|G4|B4|D5)_v2_rr2/,
        seconds: 0.6,
        cut: 150,
    },
    'violas.pizz': { from: 'Strings/Viola Section/pizz', takes: /_(E2|G2|B2|D3|A3|C4)_v2_rr2/, seconds: 0.7, cut: 110 },
    'cellos.pizz': {
        from: 'Strings/Cello Section/pizzT',
        takes: /_(C1|E1|G1|B1|D2|F2|A2|C3|E3)_v2_RR2/,
        seconds: 0.9,
        cut: 50,
        early: 0.024,
    },
    'basses.pizz': {
        from: 'Strings/Solo Contrabass/Pizz',
        takes: /_(E0|G0|A#0|C1|E1)_v3_rr1|_(D1|G#1|A1)_v1_rr1/,
        seconds: 1.1,
        cut: 30,
        early: 0.014,
    },
    horns: {
        from: 'Brass/F Horn/sus',
        takes: /_(F2_v3|A2_v3|C3_v4|D4_v1|F4_v1)_/,
        seconds: 2.4,
        held: true,
        cut: 90,
        bells: [
            [420, -1.5, 1],
            [1800, 2.5, 0.8],
        ],
        early: 0.014,
    },
    trumpets: {
        from: 'Brass/Trumpet/sus',
        takes: /_v3_/,
        seconds: 2.4,
        held: true,
        cut: 160,
        bells: [[3200, 1, 0.8]],
        early: 0.012,
    },
    trombones: {
        from: 'Brass/Tenor Trombone/sus',
        takes: /_v3_/,
        seconds: 2.4,
        held: true,
        cut: 80,
        bells: [[300, -2, 1]],
    },
    'horns.short': {
        from: 'Brass/F Horn/stac',
        takes: /_(D#1|G1|A#1|D2)_v[23]_|_(F2|A2|C3|D4|F4)_v3_|_F4_v2_rr2/,
        seconds: 0.5,
        cut: 90,
        bells: [[1800, 2, 0.8]],
        early: 0.012,
    },
    'trumpets.short': { from: 'Brass/Trumpet/stac', takes: /_v3_/, seconds: 0.55, cut: 160, early: 0.014 },
    'trombones.short': {
        from: 'Brass/Tenor Trombone/stac',
        takes: /_v4_/,
        seconds: 0.5,
        cut: 70,
        bells: [[300, -2, 1]],
    },
    'tuba.short': { from: 'Brass/Tuba/stac', takes: /_v2_rr[12]/, seconds: 0.6, cut: 35, early: 0.03 },
    flute: { from: 'Woodwinds/Flute/susvib', takes: /_1$/, seconds: 2.4, held: true, cut: 220 },
    'flute.short': { from: 'Woodwinds/Flute/stac', takes: /_v[23]_rr1/, seconds: 0.45, cut: 250 },
    oboe: { from: 'Woodwinds/Oboe/Vib', takes: /_v3_/, seconds: 2.4, held: true, cut: 200 },
    harp: {
        from: 'Strings/Harp',
        takes: /_(A2|E3|G3|B3|D4|F4|A4|C5|E5|G5|B5)_/,
        seconds: 2,
        cut: 60,
        early: 0.008,
        octave: -1,
    },
    piano: {
        from: 'Keys/Upright Nr1',
        takes: /_(C[2-7]|G[2-6])_f_RR1/,
        seconds: 1.5,
        cut: 55,
        bells: [[2800, 2, 0.8]],
        octave: -1,
    },
    guitar: { patch: 'guitar', notes: [45, 50, 55, 60, 65, 70, 76], seconds: 1.5, stereo: true },
    marimba: { from: 'Percussion/Marimba', takes: /./, seconds: 1, cut: 60 },
    glock: { from: 'Percussion/Glock', takes: /./, seconds: 1.8, cut: 500 },
    timpani: {
        from: 'Percussion/Timpani',
        takes: /[2-5]_Hit_v4/,
        seconds: 1.7,
        cut: 45,
        bells: [[320, -2, 1]],
        tuned: { Timpani2: 46.54, Timpani3: 49.46, Timpani4: 52.28, Timpani5: 54.55 },
    },
    giant: {
        from: `${GIANT}/mallet`,
        takes: /_(f|ff)_/,
        seconds: 1.2,
        drum: true,
        stereo: true,
        cut: 34,
        bells: [
            [65, 4, 0.8],
            [280, -3, 1],
            [3500, 3, 0.7],
        ],
    },
    sticks: {
        from: `${GIANT}/sticks`,
        takes: /_(f|mf|mp)_/,
        seconds: 0.6,
        drum: true,
        cut: 70,
        bells: [[3500, 2, 0.7]],
    },
    'bass-drum': {
        from: `${VSCO1}/drums/bass`,
        takes: /^bdrum_fff_[12]$/,
        seconds: 2,
        drum: true,
        cut: 28,
        bells: [
            [55, 2, 0.8],
            [250, -3, 1],
        ],
    },
    tenor: { from: `${VSCO1}/drums/tenor/tenor_lower`, takes: /_(ff|fff)_[12]$/, seconds: 0.7, drum: true, cut: 80 },
    tumba: { from: 'Percussion', takes: /^Tumba-HitN_v[23]/, seconds: 0.5, drum: true, cut: 60 },
    conga: { from: 'Percussion', takes: /^Conga-HitN_v[23]/, seconds: 0.45, drum: true, cut: 90 },
    quinto: { from: 'Percussion', takes: /^Quinto-HitN_v[23]/, seconds: 0.4, drum: true, cut: 120 },
    snare: { from: `${VSCO1}/drums/snare/drum3_marching`, takes: /_(p|mp)_/, seconds: 0.32, drum: true, cut: 160 },
    tambourine: { from: 'Percussion', takes: /^Tamb1-Hit_v2/, seconds: 0.45, drum: true, cut: 800 },
    shaker: { from: `${VSCO1}/varWood/Camo's Shaker`, takes: /[1-57]$/, seconds: 0.2, drum: true, cut: 1200 },
    triangle: { from: 'Percussion', takes: /^Triangle6-Hit_v2/, seconds: 1.1, drum: true, cut: 900 },
    crash: {
        from: `${VSCO1}/varMetal/Cymbals/clash`,
        takes: /_(fff_loose_2|ff_loose)$/,
        seconds: 3,
        drum: true,
        stereo: true,
        cut: 250,
    },
    /** The only one that is heard at its end: it rises to the beat. */
    swell: { from: 'Percussion', takes: /^susCymb1-cresc-Short/, seconds: 2.2, drum: true, stereo: true, cut: 250 },
    lead: { patch: 'anthem', notes: [58, 63, 68, 73, 78, 83, 88], seconds: 2.2, held: true, stereo: true },
    pluck: { patch: 'pluck', notes: [60, 66, 72, 78, 84, 90], seconds: 0.6, stereo: true },
    sub: { patch: 'roundBass', notes: [28, 33, 38], seconds: 2.4, held: true },
    kick: { hit: 'kick', seconds: 0.4 },
    clap: { hit: 'clap', seconds: 0.4, stereo: true },
    hat: { hit: 'openHat', seconds: 0.3, stereo: true },
};
