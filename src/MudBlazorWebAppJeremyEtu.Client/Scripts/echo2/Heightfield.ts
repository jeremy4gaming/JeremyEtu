// Relief d'Echo v2 : un champ de hauteurs régulier (une hauteur par sommet de grille), lu en bilinéaire. Module pur
// (aucun Three.js) : la simulation (Terrain dans Collide.ts), le rendu (Relief.ts), la caméra et le niveau s'en
// servent. Repère : y vers le haut ; (x, z) est le coin minimal du champ, `w` × `d` sa taille en cases.
// Pente marchable : jusqu'à 45° (normale.y ≥ cos 45°) ; au-delà, Brin glisse ou bute comme contre un mur.

export interface Heightfield {
    x: number;
    z: number;
    w: number;
    d: number;
    cell: number;
    cols: number;
    rows: number;
    heights: Float32Array;
}

/** Normale.y minimale d'une pente marchable (45°). */
export const WALKABLE_NY = Math.SQRT1_2;

/**
 * Échantillonne `height(x, z)` sur une grille régulière de pas `cell` couvrant le rectangle (si `w` ou `d` n'est pas
 * un multiple de `cell`, la dernière rangée de sommets déborde un peu : le champ reste lu jusqu'au bord, pas au-delà).
 * `cols` × `rows` sommets, rangés ligne par ligne (z).
 */
export function heightfieldFrom(
    spec: { x: number; z: number; w: number; d: number; cell: number },
    height: (x: number, z: number) => number
): Heightfield {
    const cols = Math.max(2, Math.ceil(spec.w / spec.cell) + 1);
    const rows = Math.max(2, Math.ceil(spec.d / spec.cell) + 1);
    const heights = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r += 1) {
        const z = spec.z + r * spec.cell;
        for (let c = 0; c < cols; c += 1) heights[r * cols + c] = height(spec.x + c * spec.cell, z);
    }
    return { x: spec.x, z: spec.z, w: spec.w, d: spec.d, cell: spec.cell, cols, rows, heights };
}

/** Le sommet (c, r), borné à la grille. */
export function vertex(h: Heightfield, c: number, r: number): number {
    const cc = c < 0 ? 0 : c >= h.cols ? h.cols - 1 : c;
    const rr = r < 0 ? 0 : r >= h.rows ? h.rows - 1 : r;
    return h.heights[rr * h.cols + cc]!;
}

/** Le champ couvre-t-il (x, z) ? */
export const covers = (h: Heightfield, x: number, z: number) =>
    x >= h.x && x <= h.x + h.w && z >= h.z && z <= h.z + h.d;

/** Hauteur bilinéaire du relief en (x, z) ; NaN hors du champ. */
export function heightAt(h: Heightfield, x: number, z: number): number {
    if (!covers(h, x, z)) return Number.NaN;
    const u = (x - h.x) / h.cell;
    const v = (z - h.z) / h.cell;
    const c = Math.min(h.cols - 2, Math.floor(u));
    const r = Math.min(h.rows - 2, Math.floor(v));
    const fu = u - c;
    const fv = v - r;
    const i = r * h.cols + c;
    const a = h.heights[i]!;
    const b = h.heights[i + 1]!;
    const e = h.heights[i + h.cols]!;
    const f = h.heights[i + h.cols + 1]!;
    return (a + (b - a) * fu) * (1 - fv) + (e + (f - e) * fu) * fv;
}

/** Une normale (réutilisée : passer son propre objet). */
export interface Normal {
    x: number;
    y: number;
    z: number;
}

/**
 * Normale unitaire du relief en (x, z), par différences centrées sur une demi-case (lisse d'une cellule à l'autre) ;
 * écrite dans `out`. Hors du champ : vers le haut.
 */
export function normalAt(h: Heightfield, x: number, z: number, out: Normal): Normal {
    const e = h.cell * 0.5;
    const x0 = Math.max(h.x, x - e);
    const x1 = Math.min(h.x + h.w, x + e);
    const z0 = Math.max(h.z, z - e);
    const z1 = Math.min(h.z + h.d, z + e);
    const gx = x1 > x0 ? (heightAt(h, x1, z) - heightAt(h, x0, z)) / (x1 - x0) : 0;
    const gz = z1 > z0 ? (heightAt(h, x, z1) - heightAt(h, x, z0)) / (z1 - z0) : 0;
    if (!Number.isFinite(gx) || !Number.isFinite(gz)) {
        out.x = 0;
        out.y = 1;
        out.z = 0;
        return out;
    }
    const len = Math.hypot(gx, 1, gz);
    out.x = -gx / len;
    out.y = 1 / len;
    out.z = -gz / len;
    return out;
}

/** Plus haute surface des champs en (x, z) ; -Infinity si aucun ne la couvre. */
export function terrainHeight(fields: readonly Heightfield[] | undefined, x: number, z: number): number {
    let best = -Infinity;
    if (!fields) return best;
    for (let i = 0; i < fields.length; i += 1) {
        const y = heightAt(fields[i]!, x, z);
        if (y > best) best = y;
    }
    return best;
}

/** Le champ dont la surface est la plus haute en (x, z), ou null. */
export function fieldAt(fields: readonly Heightfield[] | undefined, x: number, z: number): Heightfield | null {
    let best: Heightfield | null = null;
    let top = -Infinity;
    if (!fields) return null;
    for (let i = 0; i < fields.length; i += 1) {
        const y = heightAt(fields[i]!, x, z);
        if (y > top) {
            top = y;
            best = fields[i]!;
        }
    }
    return best;
}

/** Plus bas et plus haut sommets du champ (rendu, carte). */
export function heightRange(h: Heightfield): { min: number; max: number } {
    let min = Infinity;
    let max = -Infinity;
    for (const y of h.heights) {
        if (y < min) min = y;
        if (y > max) max = y;
    }
    return { min, max };
}
