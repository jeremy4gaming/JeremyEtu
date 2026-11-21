// Pièces de ruines générées pour Echo v2 (rien de téléchargé : formes originales) : colonne cannelée brisée, pan de
// mur au sommet écroulé, arche, marches usées. Chaque pièce est faite de surfaces paramétrées finement maillées,
// déformées par un bruit de valeur (pierre irrégulière, arêtes émoussées), UV en mètres (texel constant) ; la matière
// renvoie à une texture PBR du catalogue (`extras.echo2.pbr`, chargée au palier par PropLoad.ts). Les niveaux de
// détail passent par le même chemin que les modèles numérisés (models.ts).

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Accessor, Document } from '@gltf-transform/core';
import { MODELS, type ModelAsset, type Tier } from '../../Scripts/echo2/AssetCatalog.ts';
import { buildLods, gltfIO } from './models.ts';
import { CACHE } from './polyhaven.ts';

type Vec3 = [number, number, number];

/** Bruit de valeur 3D lissé, déterministe (dans [-1, 1]). */
export function noise3(x: number, y: number, z: number): number {
    const h = (i: number, j: number, k: number) => {
        const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
        return (s - Math.floor(s)) * 2 - 1;
    };
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const f = (t: number) => t * t * (3 - 2 * t);
    const u = f(x - xi);
    const v = f(y - yi);
    const w = f(z - zi);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const plane = (k: number) =>
        lerp(lerp(h(xi, yi, k), h(xi + 1, yi, k), u), lerp(h(xi, yi + 1, k), h(xi + 1, yi + 1, k), u), v);
    return lerp(plane(zi), plane(zi + 1), w);
}

/** Bruit fractal (4 octaves). */
const fbm = (p: Vec3, scale: number) => {
    let sum = 0;
    let amp = 0.5;
    let f = scale;
    for (let o = 0; o < 4; o += 1) {
        sum += noise3(p[0] * f, p[1] * f, p[2] * f) * amp;
        amp *= 0.5;
        f *= 2.03;
    }
    return sum;
};

/** Maillage en cours : positions, UV (mètres), indices. */
class MeshBuilder {
    pos: number[] = [];
    uv: number[] = [];
    idx: number[] = [];

    /** Surface paramétrée (u, v) ∈ [0, 1]² en `nu × nv` quadrilatères ; `at` renvoie la position et l'UV. */
    surface(nu: number, nv: number, at: (u: number, v: number) => { p: Vec3; uv: [number, number] }): void {
        const base = this.pos.length / 3;
        for (let j = 0; j <= nv; j += 1)
            for (let i = 0; i <= nu; i += 1) {
                const { p, uv } = at(i / nu, j / nv);
                this.pos.push(...p);
                this.uv.push(...uv);
            }
        for (let j = 0; j < nv; j += 1)
            for (let i = 0; i < nu; i += 1) {
                const a = base + j * (nu + 1) + i;
                this.idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
            }
    }

    /** Déplace chaque sommet le long de sa normale (bruit fractal), puis recalcule les normales. */
    roughen(amount: number, scale: number): Float32Array<ArrayBuffer> {
        const n = this.normals();
        for (let i = 0; i < this.pos.length; i += 3) {
            const p: Vec3 = [this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!];
            const d = fbm(p, scale) * amount;
            for (let k = 0; k < 3; k += 1) this.pos[i + k] = this.pos[i + k]! + n[i + k]! * d;
        }
        return this.normals();
    }

    normals(): Float32Array<ArrayBuffer> {
        const n = new Float32Array(this.pos.length);
        const p = this.pos;
        for (let t = 0; t < this.idx.length; t += 3) {
            const [a, b, c] = [this.idx[t]! * 3, this.idx[t + 1]! * 3, this.idx[t + 2]! * 3];
            const e1 = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
            const e2 = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
            const f = [
                e1[1]! * e2[2]! - e1[2]! * e2[1]!,
                e1[2]! * e2[0]! - e1[0]! * e2[2]!,
                e1[0]! * e2[1]! - e1[1]! * e2[0]!,
            ];
            for (const v of [a, b, c]) for (let k = 0; k < 3; k += 1) n[v + k] = n[v + k]! + f[k]!;
        }
        for (let i = 0; i < n.length; i += 3) {
            const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
            n[i] = n[i]! / l;
            n[i + 1] = n[i + 1]! / l;
            n[i + 2] = n[i + 2]! / l;
        }
        return n;
    }
}

