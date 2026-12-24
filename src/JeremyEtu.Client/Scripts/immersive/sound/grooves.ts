import type { Groove } from './types.ts';

const GROOVES = new Map<string, Groove>([
    [
        'soft',
        {
            kick: 'kick',
            snare: 'clap',
            density: 0.62,
            bassGain: 0.036,
            leadGain: 0.034,
            chordGain: 0.017,
            arpGain: 0.025,
            swing: 0.018,
            filter: 2100,
            spread: 5,
            dropLift: 1.04,
        },
    ],
    [
        'sparkle',
        {
            kick: 'kick',
            snare: 'snare',
            density: 0.84,
            bassGain: 0.042,
            leadGain: 0.041,
            chordGain: 0.019,
            arpGain: 0.032,
            swing: 0.012,
            filter: 3000,
            spread: 9,
            dropLift: 1.08,
        },
    ],
    [
        'warm',
        {
            kick: 'kick',
            snare: 'clap',
            density: 0.72,
            bassGain: 0.04,
            leadGain: 0.037,
            chordGain: 0.021,
            arpGain: 0.028,
            swing: 0.018,
            filter: 2500,
            spread: 7,
            dropLift: 1.06,
        },
    ],
    [
        'rolling',
        {
            kick: 'kick',
            snare: 'snare',
            density: 0.9,
            bassGain: 0.047,
            leadGain: 0.041,
            chordGain: 0.019,
            arpGain: 0.032,
            swing: 0.01,
            filter: 2850,
            spread: 10,
            dropLift: 1.1,
        },
    ],
    [
        'drive',
        {
            kick: 'deepKick',
            snare: 'snare',
            density: 1,
            bassGain: 0.058,
            leadGain: 0.048,
            chordGain: 0.019,
            arpGain: 0.037,
            swing: 0.006,
            filter: 3800,
            spread: 12,
            dropLift: 1.18,
        },
    ],
]);

const DEFAULT_GROOVE: Groove = {
    kick: 'kick',
    snare: 'snare',
    density: 0.94,
    bassGain: 0.05,
    leadGain: 0.045,
    chordGain: 0.019,
    arpGain: 0.035,
    swing: 0.012,
    filter: 3400,
    spread: 11,
    dropLift: 1.14,
};

export function getGrooveSettings(beat: string): Groove {
    return GROOVES.get(beat) ?? DEFAULT_GROOVE;
}
