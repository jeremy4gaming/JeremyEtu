import type * as THREE from 'three';
import type { FaceInfo, Style, StyleDef } from './Types.ts';
import { clamp, mod, smooth } from './MathUtil.ts';
import { _c, col, lerpC, ramp, scaleC } from './Color.ts';
import { required } from '../../../shared/required.ts';

export const STYLE_DEFS: Record<string, StyleDef> = {
    jardins: {
        lip: ['#e6f7a0', '#a9d85f', '#58a64e'],
        strata: ['#84553a', '#b07a45', '#5d4a44', '#8c8068'],
        deep: '#16424a',
        stone: ['#a2a98f', '#7d8873', '#b0a27f', '#8a8c7a'],
        moss: '#7fbc58',
        root: '#5a3b26',
        rootTip: '#243a2f',
        grass: ['#5f9d48', '#a4d65f', '#d7f08a'],
        wood: ['#aa7440', '#7c522d'],
        drip: 0.85,
        tile: 6,
    },
    marees: {
        lip: ['#f9ebbd', '#e2c98e', '#6fb79b'],
        strata: ['#c97e4f', '#b3623e', '#dc9d68', '#8d4d38'],
        deep: '#16393f',
        stone: ['#d9bd8c', '#b88c62', '#cdd0b4', '#8fa89a'],
        moss: '#6fb59a',
        root: '#2f7f74',
        rootTip: '#173a40',
        grass: ['#6fb08f', '#b8d8a4', '#eaf3c6'],
        wood: ['#b88b57', '#8a6238'],
        drip: 0.55,
        tile: 6,
        trim: { y: 0.46, h: 0.11, color: '#d98652', glow: 0.12 },
    },
    orage: {
        lip: ['#eaf8f4', '#b9dadf', '#6f90c6'],
        strata: ['#475a90', '#5b70a8', '#38427a', '#4d5d97'],
        deep: '#0f132c',
        stone: ['#6b7bab', '#505f90', '#8da1ca', '#3f4a7c'],
        moss: '#8fc9c6',
        root: '#4d5d97',
        rootTip: '#1a2146',
        grass: ['#79b0bf', '#bde4de', '#f0fbf7'],
        wood: ['#5f719c', '#3d4a70'],
        drip: 0.7,
        tile: 6,
        trim: { y: 0.4, h: 0.11, color: '#79e8ff', glow: 1.05 },
    },
    galerie: {
        lip: ['#f6dc9e', '#cf9f5c', '#8e6438'],
        strata: ['#7e5f3f', '#917049', '#6c4f36', '#86684a'],
        deep: '#141e1c',
        stone: ['#9c8c6e', '#80715a', '#b29e7a', '#6f6350'],
        moss: '#8aa856',
        root: '#3f6c3b',
        rootTip: '#1e3a28',
        grass: ['#6f9a48', '#a2c768', '#d8e9a0'],
        wood: ['#7c4c2e', '#4f2e1c'],
        drip: 0.5,
        tile: 7.2,
        trim: { y: 0.64, h: 0.14, color: '#f8d06c', glow: 0.4 },
    },
};
export const hydrate = (value: unknown): unknown =>
    Array.isArray(value)
        ? value.map(hydrate)
        : typeof value === 'string'
          ? col(value)
          : value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hydrate(item)]))
            : value;
export const STYLE_CACHE = new Map<string, Style>();
export function styleFor(theme: string): Style {
    let style = STYLE_CACHE.get(theme);
    if (!style) {
        const def = STYLE_DEFS[theme] ?? required(STYLE_DEFS['jardins'], 'STYLE_DEFS.jardins');
        style = hydrate(def) as Style;
        style.drip = def.drip;
        style.tile = def.tile;
        style.theme = STYLE_DEFS[theme] ? theme : 'jardins';
        if (def.trim && style.trim) style.trim.glow = def.trim.glow;
        STYLE_CACHE.set(theme, style);
    }
    return style;
}
// Colour of one face vertex: grass/frost/sand lip with a ragged drip line, strata, depth fade towards the dark base, ambient occlusion.
export function paintFace(st: Style, out: THREE.Color, o: FaceInfo): number {
    const strata = o.thin ? st.wood : st.strata;
    const idx = Math.floor(o.band);
    lerpC(
        out,
        required(strata[mod(idx, strata.length)], 'strata[index]'),
        required(strata[mod(idx + 1, strata.length)], 'strata[index + 1]'),
        clamp(smooth(0.55, 1, o.fr) * 0.55 + (o.n - 0.5) * 0.6)
    );
    scaleC(out, 0.84 + 0.26 * smooth(1, 0.35, o.fr));
    let glow = 0;
    if (!o.plank) {
        const g = 1 - smooth(o.d * 0.5, o.d, -o.y);
        if (g > 0) {
            ramp(
                _c,
                [
                    [0, required(st.lip[0], 'st.lip[0]')],
                    [0.35, required(st.lip[1], 'st.lip[1]')],
                    [1, required(st.lip[2], 'st.lip[2]')],
                ],
                clamp(-o.y / o.d + (o.n - 0.5) * 0.35)
            );
            lerpC(out, out, _c, g);
            if (st.theme === 'galerie') scaleC(out, 0.9 + 0.1 * (Math.floor((o.x + 400) / 1.5) % 2));
        }
        scaleC(out, 0.58 + 0.42 * smooth(o.d, o.d + 0.9, -o.y) + g * 0.4);
    } else scaleC(out, 0.9 + 0.2 * smooth(0.6, 0, -o.y));
    if (st.trim && !o.thin) {
        const t = 1 - smooth(0, st.trim.h, Math.abs(-o.y - st.trim.y));
        if (t > 0) {
            lerpC(out, out, st.trim.color, t);
            glow = t * st.trim.glow;
        }
    }
    if (o.s > 0.3) lerpC(out, out, st.deep, Math.pow(smooth(0.3, 1, o.s), 1.15) * 0.93);
    scaleC(out, clamp(0.62 + 2.1 * o.rel, 0.55, 1.1));
    return glow;
}