/** Boîte maillée finement (six faces), UV en mètres. */
function box(b: MeshBuilder, min: Vec3, max: Vec3, step = 0.08): void {
    const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const seg = (l: number) => Math.max(2, Math.ceil(l / step));
    // Chaque face : axe normal, signe, puis deux axes tangents a et c tels que a × c pointe vers l'extérieur.
    const faces: [number, number, number, number][] = [
        [0, 1, 1, 2],
        [0, -1, 2, 1],
        [1, 1, 2, 0],
        [1, -1, 0, 2],
        [2, 1, 0, 1],
        [2, -1, 1, 0],
    ];
    for (const [axis, sign, a, c] of faces)
        b.surface(seg(size[a]!), seg(size[c]!), (u, v) => {
            const p: Vec3 = [0, 0, 0];
            p[axis] = sign > 0 ? max[axis]! : min[axis]!;
            p[a] = min[a]! + size[a]! * u;
            p[c] = min[c]! + size[c]! * v;
            return { p, uv: [p[a] + p[axis] * 0.37, -p[c]] };
        });
}

/** Colonne cannelée (24 cannelures) brisée en biais, sur une plinthe. */
function column(b: MeshBuilder): number {
    box(b, [-0.55, 0, -0.55], [0.55, 0.35, 0.55]);
    const r = 0.38;
    const top = (a: number) => 2.4 + 0.5 * Math.cos(a) + 0.25 * noise3(Math.cos(a) * 3, Math.sin(a) * 3, 1.7);
    const radius = (a: number) => r * (1 - 0.035 * Math.max(0, Math.cos(a * 24)));
    b.surface(192, 40, (u, v) => {
        const a = -u * Math.PI * 2;
        const y = 0.35 + (top(a) - 0.35) * v;
        const rr = radius(a) * (1 - 0.06 * v);
        return { p: [Math.cos(a) * rr, y, Math.sin(a) * rr], uv: [u * Math.PI * 2 * r, -y] };
    });
    // Cassure : disque déchiqueté qui suit le bord haut.
    b.surface(192, 10, (u, v) => {
        const a = -u * Math.PI * 2;
        const rr = radius(a) * 0.94 * (1 - v);
        const y = top(a) * (1 - v) + (2.55 + 0.15 * noise3(u * 9, 0, 0)) * v;
        return { p: [Math.cos(a) * rr, y, Math.sin(a) * rr], uv: [Math.cos(a) * rr, Math.sin(a) * rr] };
    });
    return 0.025;
}

/** Pan de mur de 4 × 0,8, sommet écroulé en gradins irréguliers. */
function wall(b: MeshBuilder): number {
    const height = (x: number) =>
        1.6 + 1.4 * Math.abs(Math.sin(x * 0.9 + 0.4)) + 0.35 * Math.round(noise3(x * 1.7, 0, 0) * 2);
    const w = 4;
    for (const z of [-0.4, 0.4])
        b.surface(100, 60, (u, v) => {
            const x = z > 0 ? -w / 2 + w * u : w / 2 - w * u;
            const y = height(x) * v;
            return { p: [x, y, z], uv: [x, -y] };
        });
    b.surface(100, 12, (u, v) => {
        const x = -w / 2 + w * u;
        return { p: [x, height(x), 0.4 - 0.8 * v], uv: [x, 0.4 - 0.8 * v] };
    });
    for (const x of [-w / 2, w / 2])
        b.surface(12, 40, (u, v) => {
            const z = x > 0 ? 0.4 - 0.8 * u : -0.4 + 0.8 * u;
            return { p: [x, height(x) * v, z], uv: [z, -height(x) * v] };
        });
    return 0.03;
}

