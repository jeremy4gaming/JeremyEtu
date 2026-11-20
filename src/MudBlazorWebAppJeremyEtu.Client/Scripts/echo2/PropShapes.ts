// Placement des objets numérisés (Poly Haven, CC0), sans Three.js : pour chaque décoration, le modèle et la pièce
// choisis, l'échelle, la rotation, la hauteur, et la boîte (alignée sur les axes) de ce qui est réellement affiché.
// Props.ts dessine ces pièces ; Woodland.ts en tire les boîtes de collision des objets solides (rochers, blocs,
// pans de roche). Les modèles trop lourds pour être semés (souche de 41 000 triangles, arbuste de 27 000) sont
// remplacés par des formes modelées (Crafted.ts). Le choix est déterministe (fonction de la position) : le rendu et la collision s'accordent.

import type { Decor, Solid } from './Room.ts';
import { PROP_SHAPES } from './PropShapeTable.ts';

/** Un type de décor pris en charge, et comment y poser un modèle. */
export interface PropKind {
    /** Modèles possibles, et leur échelle pour une décoration d'échelle 1. */
    models: Record<string, number>;
    /** Enfoncement dans le sol (en proportion de la hauteur de la pièce). */
    sink: number;
    shadows: boolean;
    /** Solide : la collision suit sa boîte (rochers, souches). */
    solid?: boolean;
    /** Plante souple : le vent la balance (amplitude en cases au sommet). */
    wind?: number;
    /** Petit couvre-sol : sa densité suit le préréglage de qualité. */
    small?: boolean;
}

export const PROP_KINDS: Record<string, PropKind> = {
    rock: { models: { rock_moss_set_01: 0.55, rock_moss_set_02: 0.55 }, sink: 0.3, shadows: true, solid: true },
    boulder: { models: { rock_07: 7 }, sink: 0.25, shadows: false, solid: true },
    outcrop: { models: { rock_face_01: 0.55 }, sink: 0, shadows: false, solid: true },
    fern: { models: { fern_02: 1.5 }, sink: 0.05, shadows: false, wind: 0.06 },
    shrub: { models: { shrub_03: 3.4 }, sink: 0.02, shadows: false, wind: 0.08 },
    nettle: { models: { nettle_plant: 5 }, sink: 0.02, shadows: false, wind: 0.08 },
    weeds: { models: { weed_plant_02: 6, shrub_sorrel_01: 7 }, sink: 0.05, shadows: false, wind: 0.03, small: true },
    branches: { models: { dry_branches_medium_01: 1.5 }, sink: 0.3, shadows: false, small: true },
};

/** Les types de décor que les objets numérisés remplacent (Nature ne les génère pas). */
export const PROP_TYPES = new Set(Object.keys(PROP_KINDS));

/** Hachage déterministe d'une position (0 → 1). */
export function hash2(x: number, z: number): number {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return s - Math.floor(s);
}

export interface PropBox {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    z0: number;
    z1: number;
}

export interface PropPlacement {
    model: string;
    /** Indice de la pièce, dans l'ordre de chargement du glTF. */
    piece: number;
    scale: number;
    /** Rotation autour de y (rad). */
    rot: number;
    /** Hauteur de l'origine du modèle. */
    y: number;
    /** Boîte du monde de la pièce affichée. */
    box: PropBox;
}

/** Boîte (alignée) de l'empreinte [ax, az] → [bx, bz] tournée de `rot` autour de (x, z), à l'échelle `s`. */
function turned(x: number, z: number, rot: number, s: number, a: readonly number[], b: readonly number[]) {
    const c = Math.cos(rot);
    const n = Math.sin(rot);
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const px of [a[0]!, b[0]!])
        for (const pz of [a[1]!, b[1]!]) {
            // Rotation autour de y, sens de Three.js : x' = x cos + z sin, z' = -x sin + z cos.
            const wx = x + (px * c + pz * n) * s;
            const wz = z + (-px * n + pz * c) * s;
            x0 = Math.min(x0, wx);
            x1 = Math.max(x1, wx);
            z0 = Math.min(z0, wz);
            z1 = Math.max(z1, wz);
        }
    return { x0, x1, z0, z1 };
}

/** Où et comment poser le modèle d'une décoration (null si le type n'est pas un objet numérisé). */
export function propPlacement(d: Decor): PropPlacement | null {
    const kind = PROP_KINDS[d.type];
    if (!kind) return null;
    const names = Object.keys(kind.models);
    const model = names[Math.floor(hash2(d.x * 3.1, d.z * 2.7) * 997) % names.length]!;
    const shapes = PROP_SHAPES[model] ?? [[-0.5, 0, -0.5, 0.5, 1, 0.5]];
    const piece = Math.floor(hash2(d.z * 1.9, d.x * 4.3) * 991) % shapes.length;
    const [ax, ay, az, bx, by, bz] = shapes[piece]! as [number, number, number, number, number, number];
    const s = (d.scale ?? 1) * kind.models[model]!;
    const rot = d.rot ?? hash2(d.x, d.z) * Math.PI * 2;
    const height = (by - ay) * s;
    const y = d.y - ay * s - height * kind.sink;
    const foot = turned(d.x, d.z, rot, s, [ax, az], [bx, bz]);
    return { model, piece, scale: s, rot, y, box: { ...foot, y0: y + ay * s, y1: y + by * s } };
}

/** Plus bas qu'un pas : on ne bloque pas Brin pour un caillou qu'il enjamberait. */
export const LOW_PROP = 0.4;

/**
 * Boîte de collision d'un objet solide : son empreinte resserrée (les rochers sont arrondis) et sa hauteur au-dessus
 * du sol (le sommet un peu rabaissé, pour que les pieds touchent la pierre). Null s'il est souple ou trop bas.
 */
export function propCollider(d: Decor): Solid | null {
    const kind = PROP_KINDS[d.type];
    const p = propPlacement(d);
    if (!kind?.solid || !p) return null;
    const top = d.y + (p.box.y1 - d.y) * 0.92;
    if (top - d.y < LOW_PROP) return null;
    // Empreinte locale de la pièce : un rocher, une souche sont arrondis (ellipse inscrite, un peu resserrée) ; un pan
    // de roche est un bloc (rectangle, posé d'équerre).
    const [ax, , az, bx, , bz] = PROP_SHAPES[p.model]![p.piece]! as [number, number, number, number, number, number];
    const lx = ((ax + bx) / 2) * p.scale;
    const lz = ((az + bz) / 2) * p.scale;
    const fill = d.type === 'outcrop' ? 0.9 : 0.8;
    const ha = ((bx - ax) / 2) * p.scale * fill;
    const hb = ((bz - az) / 2) * p.scale * fill;
    const c = Math.cos(p.rot);
    const n = Math.sin(p.rot);
    const cx = d.x + lx * c + lz * n;
    const cz = d.z - lx * n + lz * c;
    const round = d.type !== 'outcrop';
    // Demi-largeurs de la boîte alignée : celle d'une ellipse tournée (tangente à ses bords), ou d'un rectangle tourné.
    const hx = round ? Math.hypot(ha * c, hb * n) : Math.abs(ha * c) + Math.abs(hb * n);
    const hz = round ? Math.hypot(ha * n, hb * c) : Math.abs(ha * n) + Math.abs(hb * c);
    const bottom = Math.min(d.y, p.box.y0);
    return { x: cx - hx, y: bottom, z: cz - hz, w: hx * 2, h: top - bottom, d: hz * 2, kind: 'hidden' };
}
