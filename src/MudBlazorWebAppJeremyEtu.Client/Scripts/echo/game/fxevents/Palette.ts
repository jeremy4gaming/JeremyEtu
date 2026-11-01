import type { Rgb, ThemeFx } from './Types.ts';

export const GOLD: Rgb = [1, 0.84, 0.45];
export const CREAM: Rgb = [1, 0.95, 0.8];
export const MINT: Rgb = [0.55, 0.92, 0.78];
export const CORAL: Rgb = [1, 0.5, 0.42];
export const SKY: Rgb = [0.78, 0.92, 1];
export const HOT: Rgb = [1, 0.9, 0.62];

// Per world: the ambient kind, the colour of kicked-up dust and the kind of foliage that drifts off the hero.
export const THEME_FX: Readonly<Record<string, Readonly<ThemeFx>>> = Object.freeze({
    jardins: Object.freeze({
        ambient: 'pollen',
        dust: Object.freeze([0.74, 0.82, 0.6]),
        trail: 'leaf',
        ground: Object.freeze([0.62, 0.58, 0.46]),
    }),
    galerie: Object.freeze({
        ambient: 'mote',
        dust: Object.freeze([0.84, 0.72, 0.52]),
        trail: 'petal',
        ground: Object.freeze([0.7, 0.58, 0.42]),
    }),
    marees: Object.freeze({
        ambient: 'bubble',
        dust: Object.freeze([0.88, 0.84, 0.7]),
        trail: 'petal',
        ground: Object.freeze([0.74, 0.64, 0.48]),
    }),
    orage: Object.freeze({
        ambient: 'stardust',
        dust: Object.freeze([0.66, 0.72, 0.88]),
        trail: 'leaf',
        ground: Object.freeze([0.5, 0.56, 0.7]),
    }),
});
