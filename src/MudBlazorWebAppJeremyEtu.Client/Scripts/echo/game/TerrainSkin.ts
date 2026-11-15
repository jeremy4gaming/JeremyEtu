// Soft hills drawn over the collision rectangles of the ground platforms.
// Collision stays a stack of rectangles; the picture is one continuous organic skin per run:
// steps of <= STEP_SMOOTH metres melt into a ramp, taller steps get rounded corners, run ends
// curve down into a hill flank that fades into the mist. Original Horizons look: warm earth,
// lime grass lip that overhangs, blades and flowers standing on the walking line.
import * as THREE from 'three/webgpu';
import { required } from '../../shared/required.ts';

export interface SkinPlatform {
    kind: string;
    x: number;
    y: number;
    w: number;
    h: number;
    motion?: unknown;
    crumble?: unknown;
    oneWay?: unknown;
    // Pente : le dessus monte (ou descend) de `rise` entre le bord gauche et le bord droit.
    rise?: number;
}
export interface ContourPoint {
    x: number;
    y: number;
    s: number;
}
export interface RibbonRow {
    d: number;
    c: number[];
}

export const STEP_SMOOTH = 0.5;
const JOIN_GAP = 0.12;
const SPACING = 0.45;

const hash = (a: number, b: number = 0) => {
    let v = Math.imul((a * 73856093) ^ (b * 19349663) ^ 0x9e3779b9, 2246822519);
    v ^= v >>> 13;
    v = Math.imul(v, 3266489917);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t: number) => t * t * (3 - 2 * t);

// Static ground rectangles, in x order, grouped when they touch. Moving/crumbling/one-way ones are not hills.
export function groundRuns(platforms: SkinPlatform[]): SkinPlatform[][] {
    const list = platforms
        .filter((p) => p.kind === 'ground' && !p.motion && !p.crumble && !p.oneWay)
        .sort((a, b) => a.x - b.x);
    const runs: SkinPlatform[][] = [];
    for (const platform of list) {
        const run = runs[runs.length - 1];
        const last = run?.[run.length - 1];
        if (last && platform.x - (last.x + last.w) <= JOIN_GAP) run.push(platform);
        else runs.push([platform]);
    }
    return runs;
}

const topOf = (p: SkinPlatform) => p.y + p.h;
const rightTopOf = (p: SkinPlatform) => topOf(p) + (p.rise ?? 0);

