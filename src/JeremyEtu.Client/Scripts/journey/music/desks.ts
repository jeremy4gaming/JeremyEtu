// The desks of the orchestra, those of the dance floor among them: where each one sits, how much of the hall is heard with
// it, and how its notes end.

/**
 * Held for as long as the note is written; short, and never longer than its place in the rhythm; damped by the hand of the
 * player, when the harmony changes; or struck, and left to ring.
 */
export type Manner = 'held' | 'short' | 'damped' | 'struck';
interface Seat {
    /** From -1, on the left, to 1. */
    readonly pan: number;
    /** From 0, close to the ear, to 1. */
    readonly hall: number;
    readonly manner: Manner;
}
const seat = (pan: number, hall: number, manner: Manner): Seat => ({ pan, hall, manner });

export const DESKS = {
    violins: seat(-0.57, 0.42, 'held'),
    violas: seat(0.16, 0.42, 'held'),
    cellos: seat(0.46, 0.36, 'held'),
    'violins.trem': seat(-0.41, 0.5, 'held'),
    'violins.short': seat(-0.61, 0.3, 'short'),
    'violas.short': seat(0.16, 0.26, 'short'),
    'cellos.short': seat(0.49, 0.22, 'short'),
    'basses.short': seat(0.3, 0.14, 'short'),
    'violins.pizz': seat(-0.61, 0.34, 'struck'),
    'violas.pizz': seat(0.16, 0.34, 'struck'),
    'cellos.pizz': seat(0.46, 0.3, 'damped'),
    'basses.pizz': seat(0.3, 0.22, 'damped'),
    horns: seat(-0.41, 0.46, 'held'),
    trumpets: seat(0.32, 0.36, 'held'),
    trombones: seat(0.54, 0.38, 'held'),
    'horns.short': seat(-0.43, 0.46, 'short'),
    'trumpets.short': seat(0.38, 0.36, 'short'),
    'trombones.short': seat(0.57, 0.36, 'short'),
    'tuba.short': seat(0.27, 0.28, 'short'),
    flute: seat(-0.11, 0.42, 'held'),
    'flute.short': seat(-0.07, 0.36, 'short'),
    oboe: seat(0.14, 0.4, 'held'),
    harp: seat(-0.74, 0.36, 'damped'),
    piano: seat(-0.22, 0.24, 'short'),
    guitar: seat(0.3, 0.2, 'short'),
    marimba: seat(0.68, 0.3, 'struck'),
    glock: seat(-0.78, 0.4, 'struck'),
    timpani: seat(0, 0.34, 'damped'),
    giant: seat(-0.11, 0.28, 'struck'),
    sticks: seat(0.41, 0.26, 'struck'),
    'bass-drum': seat(0, 0.28, 'struck'),
    tenor: seat(-0.41, 0.3, 'struck'),
    tumba: seat(0.51, 0.2, 'struck'),
    conga: seat(0.41, 0.2, 'struck'),
    quinto: seat(0.27, 0.2, 'struck'),
    snare: seat(0.16, 0.24, 'struck'),
    tambourine: seat(-0.47, 0.24, 'struck'),
    shaker: seat(0.57, 0.16, 'struck'),
    triangle: seat(0.57, 0.3, 'struck'),
    crash: seat(0, 0.3, 'struck'),
    swell: seat(0, 0.3, 'struck'),
    lead: seat(0, 0.34, 'held'),
    pluck: seat(0, 0.3, 'struck'),
    sub: seat(0, 0, 'held'),
    kick: seat(0, 0.04, 'struck'),
    clap: seat(0, 0.24, 'struck'),
    hat: seat(0.22, 0.1, 'struck'),
} as const satisfies Readonly<Record<string, Seat>>;

export type Desk = keyof typeof DESKS;
