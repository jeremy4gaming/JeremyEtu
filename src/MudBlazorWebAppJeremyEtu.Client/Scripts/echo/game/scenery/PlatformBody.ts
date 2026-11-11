import * as THREE from 'three/webgpu';
import { Mesher } from './Mesher.ts';
import type { FaceInfo, LoopVert, PlatformParams, ScenePlatform, Style } from './Types.ts';
import { clamp, fbm2, FACE_Z, GROUND_DEPTH, hashString, makeRandom, mix, noise1, smooth } from './MathUtil.ts';
import { _c, scaleC } from './Color.ts';
import { decorate } from './PlatformDecor.ts';
import { paintFace, styleFor } from './Styles.ts';
import { required } from '../../../shared/required.ts';

type MassCtx = {
    P: PlatformParams;
    b: Mesher;
    half: number;
    tileU: number;
    uOff: number;
    bandSize: number;
    o: FaceInfo;
};

type PlatformShape = {
    half: number;
    ground: boolean;
    thin: boolean;
    plank: boolean;
    seed: number;
    depthAt: (x: number) => number;
    dripAt: (x: number) => number;
    cracks: [number, number][];
};

const CHUNK_WIDTH = 24;

function sampleXs(x0: number, x1: number, n: number, chunk: number, seed: number): number[] {
    const xs: number[] = [];
    for (let i = 0; i <= n; i++)
        xs.push(
            i === 0 || i === n
                ? x0 + ((x1 - x0) * i) / n
                : x0 + ((x1 - x0) * (i + (noise1(i * 3.7 + chunk * 13.1, seed) - 0.5) * 0.4)) / n
        );
    return xs;
}

// Une section verticale du corps à x : sommet haut, rangées de la face jusqu'au bas irrégulier, puis sommet bas.
function faceLoop(ctx: MassCtx, x: number): LoopVert[] {
    const { P, b, half, tileU, uOff, bandSize, o } = ctx;
    const { st, seed, depthAt, zAt, dripAt, rows, power } = P;
    const D = depthAt(x);
    const d = dripAt(x);
    const loop: LoopVert[] = [];
    const ptop = b.vert(
        x,
        0,
        0,
        0,
        1,
        0,
        scaleC(_c.copy(required(st.lip[1], 'st.lip[1]')), 0.9),
        (x + half) * tileU + uOff,
        0,
        0,
        0,
        0
    );
    loop.push([ptop, x, 0, 0, 0, 1, 0]);
    for (let r = 0; r <= rows; r++) {
        const s = Math.pow(r / rows, power);
        const y = -s * D;
        const z = zAt(x, y);
        const hs = 0.11;
        const dzx = (zAt(x + hs, y) - zAt(x - hs, y)) / (2 * hs);
        const dzy = (zAt(x, y + 0.08) - zAt(x, y - 0.08)) / 0.16;
        let nx = -dzx;
        let ny = -dzy;
        let nz = 1;
        const l = Math.hypot(nx, ny, nz);
        nx /= l;
        ny /= l;
        nz /= l;
        if (r === 0) {
            ny = 0.55;
            nz = 0.83;
        }
        const band = -y / bandSize + 0.55 * noise1(x * 0.3, seed + 5);
        const rel = (zAt(x, y) - FACE_Z) * 1.6;
        o.x = x;
        o.y = y;
        o.s = s;
        o.d = d;
        o.rel = 0.34 + rel * 0.5;
        o.band = band;
        o.fr = band - Math.floor(band);
        o.n = fbm2(x * 1.4, y * 1.4, seed + 3, 2);
        const glow = paintFace(st, _c, o);
        loop.push([
            b.vert(x, y, z, nx, ny, nz, _c, (x + half) * tileU + uOff, y * tileU, 0, glow, 0),
            x,
            y,
            z,
            nx,
            ny,
            nz,
        ]);
    }
    const pb = b.vert(
        x,
        -D,
        0,
        0,
        0,
        -1,
        scaleC(_c.copy(st.deep), 0.8),
        (x + half) * tileU + uOff,
        -D * tileU,
        0,
        0,
        0
    );
    loop.push([pb, x, -D, 0, 0, 0, -1]);
    return loop;
}

function rowId(loop: LoopVert[], r: number): number {
    return required(loop[r], 'loop[r]')[0];
}

function stitchStrips(b: Mesher, loops: LoopVert[][], n: number): void {
    for (let i = 0; i < n; i++) {
        const cur = required(loops[i], 'loops[i]');
        const next = required(loops[i + 1], 'loops[i + 1]');
        for (let r = 0; r < cur.length - 1; r++) {
            const a = rowId(cur, r);
            const bb = rowId(next, r);
            const c = rowId(next, r + 1);
            const d = rowId(cur, r + 1);
            b.tri(a, c, bb);
            b.tri(a, d, c);
        }
    }
}