/** Arche : deux piles et un arc plein cintre de 4 de large, 0,9 d'épaisseur. */
function arch(b: MeshBuilder): number {
    box(b, [-2.3, 0, -0.45], [-1.5, 2.6, 0.45]);
    box(b, [1.5, 0, -0.45], [2.3, 2.6, 0.45]);
    const inner = 1.5;
    const outer = 2.3;
    // Extrados (normale vers l'extérieur) : angle croissant ; intrados (vers le centre) : angle décroissant.
    const ring = (rad: number, outward: boolean) =>
        b.surface(120, 16, (u, v) => {
            const a = outward ? Math.PI * u : Math.PI * (1 - u);
            const z = -0.45 + 0.9 * v;
            return { p: [Math.cos(a) * rad, 2.6 + Math.sin(a) * rad, z], uv: [a * rad, z] };
        });
    ring(outer, true);
    ring(inner, false);
    for (const z of [-0.45, 0.45])
        b.surface(120, 10, (u, v) => {
            const a = z > 0 ? Math.PI * (1 - u) : Math.PI * u;
            const rad = inner + (outer - inner) * v;
            const p: Vec3 = [Math.cos(a) * rad, 2.6 + Math.sin(a) * rad, z];
            return { p, uv: [p[0], -p[1]] };
        });
    return 0.03;
}

/** Quatre marches usées de 3 de large. */
function steps(b: MeshBuilder): number {
    for (let i = 0; i < 4; i += 1)
        box(b, [-1.5, 0, i * 0.4], [1.5, 0.22 * (4 - i), i * 0.4 + 0.4 + (i < 3 ? 0.02 : 0)]);
    return 0.02;
}

const SHAPES: Record<string, { make: (b: MeshBuilder) => number; pbr: string }> = {
    ruin_column: { make: column, pbr: 'white_sandstone_blocks_02' },
    ruin_wall: { make: wall, pbr: 'stone_brick_wall_001' },
    ruin_arch: { make: arch, pbr: 'medieval_blocks_03' },
    ruin_steps: { make: steps, pbr: 'stone_tiles_02' },
};

/** Écrit la source glTF d'une pièce générée dans le cache et renvoie son chemin. */
async function writeSource(id: string): Promise<string> {
    const shape = SHAPES[id]!;
    const b = new MeshBuilder();
    const amount = shape.make(b);
    const normals = b.roughen(amount, 2.2);
    const doc = new Document();
    const buffer = doc.createBuffer();
    const acc = (type: 'VEC3' | 'VEC2' | 'SCALAR', array: Parameters<Accessor['setArray']>[0]) =>
        doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const material = doc
        .createMaterial(id)
        .setRoughnessFactor(1)
        .setMetallicFactor(0)
        .setExtras({ echo2: { pbr: shape.pbr } });
    const prim = doc
        .createPrimitive()
        .setAttribute('POSITION', acc('VEC3', new Float32Array(b.pos)))
        .setAttribute('NORMAL', acc('VEC3', normals))
        .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(b.uv)))
        .setIndices(acc('SCALAR', new Uint32Array(b.idx)))
        .setMaterial(material);
    const mesh = doc.createMesh(id).addPrimitive(prim);
    doc.createScene().addChild(doc.createNode(id).setMesh(mesh));
    const path = join(CACHE, 'generated', `${id}.glb`);
    mkdirSync(join(path, '..'), { recursive: true });
    await (await gltfIO()).write(path, doc);
    return path;
}

export async function buildRuins(_tiers: readonly Tier[], _parallel: number, force: boolean): Promise<void> {
    for (const m of MODELS.filter((x: ModelAsset) => x.generated && x.id in SHAPES)) {
        const source = await writeSource(m.id);
        const { sizes } = await buildLods(m, source, force);
        console.log(`ruine ${m.id} : ${sizes.join(', ')}`);
    }
}
