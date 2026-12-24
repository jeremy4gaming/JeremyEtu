// The themes of the courses: the colours and the music of each one. Its landscape is in backdrop.ts.
import type { AudioProfile } from './sound.ts';

interface Look {
    accent: string;
    secondary: string;
    sky: string;
    horizon: string;
    /** Colour of the sky at the horizon, when the theme needs one of its own. */
    haze?: string;
    music: AudioProfile;
}

const THEMES = {
    neon: {
        accent: '#22d3ee',
        secondary: '#c084fc',
        sky: '#111827',
        horizon: '#0f766e',
        music: {
            tempo: 126,
            waveform: 'sawtooth',
            bass: 116.54,
            scale: [0, 2, 5, 7, 9, 12],
            melody: [12, 14, 17, 21, 19, 17, 14, 9],
            chord: [0, 5, 9],
            beat: 'neon',
        },
    },
    coast: {
        accent: '#38bdf8',
        secondary: '#fbbf24',
        sky: '#075985',
        horizon: '#0e7490',
        music: {
            tempo: 124,
            waveform: 'triangle',
            bass: 98,
            scale: [0, 3, 5, 7, 10, 12],
            melody: [12, 15, 19, 17, 15, 10, 12, 7],
            chord: [0, 7, 10],
            beat: 'rolling',
        },
    },
    garden: {
        accent: '#84cc16',
        secondary: '#f9a8d4',
        sky: '#14532d',
        horizon: '#166534',
        music: {
            tempo: 112,
            waveform: 'sine',
            bass: 130.81,
            scale: [0, 2, 4, 7, 9, 12],
            melody: [12, 16, 14, 19, 16, 12, 9, 7],
            chord: [0, 4, 7],
            beat: 'soft',
        },
    },
    circuit: {
        accent: '#22d3ee',
        secondary: '#a3e635',
        sky: '#111827',
        horizon: '#334155',
        music: {
            tempo: 132,
            waveform: 'square',
            bass: 110,
            scale: [0, 2, 3, 7, 9, 12],
            melody: [12, 15, 14, 19, 12, 15, 21, 19],
            chord: [0, 3, 7],
            beat: 'drive',
        },
    },
    crystal: {
        accent: '#93c5fd',
        secondary: '#67e8f9',
        sky: '#1e3a8a',
        horizon: '#312e81',
        music: {
            tempo: 118,
            waveform: 'sine',
            bass: 146.83,
            scale: [0, 2, 5, 7, 11, 12],
            melody: [12, 19, 17, 23, 19, 14, 16, 12],
            chord: [0, 7, 11],
            beat: 'sparkle',
        },
    },
    sunrise: {
        accent: '#fbbf24',
        secondary: '#fb7185',
        sky: '#5a3d8a',
        horizon: '#0f766e',
        haze: '#e8875a',
        music: {
            tempo: 108,
            waveform: 'triangle',
            bass: 123.47,
            scale: [0, 4, 5, 7, 11, 12],
            melody: [12, 16, 19, 23, 19, 16, 12, 7],
            chord: [0, 4, 7],
            beat: 'warm',
        },
    },
    forest: {
        accent: '#22c55e',
        secondary: '#facc15',
        sky: '#064e3b',
        horizon: '#14532d',
        music: {
            tempo: 116,
            waveform: 'sine',
            bass: 103.83,
            scale: [0, 2, 4, 7, 9, 12],
            melody: [12, 14, 16, 19, 16, 14, 9, 7],
            chord: [0, 4, 9],
            beat: 'soft',
        },
    },
    frost: {
        accent: '#7dd3fc',
        secondary: '#c4b5fd',
        sky: '#0c4a6e',
        horizon: '#1e3a8a',
        music: {
            tempo: 122,
            waveform: 'triangle',
            bass: 138.59,
            scale: [0, 2, 5, 7, 10, 12],
            melody: [12, 17, 19, 22, 17, 14, 12, 10],
            chord: [0, 5, 10],
            beat: 'sparkle',
        },
    },
    metro: {
        accent: '#f97316',
        secondary: '#22d3ee',
        sky: '#18181b',
        horizon: '#312e81',
        music: {
            tempo: 136,
            waveform: 'square',
            bass: 92.5,
            scale: [0, 3, 5, 7, 10, 12],
            melody: [12, 15, 17, 19, 22, 19, 15, 10],
            chord: [0, 3, 10],
            beat: 'drive',
        },
    },
    orbit: {
        accent: '#a78bfa',
        secondary: '#38bdf8',
        sky: '#1e1b4b',
        horizon: '#0f172a',
        music: {
            tempo: 128,
            waveform: 'sawtooth',
            bass: 110,
            scale: [0, 2, 5, 7, 11, 12],
            melody: [12, 19, 23, 19, 17, 14, 11, 7],
            chord: [0, 7, 11],
            beat: 'neon',
        },
    },
    storm: {
        accent: '#60a5fa',
        secondary: '#f43f5e',
        sky: '#0f172a',
        horizon: '#1e293b',
        music: {
            tempo: 142,
            waveform: 'square',
            bass: 87.31,
            scale: [0, 2, 3, 7, 8, 12],
            melody: [12, 15, 20, 19, 15, 12, 8, 7],
            chord: [0, 3, 8],
            beat: 'drive',
        },
    },
    volcanic: {
        accent: '#f97316',
        secondary: '#ef4444',
        sky: '#3b0a0a',
        horizon: '#7f1d1d',
        music: {
            tempo: 148,
            waveform: 'sawtooth',
            bass: 82.41,
            scale: [0, 1, 5, 7, 8, 12],
            melody: [12, 13, 17, 20, 19, 17, 13, 8],
            chord: [0, 5, 8],
            beat: 'drive',
        },
    },
} as const satisfies Record<string, Look>;

export type ThemeKind = keyof typeof THEMES;

export interface Theme extends Look {
    kind: ThemeKind;
}

const isTheme = (name: string): name is ThemeKind => Object.hasOwn(THEMES, name);

/** The theme that a course names; neon until there is one. */
export function themeOf(name = 'neon'): Theme {
    const kind = name.toLowerCase();
    return isTheme(kind) ? { kind, ...THEMES[kind] } : { kind: 'neon', ...THEMES.neon };
}
