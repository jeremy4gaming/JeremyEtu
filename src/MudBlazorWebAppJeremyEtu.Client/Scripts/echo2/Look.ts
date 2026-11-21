// Étalonnage de l'image (« look ») par ambiance, en TSL, appliqué par la chaîne de Post.ts. Tout passe par des
// uniformes : changer de préréglage ne recompile rien.
//   - en lumière linéaire (avant le rendu des tons) : exposition et balance des blancs ;
//   - en couleurs d'écran (après) : noirs relevés, virage partiel (ombres teintées, hautes lumières teintées),
//     saturation, contraste, vignettage ;
//   - tout à la fin (après l'anticrénelage) : un grain très léger, surtout dans les tons moyens ;
//   - sur l'image de la scène : une aberration chromatique quasi invisible, seulement vers les bords.
// Organisation (préréglages nommés, étalonnage puis vignettage puis grain, aberration sur les bords seulement) reprise
// du « cyberpunkLook » et de « edgeChromaticAberration » d'Anderson Mancini (MIT, voir docs/echo/credits.md) ; les
// réglages, le virage partiel et le grain sont propres à Echo.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    dot,
    float,
    fract,
    length,
    luminance,
    mix,
    screenCoordinate,
    screenUV,
    smoothstep,
    time,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';

export type LookId = 'matin' | 'neutre' | 'sousbois' | 'soir';

export interface LookPreset {
    label: string;
    /** Exposition (multiplie la lumière). */
    exposure: number;
    /** Balance des blancs (multiplie la lumière, rouge-vert-bleu). */
    balance: [number, number, number];
    /** Noirs relevés (0 : noirs francs). */
    lift: number;
    /** Teinte ajoutée aux ombres et aux hautes lumières (couleurs d'écran). */
    shadows: [number, number, number];
    highlights: [number, number, number];
    saturation: number;
    contrast: number;
    vignette: number;
    grain: number;
    /** Aberration chromatique des bords (0 : aucune ; 1 : nette). */
    chroma: number;
    /** Force du halo et du reflet d'objectif. */
    bloom: number;
    flare: number;
}

/** Préréglages ; « Matin doré » est celui de la forêt. */
export const LOOKS: Record<LookId, LookPreset> = {
    matin: {
        label: 'Matin doré',
        exposure: 1.02,
        balance: [1.035, 1.0, 0.95],
        lift: 0.012,
        shadows: [-0.012, 0.0, 0.024],
        highlights: [0.026, 0.012, -0.022],
        saturation: 1.07,
        contrast: 1.07,
        vignette: 0.3,
        grain: 0.022,
        chroma: 0.35,
        bloom: 0.55,
        flare: 0.45,
    },
    neutre: {
        label: 'Neutre',
        exposure: 1,
        balance: [1, 1, 1],
        lift: 0,
        shadows: [0, 0, 0],
        highlights: [0, 0, 0],
        saturation: 1,
        contrast: 1,
        vignette: 0.2,
        grain: 0,
        chroma: 0,
        bloom: 0.45,
        flare: 0.2,
    },
    sousbois: {
        label: 'Sous-bois frais',
        exposure: 0.98,
        balance: [0.965, 1.0, 1.045],
        lift: 0.02,
        shadows: [-0.01, 0.008, 0.02],
        highlights: [0.004, 0.012, 0.006],
        saturation: 0.95,
        contrast: 1.03,
        vignette: 0.32,
        grain: 0.026,
        chroma: 0.3,
        bloom: 0.5,
        flare: 0.22,
    },
    soir: {
        label: 'Fin du jour',
        exposure: 1.0,
        balance: [1.08, 0.98, 0.86],
        lift: 0.016,
        shadows: [-0.006, -0.004, 0.03],
        highlights: [0.04, 0.012, -0.03],
        saturation: 1.1,
        contrast: 1.09,
        vignette: 0.38,
        grain: 0.03,
        chroma: 0.4,
        bloom: 0.65,
        flare: 0.38,
    },
};

/** L'ambiance d'un niveau (« auto ») : la forêt est au matin doré. */
export function lookFor(choice: LookId | 'auto', theme: string | undefined): LookId {
    if (choice !== 'auto') return choice;
    return theme ? 'matin' : 'neutre';
}

const v3 = (c: [number, number, number]) => new THREE.Vector3(c[0], c[1], c[2]);