// Walking contour of a run: [{x, y, s}] where s in 0..1 marks the rounded outer end (hill flank).
export function runContour(run: SkinPlatform[]): ContourPoint[] {
    const raw: ContourPoint[] = [];
    const first = required(run[0], 'run[0]');
    const last = required(run[run.length - 1], 'run[last]');
    const r = Math.min(0.9, first.w / 3);
    raw.push(
        { x: first.x, y: topOf(first) - r * 0.75, s: 1 },
        { x: first.x + r * 0.18, y: topOf(first) - r * 0.28, s: 0.55 },
        { x: first.x + r * 0.55, y: topOf(first) - r * 0.06, s: 0.15 },
        { x: first.x + r, y: topOf(first) + ((first.rise ?? 0) * r) / first.w, s: 0 }
    );
    // Une pente est une droite entre ses deux bords ; les raccords avec le sol voisin sont lissés plus bas.
    for (const item of run) {
        if (!item.rise) continue;
        raw.push({ x: item.x + 0.02, y: topOf(item), s: 0 }, { x: item.x + item.w - 0.02, y: rightTopOf(item), s: 0 });
    }
    for (let index = 0; index < run.length - 1; index++) {
        const a = required(run[index], 'run[index]');
        const b = required(run[index + 1], 'run[index + 1]');
        const joint = b.x;
        const ya = rightTopOf(a);
        const yb = topOf(b);
        const dy = yb - ya;
        if (Math.abs(dy) < 0.005) continue;
        if (Math.abs(dy) <= STEP_SMOOTH + 1e-6) {
            const half = Math.min(1 + Math.abs(dy) * 1.6, 0.45 * Math.min(a.w, b.w));
            raw.push({ x: joint - half, y: ya, s: 0 });
            for (let k = 1; k < 6; k++)
                raw.push({ x: joint - half + (half * 2 * k) / 6, y: ya + dy * smooth(k / 6), s: 0 });
            raw.push({ x: joint + half, y: yb, s: 0 });
        } else {
            const c = Math.min(0.45, Math.abs(dy) / 3);
            const up = dy > 0;
            if (up)
                raw.push(
                    { x: joint - 0.1, y: ya, s: 0 },
                    { x: joint, y: yb - c, s: 0 },
                    { x: joint + c * 0.35, y: yb - c * 0.3, s: 0 },
                    { x: joint + c, y: yb, s: 0 }
                );
            else
                raw.push(
                    { x: joint - c, y: ya, s: 0 },
                    { x: joint - c * 0.35, y: ya - c * 0.3, s: 0 },
                    { x: joint, y: ya - c, s: 0 },
                    { x: joint + 0.1, y: yb, s: 0 }
                );
        }
    }
    const end = last.x + last.w;
    const rr = Math.min(0.9, last.w / 3);
    const yl = rightTopOf(last);
    raw.push(
        { x: end - rr, y: yl - ((last.rise ?? 0) * rr) / last.w, s: 0 },
        { x: end - rr * 0.55, y: yl - rr * 0.06, s: 0.15 },
        { x: end - rr * 0.18, y: yl - rr * 0.28, s: 0.55 },
        { x: end, y: yl - rr * 0.75, s: 1 }
    );
    raw.sort((p, q) => p.x - q.x);
    // Densify so the ribbon columns are never wider than SPACING.
    const points: ContourPoint[] = [];
    for (let index = 0; index < raw.length; index++) {
        const p = required(raw[index], 'raw[index]');
        const n = raw[index + 1];
        points.push(p);
        if (!n) break;
        const gap = n.x - p.x;
        const steps = Math.floor(gap / SPACING);
        for (let k = 1; k <= steps; k++) {
            const t = k / (steps + 1);
            points.push({ x: p.x + gap * t, y: p.y + (n.y - p.y) * t, s: 0 });
        }
    }
    return points;
}

const color = (hex: THREE.ColorRepresentation, alpha: number = 1, shade: number = 1): number[] => {
    const c = new THREE.Color(hex);
    return [c.r * shade, c.g * shade, c.b * shade, alpha];
};