// the back strip closes the volume for shadows: top-back to bottom-back
function backStrip(b: Mesher, loops: LoopVert[][], n: number): void {
    for (let i = 0; i < n; i++) {
        const cur = required(loops[i], 'loops[i]');
        const next = required(loops[i + 1], 'loops[i + 1]');
        const first = rowId(cur, 0);
        const nextFirst = rowId(next, 0);
        const last = rowId(cur, cur.length - 1);
        const nextLast = rowId(next, next.length - 1);
        b.quad(first, nextFirst, nextLast, last);
    }
}

// end caps (only at the true ends of the platform)
function capEnds(b: Mesher, st: Style, loops: LoopVert[][], xs: number[], half: number, n: number): void {
    const ends: [number, number][] = [
        [0, -1],
        [n, 1],
    ];
    for (const [i, side] of ends) {
        const x = required(xs[i], 'xs[i]');
        if ((side < 0 && Math.abs(x + half) > 1e-6) || (side > 0 && Math.abs(x - half) > 1e-6)) continue;
        endCap(b, st, required(loops[i], 'loops[i]'), x, side);
    }
}

function endCap(b: Mesher, st: Style, loop: LoopVert[], centreX: number, side: number): void {
    let cy = 0;
    let cz = 0;
    for (const p of loop) {
        cy += p[2];
        cz += p[3];
    }
    cy /= loop.length;
    cz /= loop.length;
    const ids = loop.map((p) => b.vert(p[1], p[2], p[3], side, 0, 0, scaleC(_c.copy(st.deep), 0.9), 0, 0));
    const centre = b.vert(centreX, cy, cz, side, 0, 0, scaleC(_c.copy(st.deep), 0.9), 0, 0);
    for (let k = 0; k < ids.length - 1; k++) {
        const cur = required(ids[k], 'ids[k]');
        const next = required(ids[k + 1], 'ids[k + 1]');
        if (side > 0) b.tri(centre, cur, next);
        else b.tri(centre, next, cur);
    }
    const first = required(ids[0], 'ids[0]');
    const last = required(ids[ids.length - 1], 'ids[last]');
    if (side > 0) b.tri(centre, last, first);
    else b.tri(centre, first, last);
}

// Build the geometry of one chunk of a platform body, then its decoration.
function massChunk(P: PlatformParams, x0: number, x1: number, chunk: number): Mesher {
    const { w, st, seed, thin, plank } = P;
    const half = w / 2;
    const rng = makeRandom(hashString(`${seed}/${chunk}`));
    const b = new Mesher();
    const n = Math.max(2, Math.ceil((x1 - x0) / (thin ? 0.3 : 0.42)));
    const xs = sampleXs(x0, x1, n, chunk, seed);
    const ctx: MassCtx = {
        P,
        b,
        half,
        tileU: 1 / st.tile,
        uOff: (seed % 97) / 97,
        bandSize: thin ? 0.6 : 1.3,
        o: { x: 0, y: 0, s: 0, d: 0, rel: 0, band: 0, fr: 0, n: 0, thin: thin || plank, plank },
    };
    const loops = xs.map((x) => faceLoop(ctx, x));
    stitchStrips(b, loops, n);
    backStrip(b, loops, n);
    capEnds(b, st, loops, xs, half, n);
    const decor = new Mesher();
    decorate(decor, P, x0, x1, rng);
    // decoration may overhang the exact collision width by a few centimetres only
    for (let i = 0; i < decor.pos.length; i += 3)
        decor.pos[i] = clamp(required(decor.pos[i], 'decor.pos[i]'), -half - 0.1, half + 0.1);
    return b.append(decor);
}

function depthFn(
    ground: boolean,
    thin: boolean,
    w: number,
    half: number,
    rag: number,
    seed: number,
    thick: number
): (x: number) => number {
    if (ground)
        return (x) => {
            const u = x + half;
            const e = Math.min(u, w - u);
            let d = GROUND_DEPTH * (1 - 0.2 * rag + 0.2 * rag * fbm2(u * 0.22, 3.1, seed, 3));
            d -= 1.5 * rag * Math.max(0, noise1(u * 1.1, seed + 9) - 0.55) * 3;
            d -= 2.8 * Math.pow(1 - smooth(0, 2.6, e), 2);
            return clamp(d, 1.6, GROUND_DEPTH);
        };
    if (thin)
        return (x) => {
            const u = x + half;
            const lens = Math.pow(Math.sin(Math.PI * clamp(u / w)), 0.75);
            return thick + lens * (0.5 + 0.25 * noise1(u * 0.7, seed)) + 0.1 * noise1(u * 2.3, seed + 2) * lens;
        };
    return () => thick;
}

