export function themeKeyFor(theme: string | null | undefined) {
    const value = `${theme || ''}`.toLowerCase();
    const keys: [fragment: string, key: string][] = [
        ['volcan', 'volcanic'],
        ['forest', 'forest'],
        ['orbit', 'orbit'],
        ['storm', 'storm'],
        ['metro', 'metro'],
        ['frost', 'frost'],
        ['coast', 'coast'],
        ['garden', 'garden'],
        ['circuit', 'circuit'],
        ['crystal', 'crystal'],
        ['sunrise', 'sunrise'],
    ];
    return keys.find(([fragment]) => value.includes(fragment))?.[1] ?? 'neon';
}

export function audioProfileFor(themeKey: string) {
    switch (themeKey) {
        case 'coast':
            return {
                tempo: 124,
                waveform: 'triangle',
                bass: 98,
                scale: [0, 3, 5, 7, 10, 12],
                melody: [12, 15, 19, 17, 15, 10, 12, 7],
                chord: [0, 7, 10],
                accent: '#38bdf8',
                secondary: '#fbbf24',
                beat: 'rolling',
            };
        case 'garden':
            return {
                tempo: 112,
                waveform: 'sine',
                bass: 130.81,
                scale: [0, 2, 4, 7, 9, 12],
                melody: [12, 16, 14, 19, 16, 12, 9, 7],
                chord: [0, 4, 7],
                accent: '#84cc16',
                secondary: '#f9a8d4',
                beat: 'soft',
            };
        case 'circuit':
            return {
                tempo: 132,
                waveform: 'square',
                bass: 110,
                scale: [0, 2, 3, 7, 9, 12],
                melody: [12, 15, 14, 19, 12, 15, 21, 19],
                chord: [0, 3, 7],
                accent: '#22d3ee',
                secondary: '#a3e635',
                beat: 'drive',
            };
        case 'crystal':
            return {
                tempo: 118,
                waveform: 'sine',
                bass: 146.83,
                scale: [0, 2, 5, 7, 11, 12],
                melody: [12, 19, 17, 23, 19, 14, 16, 12],
                chord: [0, 7, 11],
                accent: '#93c5fd',
                secondary: '#67e8f9',
                beat: 'sparkle',
            };
        case 'sunrise':
            return {
                tempo: 108,
                waveform: 'triangle',
                bass: 123.47,
                scale: [0, 4, 5, 7, 11, 12],
                melody: [12, 16, 19, 23, 19, 16, 12, 7],
                chord: [0, 4, 7],
                accent: '#fbbf24',
                secondary: '#fb7185',
                beat: 'warm',
            };
        case 'forest':
            return {
                tempo: 116,
                waveform: 'sine',
                bass: 103.83,
                scale: [0, 2, 4, 7, 9, 12],
                melody: [12, 14, 16, 19, 16, 14, 9, 7],
                chord: [0, 4, 9],
                accent: '#22c55e',
                secondary: '#facc15',
                beat: 'soft',
            };
        case 'frost':
            return {
                tempo: 122,
                waveform: 'triangle',
                bass: 138.59,
                scale: [0, 2, 5, 7, 10, 12],
                melody: [12, 17, 19, 22, 17, 14, 12, 10],
                chord: [0, 5, 10],
                accent: '#7dd3fc',
                secondary: '#c4b5fd',
                beat: 'sparkle',
            };
        case 'metro':
            return {
                tempo: 136,
                waveform: 'square',
                bass: 92.5,
                scale: [0, 3, 5, 7, 10, 12],
                melody: [12, 15, 17, 19, 22, 19, 15, 10],
                chord: [0, 3, 10],
                accent: '#f97316',
                secondary: '#22d3ee',
                beat: 'drive',
            };
        case 'orbit':
            return {
                tempo: 128,
                waveform: 'sawtooth',
                bass: 110,
                scale: [0, 2, 5, 7, 11, 12],
                melody: [12, 19, 23, 19, 17, 14, 11, 7],
                chord: [0, 7, 11],
                accent: '#a78bfa',
                secondary: '#38bdf8',
                beat: 'neon',
            };
        case 'storm':
            return {
                tempo: 142,
                waveform: 'square',
                bass: 87.31,
                scale: [0, 2, 3, 7, 8, 12],
                melody: [12, 15, 20, 19, 15, 12, 8, 7],
                chord: [0, 3, 8],
                accent: '#60a5fa',
                secondary: '#f43f5e',
                beat: 'drive',
            };
        case 'volcanic':
            return {
                tempo: 148,
                waveform: 'sawtooth',
                bass: 82.41,
                scale: [0, 1, 5, 7, 8, 12],
                melody: [12, 13, 17, 20, 19, 17, 13, 8],
                chord: [0, 5, 8],
                accent: '#f97316',
                secondary: '#ef4444',
                beat: 'drive',
            };
        default:
            return {
                tempo: 126,
                waveform: 'sawtooth',
                bass: 116.54,
                scale: [0, 2, 5, 7, 9, 12],
                melody: [12, 14, 17, 21, 19, 17, 14, 9],
                chord: [0, 5, 9],
                accent: '#22d3ee',
                secondary: '#c084fc',
                beat: 'neon',
            };
    }
}

export function visualProfileFor(themeKey: string) {
    const audio = audioProfileFor(themeKey);
    switch (themeKey) {
        case 'coast':
            return {
                kind: 'coast',
                sky: '#075985',
                horizon: '#0e7490',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x082f49,
            };
        case 'garden':
            return {
                kind: 'garden',
                sky: '#14532d',
                horizon: '#166534',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x052e16,
            };
        case 'circuit':
            return {
                kind: 'circuit',
                sky: '#111827',
                horizon: '#334155',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x020617,
            };
        case 'crystal':
            return {
                kind: 'crystal',
                sky: '#1e3a8a',
                horizon: '#312e81',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x172554,
            };
        case 'sunrise':
            return {
                kind: 'sunrise',
                sky: '#5a3d8a',
                haze: '#e8875a',
                horizon: '#0f766e',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x431407,
            };
        case 'forest':
            return {
                kind: 'forest',
                sky: '#064e3b',
                horizon: '#14532d',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x022c22,
            };
        case 'frost':
            return {
                kind: 'frost',
                sky: '#0c4a6e',
                horizon: '#1e3a8a',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x082f49,
            };
        case 'metro':
            return {
                kind: 'metro',
                sky: '#18181b',
                horizon: '#312e81',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x09090b,
            };
        case 'orbit':
            return {
                kind: 'orbit',
                sky: '#1e1b4b',
                horizon: '#0f172a',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x0f172a,
            };
        case 'storm':
            return {
                kind: 'storm',
                sky: '#0f172a',
                horizon: '#1e293b',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x020617,
            };
        case 'volcanic':
            return {
                kind: 'volcanic',
                sky: '#3b0a0a',
                horizon: '#7f1d1d',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x1c0707,
            };
        default:
            return {
                kind: 'neon',
                sky: '#111827',
                horizon: '#0f766e',
                accent: audio.accent,
                secondary: audio.secondary,
                fog: 0x030712,
            };
    }
}