// Seamless soft noise: faint rocks, roots and pollen speckles. Low contrast so it never reads as strata.
function noiseTexture(seed: number = 7) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = '#e6e6e6';
    g.fillRect(0, 0, size, size);
    const wrapped = (x: number, y: number, draw: (cx: number, cy: number) => void) => {
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy);
    };
    for (let i = 0; i < 70; i++) {
        const x = hash(i, seed) * size;
        const y = hash(i, seed + 1) * size;
        const r = 6 + hash(i, seed + 2) * 20;
        const light = hash(i, seed + 3) > 0.5;
        wrapped(x, y, (cx, cy) => {
            const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
            grad.addColorStop(0, light ? 'rgba(255,255,255,0.0)' : 'rgba(40,20,50,0.38)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = grad;
            g.beginPath();
            g.ellipse(cx, cy, r * 1.3, r * 0.8, hash(i, seed + 4) * 3, 0, Math.PI * 2);
            g.fill();
        });
    }
    for (let i = 0; i < 26; i++) {
        const x = hash(i, seed + 20) * size;
        const y = hash(i, seed + 21) * size;
        const r = 4 + hash(i, seed + 22) * 9;
        wrapped(x, y, (cx, cy) => {
            g.fillStyle = 'rgba(60,50,60,0.22)';
            g.beginPath();
            g.ellipse(cx, cy + 1.5, r * 1.1, r * 0.8, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = '#dcdcdc';
            g.beginPath();
            g.ellipse(cx, cy, r, r * 0.72, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = 'rgba(255,255,255,0.45)';
            g.beginPath();
            g.ellipse(cx - r * 0.25, cy - r * 0.25, r * 0.45, r * 0.28, 0, 0, Math.PI * 2);
            g.fill();
        });
    }
    g.strokeStyle = 'rgba(30,18,10,0.22)';
    g.lineWidth = 2;
    g.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
        const x = hash(i, seed + 9) * size;
        const y = hash(i, seed + 10) * size;
        wrapped(x, y, (cx, cy) => {
            g.beginPath();
            g.moveTo(cx, cy);
            g.bezierCurveTo(cx + 30, cy + 10, cx + 50, cy + 40, cx + 70, cy + 38);
            g.stroke();
        });
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

// Vertex-coloured ribbon: rows(point, index) -> [{d, c}] depths below the contour, hung from the contour points.
function ribbon(
    points: ContourPoint[],
    rows: (point: ContourPoint, index: number) => RibbonRow[],
    flank: number,
    uvScale: number
) {
    const position: number[] = [];
    const colors: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    let columns = 0;
    let rowCount = 0;
    points.forEach((point, i) => {
        const list = rows(point, i);
        rowCount = list.length;
        const side =
            point.x === required(points[0], 'points[0]').x
                ? 1
                : point.x === required(points[points.length - 1], 'points[last]').x
                  ? -1
                  : 0;
        for (const row of list) {
            const inset = side * point.s * Math.min(flank * row.d, 3.2);
            const x = point.x + inset;
            const y = point.y - row.d;
            position.push(x, y, 0);
            colors.push(...row.c);
            uv.push(x / uvScale, y / uvScale);
        }
        columns++;
    });
    for (let c = 0; c < columns - 1; c++)
        for (let r = 0; r < rowCount - 1; r++) {
            const a = c * rowCount + r;
            const b = a + 1;
            const d = (c + 1) * rowCount + r;
            const e = d + 1;
            index.push(a, b, d, b, e, d);
        }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
}

// Palette de la peau, par monde. Jardins : terre chaude et herbe vive. Marées : pierre de quai moussue, algues.
// Orage : roche bleue givrée, liseré de givre. Les lignes de terre sont [profondeur, couleur, opacité].
export interface SkinPalette {
    earth: [number, string, number][];
    lip: [string, string, string, string];
    grass: string[];
    flowers: string[];
}
export const SKIN_PALETTES: Readonly<Record<string, SkinPalette>> = Object.freeze({
    jardins: {
        earth: [
            [0, '#6b5420', 1],
            [0.35, '#b5701f', 1],
            [1.5, '#92532a', 1],
            [3.4, '#5c4152', 0.96],
            [5.6, '#2f4d58', 0.72],
            [8.5, '#173340', 0],
        ],
        lip: ['#c6ee45', '#82d21e', '#3f9d12', '#1e5a14'],
        grass: ['#b6ee2e', '#8ddb1c', '#d3f24a', '#6cc41a'],
        flowers: ['#ff9bb8', '#ffe066', '#fff4e0', '#ff7a5c', '#c9a6ff'],
    },
    marees: {
        earth: [
            [0, '#4f5a3a', 1],
            [0.35, '#a8752f', 1],
            [1.5, '#8a5a32', 1],
            [3.4, '#4d4a56', 0.96],
            [5.6, '#27505e', 0.72],
            [8.5, '#12303d', 0],
        ],
        lip: ['#7fd6a8', '#3fae86', '#1f7a66', '#124a46'],
        grass: ['#6fd3a0', '#46b88c', '#9be3b8', '#2f9c7a'],
        flowers: ['#ffd27a', '#fff4e0', '#ff9a7a', '#a9e7ff'],
    },
    orage: {
        earth: [
            [0, '#3a4a7a', 1],
            [0.35, '#5a6fb0', 1],
            [1.5, '#3f5190', 1],
            [3.4, '#2b3566', 0.96],
            [5.6, '#1c2552', 0.72],
            [8.5, '#10163a', 0],
        ],
        lip: ['#f2fbff', '#b8e4ff', '#6aa9e0', '#2f5aa0'],
        grass: ['#d8f4ff', '#a9dcff', '#ffffff', '#7fc0f0'],
        flowers: ['#c9a6ff', '#ffffff', '#8fe7ff'],
    },
});
const DEFAULT_PALETTE = required(SKIN_PALETTES['jardins'], 'SKIN_PALETTES.jardins');
// La palette en cours de construction : la peau se bâtit en une seule passe synchrone.
let palette: SkinPalette = DEFAULT_PALETTE;
const pick = <T>(list: readonly T[], unit: number) => required(list[Math.floor(unit * list.length)], 'palette entry');

// Blades and flowers standing on the contour; `tall` scales them, `seed` varies per layer.
function bladeGeometry(
    points: ContourPoint[],
    { seed, tall, density, flowers }: { seed: number; tall: number; density: number; flowers: boolean }
) {
    const position: number[] = [];
    const colors: number[] = [];
    const tri = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        cx: number,
        cy: number,
        ca: number[],
        cb: number[]
    ) => {
        position.push(ax, ay, 0, bx, by, 0, cx, cy, 0);
        colors.push(...ca, ...ca, ...cb);
    };
    for (let i = 0; i < points.length - 1; i++) {
        const p = required(points[i], 'points[i]');
        const n = required(points[i + 1], 'points[i + 1]');
        const len = n.x - p.x;
        const count = Math.max(1, Math.round(len * density));
        for (let k = 0; k < count; k++) {
            const t = (k + hash(i * 7 + k, seed)) / count;
            const x = p.x + len * t;
            const y = p.y + (n.y - p.y) * t;
            const flank = Math.max(p.s, n.s);
            if (flank > 0.7) continue;
            const h = (0.16 + hash(i * 13 + k, seed + 1) * 0.34) * tall;
            const w = 0.045 + hash(i * 5 + k, seed + 2) * 0.05;
            const lean = (hash(i * 3 + k, seed + 3) - 0.5) * 0.3 * h * 3;
            const base = pick(palette.grass, hash(i * 11 + k, seed + 4));
            tri(x - w, y - 0.04, x + w, y - 0.04, x + lean, y + h, color(base, 1, 0.55), color(base, 1, 1.12));
            if (flowers && hash(i * 17 + k, seed + 5) > 0.94) {
                const fh = h + 0.12;
                const fx = x + lean * 0.6;
                const petal = pick(palette.flowers, hash(i + k, seed + 6));
                const r = 0.07 + hash(k, seed + 7) * 0.04;
                tri(x - 0.012, y - 0.02, x + 0.012, y - 0.02, fx, y + fh, color('#3f8f1c', 1, 0.9), color('#3f8f1c'));
                tri(fx - r, y + fh, fx + r, y + fh, fx, y + fh + r * 1.6, color(petal), color(petal, 1, 1.1));
                tri(fx - r, y + fh, fx + r, y + fh, fx, y + fh - r * 1.2, color(petal, 1, 0.8), color(petal));
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    return geometry;
}

// La tuile peinte plaquée le long du contour : u suit x (la tuile est périodique), v descend avec la profondeur sous
// le contour. Les strates, racines et pierres épousent ainsi les pentes et les flancs arrondis des collines.
export interface PaintedTile {
    texture: THREE.Texture;
    width: number;
    height: number;
    top: number;
}
const TILE_ROWS = [0, 0.15, 0.35, 0.6, 1, 1.6, 2.4, 3.4, 4.6, 6, 7.5];

function paintedRibbon(points: ContourPoint[], tile: PaintedTile, flank: number) {
    const depths = [-tile.top, ...TILE_ROWS.filter((d) => d < tile.height - tile.top), tile.height - tile.top];
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const first = required(points[0], 'points[0]').x;
    const last = required(points[points.length - 1], 'points[last]').x;
    for (const point of points) {
        const side = point.x === first ? 1 : point.x === last ? -1 : 0;
        for (const d of depths) {
            const inset = side * point.s * Math.min(flank * Math.max(0, d), 3.2);
            position.push(point.x + inset, point.y - d, 0);
            uv.push(point.x / tile.width, 1 - (tile.top + d) / tile.height);
        }
    }
    const rows = depths.length;
    for (let c = 0; c < points.length - 1; c++)
        for (let r = 0; r < rows - 1; r++) {
            const a = c * rows + r;
            const d = (c + 1) * rows + r;
            index.push(a, a + 1, d, a + 1, d + 1, d);
        }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
}

export function createTerrainSkin(
    platforms: SkinPlatform[],
    { z = 2.0, theme = 'jardins', tile = null }: { z?: number; theme?: string; tile?: PaintedTile | null } = {}
) {
    palette = SKIN_PALETTES[theme] ?? DEFAULT_PALETTE;
    const runs = groundRuns(platforms);
    const root = new THREE.Group();
    root.name = 'terrain-skin';
    const geometries: THREE.BufferGeometry[] = [];
    const noise = noiseTexture();
    const earth = new THREE.MeshBasicMaterial({
        map: noise,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
    });
    const flat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
    });
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, zz: number, order: number) => {
        geometries.push(geometry);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.z = zz;
        mesh.renderOrder = order;
        mesh.frustumCulled = false;
        root.add(mesh);
        return mesh;
    };
    // Une copie de la tuile qui se répète en x (l'originale, partagée avec les plateformes peintes, est bornée).
    const tileMap = tile ? tile.texture.clone() : null;
    if (tileMap) {
        tileMap.wrapS = THREE.RepeatWrapping;
        tileMap.needsUpdate = true;
    }
    const painted = tileMap
        ? new THREE.MeshBasicMaterial({ map: tileMap, transparent: true, depthWrite: false, toneMapped: false })
        : null;
    const owner: Map<SkinPlatform, number> = new Map();
    runs.forEach((run, runIndex) => {
        const points = runContour(run);
        for (const platform of run) owner.set(platform, runIndex);
        if (painted && tile) {
            add(paintedRibbon(points, tile, 0.85), painted, z, -22);
        } else {
            add(
                ribbon(points, () => palette.earth.map(([d, c, a]) => ({ d, c: color(c, a) })), 0.85, 7),
                earth,
                z,
                -22
            );
            addLip(points, runIndex);
        }
        add(
            bladeGeometry(points, { seed: runIndex * 31 + 5, tall: 1.25, density: 3.4, flowers: true }),
            flat,
            z - 0.03,
            -23
        );
        add(
            bladeGeometry(points, { seed: runIndex * 31 + 91, tall: 0.55, density: 2.4, flowers: false }),
            flat,
            4.7,
            6
        );
    });
    // Grass lip: bright rim, deep contact shade and a scalloped, overhanging lower edge.
    function addLip(points: ContourPoint[], runIndex: number) {
        add(
            ribbon(
                points,
                (_p, i) => {
                    const drip = 0.22 + hash(i, runIndex + 3) * 0.3 + (i % 3 === 0 ? 0.16 : 0);
                    return [
                        { d: -0.08, c: color(palette.lip[0]) },
                        { d: 0.1, c: color(palette.lip[1]) },
                        { d: 0.34, c: color(palette.lip[2]) },
                        { d: 0.34 + drip, c: color(palette.lip[3], 0.0) },
                    ];
                },
                0.35,
                1
            ),
            flat,
            z + 0.02,
            -21
        );
    }
    return {
        runs,
        owns: (platform: SkinPlatform) => owner.has(platform),
        root,
        dispose() {
            for (const geometry of geometries) geometry.dispose();
            earth.dispose();
            flat.dispose();
            painted?.dispose();
            tileMap?.dispose();
            noise.dispose();
        },
    };
}
