// Partition de l'espace d'Echo v2 (module pur, testé sous Node) : une grille régulière au sol (x, z) qui range des
// numéros d'objets (boîtes de collision, objets à ramasser, mécaniques) par cases de `cell` de côté. Une requête
// rectangulaire rend, sans allocation, les numéros des objets des cases touchées, **triés** (le même ordre qu'un
// parcours de toute la liste : la simulation reste identique avec ou sans grille). Les objets trop grands pour la
// grille (sols de toute une salle) sont toujours rendus.

/** Un rectangle au sol, coin minimal et coin maximal. */
export interface Rect {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
}

export interface Grid {
    cell: number;
    minX: number;
    minZ: number;
    cols: number;
    rows: number;
    /** Format compact : les objets de la case k sont `items[start[k] .. start[k + 1]]`. */
    start: Int32Array;
    items: Int32Array;
    /** Toujours rendus : objets qui couvrent trop de cases. */
    always: Int32Array;
    /** Dernière requête qui a vu chaque objet (dédoublonnage). */
    seen: Uint32Array;
    query: number;
}

/** Au-delà de ce nombre de cases couvertes, un objet est « toujours rendu ». */
const MAX_CELLS = 256;

/**
 * Range `count` objets dont `rect(i, out)` écrit l'emprise au sol ; `skip(i)` : objet absent de la grille (géré à
 * part). Construite une fois (au chargement du niveau).
 */
export function createGrid(
    count: number,
    cell: number,
    rect: (i: number, out: Rect) => void,
    skip?: (i: number) => boolean
): Grid {
    const r: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
    const { minX, minZ, maxX, maxZ } = bounds(count, rect, skip);
    const cols = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
    const rows = Math.max(1, Math.ceil((maxZ - minZ) / cell) + 1);
    const grid: Grid = {
        cell,
        minX,
        minZ,
        cols,
        rows,
        start: new Int32Array(cols * rows + 1),
        items: new Int32Array(0),
        always: new Int32Array(0),
        seen: new Uint32Array(count),
        query: 0,
    };
    const always: number[] = [];
    const span = (i: number) => {
        rect(i, r);
        const c0 = cellOf(grid, r.x0, 'x');
        const c1 = cellOf(grid, r.x1, 'x');
        const r0 = cellOf(grid, r.z0, 'z');
        const r1 = cellOf(grid, r.z1, 'z');
        return { c0, c1, r0, r1, big: (c1 - c0 + 1) * (r1 - r0 + 1) > MAX_CELLS };
    };
    // Deux passes : compter, puis ranger.
    const counts = new Int32Array(cols * rows);
    for (let i = 0; i < count; i += 1) {
        if (skip?.(i)) continue;
        const s = span(i);
        if (s.big) {
            always.push(i);
            continue;
        }
        for (let row = s.r0; row <= s.r1; row += 1) for (let c = s.c0; c <= s.c1; c += 1) counts[row * cols + c]! += 1;
    }
    for (let k = 0; k < cols * rows; k += 1) grid.start[k + 1] = grid.start[k]! + counts[k]!;
    const items = new Int32Array(grid.start[cols * rows]!);
    counts.fill(0);
    for (let i = 0; i < count; i += 1) {
        if (skip?.(i)) continue;
        const s = span(i);
        if (s.big) continue;
        for (let row = s.r0; row <= s.r1; row += 1)
            for (let c = s.c0; c <= s.c1; c += 1) {
                const k = row * cols + c;
                items[grid.start[k]! + counts[k]!] = i;
                counts[k]! += 1;
            }
    }
    grid.items = items;
    grid.always = Int32Array.from(always);
    return grid;
}

/** Emprise de tous les objets rangés. */
function bounds(count: number, rect: (i: number, out: Rect) => void, skip?: (i: number) => boolean) {
    const r: Rect = { x0: 0, z0: 0, x1: 0, z1: 0 };
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < count; i += 1) {
        if (skip?.(i)) continue;
        rect(i, r);
        minX = Math.min(minX, r.x0);
        minZ = Math.min(minZ, r.z0);
        maxX = Math.max(maxX, r.x1);
        maxZ = Math.max(maxZ, r.z1);
    }
    if (!Number.isFinite(minX)) return { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
    return { minX, minZ, maxX, maxZ };
}

function cellOf(g: Grid, v: number, axis: 'x' | 'z'): number {
    const k = Math.floor((v - (axis === 'x' ? g.minX : g.minZ)) / g.cell);
    const n = axis === 'x' ? g.cols : g.rows;
    return k < 0 ? 0 : k >= n ? n - 1 : k;
}

const ascending = (a: number, b: number) => a - b;

/** Ajoute l'objet i s'il n'a pas encore été vu par la requête en cours. */
function add(g: Grid, out: number[], i: number): void {
    if (g.seen[i] === g.query) return;
    g.seen[i] = g.query;
    out.push(i);
}

/**
 * Les objets dont l'emprise peut toucher le rectangle (x0, z0)–(x1, z1), ajoutés à `out` (vidé d'abord), triés.
 * `extra` : numéros toujours ajoutés (objets qui bougent). Rend `out`.
 */
export function queryGrid(
    g: Grid,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    out: number[],
    extra?: readonly number[]
): number[] {
    out.length = 0;
    g.query = (g.query + 1) >>> 0 || 1;
    for (let k = 0; k < g.always.length; k += 1) add(g, out, g.always[k]!);
    if (extra) for (let k = 0; k < extra.length; k += 1) add(g, out, extra[k]!);
    const c0 = cellOf(g, x0, 'x');
    const c1 = cellOf(g, x1, 'x');
    const r0 = cellOf(g, z0, 'z');
    const r1 = cellOf(g, z1, 'z');
    for (let row = r0; row <= r1; row += 1)
        for (let c = c0; c <= c1; c += 1) {
            const k = row * g.cols + c;
            for (let j = g.start[k]!; j < g.start[k + 1]!; j += 1) add(g, out, g.items[j]!);
        }
    if (out.length > 1) out.sort(ascending);
    return out;
}