function makeCracks(ground: boolean, w: number, half: number, seed: number): [number, number][] {
    const cracks: [number, number][] = [];
    const rng = makeRandom(seed ^ 0x9e3779b9);
    const count = ground ? Math.floor(w / 6) : 0;
    for (let i = 0; i < count; i++) cracks.push([mix(-half + 1, half - 1, rng()), 1.3 + rng() * 3.2]);
    return cracks;
}

// Bandes de pierre et fissures sur la face d'une plateforme au sol, appliquées à z dans l'ordre d'origine.
function groundRelief(z: number, x: number, y: number, seed: number, cracks: [number, number][]): number {
    const bf = -y / 1.3 + 0.55 * noise1(x * 0.3, seed + 5);
    const fr = bf - Math.floor(bf);
    let out = z + 0.15 * (smooth(0, 0.78, fr) - smooth(0.78, 1, fr)) * smooth(0.4, 1.4, -y);
    for (const [cx, len] of cracks)
        out -= 0.3 * Math.exp(-(((x - cx) / 0.17) ** 2)) * smooth(0.5, 1.3, -y) * (1 - smooth(len * 0.6, len, -y));
    return out;
}

function zFn(S: PlatformShape): (x: number, y: number) => number {
    const { half, ground, thin, plank, seed, depthAt, dripAt, cracks } = S;
    const amp = ground ? 1 : thin ? 0.35 : 0.1;
    const edgeW = thin || plank ? 0.9 : 1.0;
    const edgeR = thin || plank ? 0.45 : 0.7;
    const faceW = ground ? 1.5 : thin ? 1.45 : 1.3;
    const faceR = ground ? 0.82 : 0.5;
    return (x, y) => {
        const D = depthAt(x);
        const s = clamp(-y / D);
        let z = FACE_Z;
        z += (fbm2(x * 0.9 + 11, y * 0.9, seed, 3) - 0.5) * 0.46 * amp;
        if (ground) z = groundRelief(z, x, y, seed, cracks);
        if (!plank) {
            const d = dripAt(x);
            z += (thin ? 0.2 : 0.3) * (1 - smooth(0.2 * d, d, -y)) * (0.55 + 0.45 * smooth(0, 0.12, -y));
        } else z += 0.04 * (1 - smooth(0, 0.12, -y));
        const e = Math.min(x + half, half - x);
        z -= edgeW * Math.pow(1 - smooth(0, edgeR, e), 2);
        z -= faceW * Math.pow(smooth(faceR, 1, s), 1.5);
        return Math.max(0.25, z);
    };
}

function thicknessOf(platform: ScenePlatform, plank: boolean, thin: boolean): number {
    if (plank) return clamp(platform.h ?? 0.6, 0.3, 1);
    if (thin) return clamp(platform.h ?? 0.38, 0.2, 0.8);
    return GROUND_DEPTH;
}

// Pure: geometry (array of chunk geometries, in platform-local coordinates) for one platform. Deterministic from platform id, size, kind and theme.
export function buildPlatformGeometries(platform: ScenePlatform, themeId = 'jardins'): THREE.BufferGeometry[] {
    const st = styleFor(themeId);
    const theme = st.theme;
    const w = platform.w;
    const half = w / 2;
    const kind = platform.kind ?? 'ground';
    const ground = kind === 'ground' || kind === 'wall';
    const plank = kind === 'plank';
    const thin = kind === 'ledge';
    const rag = theme === 'galerie' ? 0.2 : 1;
    const seed = hashString(`${platform.id ?? 'p'}|${w.toFixed(2)}|${kind}|${theme}`);
    const thick = thicknessOf(platform, plank, thin);
    const depthAt = depthFn(ground, thin, w, half, rag, seed, thick);
    const dripBase = st.drip * (thin ? 0.55 : 1);
    const dripAt = (x: number): number =>
        dripBase * (0.55 + 0.9 * fbm2(x * 1.35 + 4, 9.2, seed + 7, 2) + 0.25 * Math.abs(Math.sin(x * 2.3 + seed)));
    const cracks = makeCracks(ground, w, half, seed);
    const zAt = zFn({ half, ground, thin, plank, seed, depthAt, dripAt, cracks });
    const P: PlatformParams = {
        w,
        st,
        theme,
        kind,
        seed,
        depthAt,
        zAt,
        dripAt,
        rows: ground ? 20 : thin ? 8 : 5,
        power: ground ? 1.7 : 1,
        thin,
        plank,
        thick,
    };
    const chunks = Math.max(1, Math.ceil(w / (ground ? CHUNK_WIDTH : 40)));
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i < chunks; i++) {
        const geometry = massChunk(P, -half + (w * i) / chunks, -half + (w * (i + 1)) / chunks, i).build();
        geometry.userData = { width: w, kind, chunk: i, offsetX: 0 };
        out.push(geometry);
    }
    return out;
}
