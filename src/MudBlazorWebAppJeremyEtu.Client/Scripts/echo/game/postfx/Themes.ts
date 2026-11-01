// Look de post-traitement propre à chaque thème et couleurs de lumière, plus la vue numérique à plat utilisée pour mélanger deux thèmes.
export type PostFxThemes = typeof POSTFX_THEMES;
export type ThemeName = keyof PostFxThemes;
export type ParamKey =
    | 'bloomStrength'
    | 'bloomThreshold'
    | 'bloomRadius'
    | 'bloomKnee'
    | 'liftR'
    | 'liftG'
    | 'liftB'
    | 'gainR'
    | 'gainG'
    | 'gainB'
    | 'gamma'
    | 'saturation'
    | 'contrast'
    | 'vignette'
    | 'blur'
    | 'band';
export type ThemeParams = Record<ParamKey, number>;

const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object') {
        for (const item of Object.values(value)) freeze(item);
        Object.freeze(value);
    }
    return value;
};
type Triple = [number, number, number];
const triple = (r: number, g: number, b: number): Triple => [r, g, b];

export const DEFAULT_THEME = 'jardins';

// Per-theme look. bloom.threshold is where glow starts (linear, before tone mapping), bloom.knee how softly;
// only the light above the threshold glows, so lit surfaces stay clean and emissives (>~1.5) bloom.
// grade.lift tints the shadows (added), grade.gain tints the highlights (multiplied), contrast is a luminance S-curve.
// blur is the tilt-shift radius at the very top/bottom edge (fraction of the screen height), band the sharp middle zone.
export const POSTFX_THEMES = freeze({
    jardins: {
        bloom: { strength: 0.5, threshold: 0.92, radius: 0.6, knee: 0.35 },
        grade: {
            lift: triple(-0.004, 0.009, 0.006),
            gamma: 1.02,
            gain: triple(1.05, 1.02, 0.94),
            saturation: 1.14,
            contrast: 0.26,
        },
        vignette: 0.28,
        blur: 0.0042,
        band: 0.5,
    },
    marees: {
        bloom: { strength: 0.48, threshold: 0.92, radius: 0.62, knee: 0.35 },
        grade: {
            lift: triple(-0.006, 0.007, 0.011),
            gamma: 1.02,
            gain: triple(1.08, 1.0, 0.88),
            saturation: 1.17,
            contrast: 0.24,
        },
        vignette: 0.28,
        blur: 0.0042,
        band: 0.5,
    },
    orage: {
        bloom: { strength: 0.58, threshold: 0.85, radius: 0.66, knee: 0.35 },
        grade: {
            lift: triple(0.005, 0.004, 0.016),
            gamma: 1.04,
            gain: triple(0.95, 0.98, 1.1),
            saturation: 1.08,
            contrast: 0.26,
        },
        vignette: 0.36,
        blur: 0.0046,
        band: 0.48,
    },
    galerie: {
        bloom: { strength: 0.52, threshold: 0.88, radius: 0.6, knee: 0.35 },
        grade: {
            lift: triple(0.006, 0.003, -0.002),
            gamma: 1.03,
            gain: triple(1.09, 1.0, 0.84),
            saturation: 1.12,
            contrast: 0.26,
        },
        vignette: 0.4,
        blur: 0.0038,
        band: 0.52,
    },
});

// Light colours per theme. Intensities stay close to the shared brief (hemisphere 1.6, key 2.4, rim 1.2).
export const LIGHT_THEMES = freeze({
    jardins: {
        hemi: { sky: '#fbefc5', ground: '#2f6b5c', intensity: 1.6 },
        key: { color: '#ffe2a0', intensity: 2.4 },
        rim: { color: '#9fd8ff', intensity: 1.2 },
    },
    marees: {
        hemi: { sky: '#ffe9d2', ground: '#1f8a98', intensity: 1.6 },
        key: { color: '#ffc58f', intensity: 2.4 },
        rim: { color: '#8ff0ff', intensity: 1.3 },
    },
    orage: {
        hemi: { sky: '#8590dc', ground: '#191748', intensity: 1.3 },
        key: { color: '#a3b6ff', intensity: 2.1 },
        rim: { color: '#c0a6ff', intensity: 1.5 },
    },
    galerie: {
        hemi: { sky: '#e0b985', ground: '#3b2619', intensity: 1.45 },
        key: { color: '#ffcf8c', intensity: 2.4 },
        rim: { color: '#ffd9a8', intensity: 1.0 },
    },
});

export const themeName = (theme: unknown) =>
    typeof theme === 'string' && (POSTFX_THEMES as Record<string, unknown>)[theme]
        ? (theme as ThemeName)
        : DEFAULT_THEME;

// Flat numeric view of a theme so two themes can be blended without allocating.
const PARAM_KEYS: ParamKey[] = [
    'bloomStrength',
    'bloomThreshold',
    'bloomRadius',
    'bloomKnee',
    'liftR',
    'liftG',
    'liftB',
    'gainR',
    'gainG',
    'gainB',
    'gamma',
    'saturation',
    'contrast',
    'vignette',
    'blur',
    'band',
];

export function themeParams(theme: unknown, out: ThemeParams = {} as ThemeParams): ThemeParams {
    const { bloom: bloomLook, grade, vignette, blur, band } = POSTFX_THEMES[themeName(theme)];
    out.bloomStrength = bloomLook.strength;
    out.bloomThreshold = bloomLook.threshold;
    out.bloomRadius = bloomLook.radius;
    out.bloomKnee = bloomLook.knee;
    out.liftR = grade.lift[0];
    out.liftG = grade.lift[1];
    out.liftB = grade.lift[2];
    out.gainR = grade.gain[0];
    out.gainG = grade.gain[1];
    out.gainB = grade.gain[2];
    out.gamma = grade.gamma;
    out.saturation = grade.saturation;
    out.contrast = grade.contrast;
    out.vignette = vignette;
    out.blur = blur;
    out.band = band;
    return out;
}

// Moves `current` toward `target` by fraction k (0..1); snaps when close. Returns true while still moving.
export function mixParams(current: ThemeParams, target: ThemeParams, k: number) {
    let moving = false;
    for (const key of PARAM_KEYS) {
        const delta = target[key] - current[key];
        if (k < 1 && Math.abs(delta) > 1e-5) {
            current[key] += delta * k;
            moving = true;
        } else current[key] = target[key];
    }
    return moving;
}
