// The themes of the courses: the colours of each one. Its landscape is in backdrop.ts.

interface Look {
    accent: string;
    secondary: string;
    sky: string;
    horizon: string;
    /** Colour of the sky at the horizon, when the theme needs one of its own. */
    haze?: string;
    /** Degrees by which all these colours turn in each part of the song: its drops take them one after the other. */
    turns: { verse: number; build: number; drops: readonly number[] };
}

const THEMES = {
    neon: {
        accent: '#22d3ee',
        secondary: '#c084fc',
        sky: '#111827',
        horizon: '#0f766e',
        turns: { verse: 25, build: 50, drops: [90, -55] },
    },
    coast: {
        accent: '#38bdf8',
        secondary: '#fbbf24',
        sky: '#075985',
        horizon: '#0e7490',
        turns: { verse: 20, build: 45, drops: [75, -40] },
    },
    garden: {
        accent: '#84cc16',
        secondary: '#f9a8d4',
        sky: '#14532d',
        horizon: '#166534',
        turns: { verse: 25, build: 60, drops: [100, 185] },
    },
    circuit: {
        accent: '#22d3ee',
        secondary: '#a3e635',
        sky: '#111827',
        horizon: '#334155',
        turns: { verse: -25, build: -50, drops: [60, 110] },
    },
    crystal: {
        accent: '#93c5fd',
        secondary: '#67e8f9',
        sky: '#1e3a8a',
        horizon: '#312e81',
        turns: { verse: 20, build: 40, drops: [-45, 70] },
    },
    sunrise: {
        accent: '#fbbf24',
        secondary: '#fb7185',
        sky: '#5a3d8a',
        horizon: '#0f766e',
        haze: '#e8875a',
        turns: { verse: 6, build: 14, drops: [-24, 24] },
    },
    forest: {
        accent: '#22c55e',
        secondary: '#facc15',
        sky: '#064e3b',
        horizon: '#14532d',
        turns: { verse: 20, build: 45, drops: [80, -50] },
    },
    frost: {
        accent: '#7dd3fc',
        secondary: '#c4b5fd',
        sky: '#0c4a6e',
        horizon: '#1e3a8a',
        turns: { verse: 20, build: 40, drops: [65, -60] },
    },
    metro: {
        accent: '#f97316',
        secondary: '#22d3ee',
        sky: '#18181b',
        horizon: '#312e81',
        turns: { verse: 15, build: 30, drops: [165, 60] },
    },
    orbit: {
        accent: '#a78bfa',
        secondary: '#38bdf8',
        sky: '#1e1b4b',
        horizon: '#0f172a',
        turns: { verse: -20, build: -45, drops: [-85, 50] },
    },
    storm: {
        accent: '#60a5fa',
        secondary: '#f43f5e',
        sky: '#0f172a',
        horizon: '#1e293b',
        turns: { verse: 20, build: 40, drops: [65, -65] },
    },
    volcanic: {
        accent: '#f97316',
        secondary: '#ef4444',
        sky: '#3b0a0a',
        horizon: '#7f1d1d',
        turns: { verse: 12, build: 25, drops: [200, 250] },
    },
} as const satisfies Record<string, Look>;

export type ThemeKind = keyof typeof THEMES;

export interface Theme extends Look {
    kind: ThemeKind;
}

const isTheme = (name: string): name is ThemeKind => Object.hasOwn(THEMES, name);

/** The theme that a course names; neon when there is no such theme. */
export function themeOf(name: string): Theme {
    const kind = isTheme(name) ? name : 'neon';
    return { kind, ...THEMES[kind] };
}