export interface Look {
    readonly id: LookId;
    readonly preset: LookPreset;
    apply(id: LookId): void;
    /** Exposition et balance (lumière linéaire, avant le rendu des tons). */
    linear(color: Node<'vec4'>): Node<'vec4'>;
    /** Étalonnage et vignettage (couleurs d'écran, après le rendu des tons). */
    display(color: Node<'vec4'>): Node<'vec4'>;
    /** Grain (tout à la fin). */
    grain(color: Node<'vec4'>): Node<'vec4'>;
    /** Image de la scène lue avec une aberration chromatique sur les bords. */
    fringe(scene: THREE.TextureNode): Node<'vec4'>;
    /** Force du reflet d'objectif du préréglage (lue par LensFlare.ts). */
    readonly flare: THREE.UniformNode<'float', number>;
}

export function createLook(): Look {
    const u = {
        exposure: uniform(1),
        balance: uniform(new THREE.Vector3(1, 1, 1)),
        lift: uniform(0),
        shadows: uniform(new THREE.Vector3()),
        highlights: uniform(new THREE.Vector3()),
        saturation: uniform(1),
        contrast: uniform(1),
        vignette: uniform(0.25),
        grain: uniform(0),
        chroma: uniform(0),
        flare: uniform(0.25),
    };
    let id: LookId = 'neutre';
    const look: Look = {
        get id() {
            return id;
        },
        get preset() {
            return LOOKS[id];
        },
        flare: u.flare,
        apply(next) {
            id = next;
            const p = LOOKS[next];
            u.exposure.value = p.exposure;
            u.balance.value.copy(v3(p.balance));
            u.lift.value = p.lift;
            u.shadows.value.copy(v3(p.shadows));
            u.highlights.value.copy(v3(p.highlights));
            u.saturation.value = p.saturation;
            u.contrast.value = p.contrast;
            u.vignette.value = p.vignette;
            u.grain.value = p.grain;
            u.chroma.value = p.chroma;
            u.flare.value = p.flare;
        },
        linear(color) {
            return vec4(color.rgb.mul(u.balance).mul(u.exposure), color.a);
        },
        display(color) {
            let c: Node<'vec3'> = color.rgb.max(0).min(1);
            c = c.mul(float(1).sub(u.lift)).add(u.lift);
            const y = luminance(c);
            // Virage partiel : les ombres prennent la teinte des ombres, les hautes lumières celle du soleil.
            const dark = float(1).sub(y).pow(2);
            c = c.add(u.shadows.mul(dark)).add(u.highlights.mul(y.mul(y)));
            c = mix(vec3(luminance(c)), c, u.saturation);
            c = c.sub(0.45).mul(u.contrast).add(0.45);
            // Vignettage : ellipse un peu plus large que haute, fondu très doux.
            const d = length(screenUV.sub(0.5).mul(vec2(1.15, 1)));
            const keep = smoothstep(float(0.9), float(0.22), d);
            c = c.mul(mix(float(1).sub(u.vignette), float(1), keep));
            return vec4(c.max(0).min(1), color.a);
        },
        grain(color) {
            // Bruit sans sinus (pas de motif sur les grands écrans), renouvelé à chaque image ; plus fort dans les tons
            // moyens, nul dans les noirs et les blancs.
            const p = screenCoordinate.xy.add(fract(time.mul(7.31)).mul(vec2(419, 173)));
            const q0 = fract(vec3(p.x, p.y, p.x).mul(0.1031));
            const q = q0.add(dot(q0, q0.yzx.add(33.33)));
            const n = fract(q.x.add(q.y).mul(q.z)).sub(0.5);
            const y = luminance(color.rgb);
            const mid = float(1).sub(y.sub(0.5).abs().mul(2)).max(0.25);
            return vec4(color.rgb.add(n.mul(u.grain).mul(mid)), color.a);
        },
        fringe(scene) {
            const at = uv();
            const off = at.sub(0.5);
            // Rien au centre, à peine sur les bords (≈ 1,5 pixel dans les coins à pleine force).
            const edge = dot(off, off).mul(2);
            const k = u.chroma.mul(edge).mul(0.0035);
            const r = scene.sample(at.add(off.mul(k))).r;
            const center = scene.sample(at);
            const b = scene.sample(at.sub(off.mul(k))).b;
            return vec4(r, center.g, b, center.a);
        },
    };
    look.apply('matin');
    return look;
}
