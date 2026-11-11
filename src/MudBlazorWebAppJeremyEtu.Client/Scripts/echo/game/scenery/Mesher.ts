import * as THREE from 'three/webgpu';
import type {
    GeoColor,
    GeoOptions,
    GridFill,
    GridVertex,
    LeafOptions,
    SphereOptions,
    TubeOptions,
    Vec3,
} from './Types.ts';
import { mix, noise2, TAU } from './MathUtil.ts';
import { _c, _leafC } from './Color.ts';
import { required } from '../../../shared/required.ts';

function posAt(pos: number[], k: number): number {
    return required(pos[k], 'pos[k]');
}

function radiusAt(radii: number | number[] | ((t: number) => number), i: number, t: number): number {
    return typeof radii === 'function' ? radii(t) : typeof radii === 'number' ? radii : required(radii[i], 'radii[i]');
}

// Accumulates vertices for one merged BufferGeometry. Attributes: position, normal, color (rgb or rgba), uv, aFx = (sway weight, glow, phase).
export class Mesher {
    lit: boolean;
    alpha: boolean;
    swayAdd = 0;
    phaseAdd = 0;
    pos: number[] = [];
    nor: number[] = [];
    col: number[] = [];
    uv: number[] = [];
    fx: number[] = [];
    idx: number[] = [];
    n = 0;
    constructor({ lit = true, alpha = false }: { lit?: boolean; alpha?: boolean } = {}) {
        this.lit = lit;
        this.alpha = alpha;
    }
    vert(
        x: number,
        y: number,
        z: number,
        nx: number,
        ny: number,
        nz: number,
        c: THREE.Color,
        u = 0,
        v = 0,
        sway = 0,
        glow = 0,
        phase = 0,
        a = 1
    ) {
        this.pos.push(x, y, z);
        this.nor.push(nx, ny, nz);
        this.col.push(c.r, c.g, c.b);
        if (this.alpha) this.col.push(a);
        this.uv.push(u, v);
        this.fx.push(sway + this.swayAdd, glow, phase + this.phaseAdd);
        return this.n++;
    }
    tri(a: number, b: number, c: number) {
        this.idx.push(a, b, c);
    }
    quad(a: number, b: number, c: number, d: number) {
        this.idx.push(a, b, c, a, c, d);
    }
    append(other: Mesher) {
        const offset = this.n;
        for (const key of ['pos', 'nor', 'col', 'uv', 'fx'] as const)
            for (const value of other[key]) this[key].push(value);
        for (const value of other.idx) this.idx.push(value + offset);
        this.n += other.n;
        return this;
    }
    // Smooth vertex normals from the triangles (used for the displaced terrain grid).
    smoothNormals() {
        const n = new Float64Array(this.pos.length);
        const p = this.pos;
        for (let i = 0; i < this.idx.length; i += 3) {
            const a = required(this.idx[i], 'idx[i]') * 3;
            const b = required(this.idx[i + 1], 'idx[i + 1]') * 3;
            const c = required(this.idx[i + 2], 'idx[i + 2]') * 3;
            const ux = posAt(p, b) - posAt(p, a);
            const uy = posAt(p, b + 1) - posAt(p, a + 1);
            const uz = posAt(p, b + 2) - posAt(p, a + 2);
            const vx = posAt(p, c) - posAt(p, a);
            const vy = posAt(p, c + 1) - posAt(p, a + 1);
            const vz = posAt(p, c + 2) - posAt(p, a + 2);
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            for (const k of [a, b, c]) {
                n[k] = required(n[k], 'n[k]') + nx;
                n[k + 1] = required(n[k + 1], 'n[k + 1]') + ny;
                n[k + 2] = required(n[k + 2], 'n[k + 2]') + nz;
            }
        }
        for (let i = 0; i < n.length; i += 3) {
            const sx = required(n[i], 'n[i]');
            const sy = required(n[i + 1], 'n[i + 1]');
            const sz = required(n[i + 2], 'n[i + 2]');
            const l = Math.hypot(sx, sy, sz) || 1;
            this.nor[i] = sx / l;
            this.nor[i + 1] = sy / l;
            this.nor[i + 2] = sz / l;
        }
        return this;
    }
    // Regular grid surface. fill(i, j, u, v, g) writes x, y, z, c (Color) and optionally a, nx, ny, nz, sway, glow, phase, tu, tv into g.
    grid(nu: number, nv: number, fill: GridFill, flip = false): number {
        const base = this.n;
        const g: GridVertex = {
            x: 0,
            y: 0,
            z: 0,
            nx: 0,
            ny: 0,
            nz: 1,
            c: _c,
            a: 1,
            sway: 0,
            glow: 0,
            phase: 0,
            tu: 0,
            tv: 0,
        };
        for (let j = 0; j <= nv; j++)
            for (let i = 0; i <= nu; i++) {
                g.nx = 0;
                g.ny = 0;
                g.nz = 1;
                g.a = 1;
                g.sway = 0;
                g.glow = 0;
                g.phase = 0;
                g.tu = i / nu;
                g.tv = j / nv;
                fill(i, j, i / nu, j / nv, g);
                this.vert(g.x, g.y, g.z, g.nx, g.ny, g.nz, g.c, g.tu, g.tv, g.sway, g.glow, g.phase, g.a);
            }
        for (let j = 0; j < nv; j++)
            for (let i = 0; i < nu; i++) {
                const a = base + j * (nu + 1) + i;
                const b = a + 1;
                const c = b + nu + 1;
                const d = a + nu + 1;
                if (flip) this.quad(a, d, c, b);
                else this.quad(a, b, c, d);
            }
        return base;
    }
    // Tapered tube along a polyline of [x, y, z]; radii is an array or a function of t.
    tube(points: Vec3[], radii: number | number[] | ((t: number) => number), o: TubeOptions) {
        const sides = o.sides ?? 8;
        const count = points.length;
        const base = this.n;
        const T = new THREE.Vector3();
        const n1 = new THREE.Vector3();
        const n2 = new THREE.Vector3();
        const Z = new THREE.Vector3(0, 0, 1);
        for (let i = 0; i < count; i++) {
            const a = required(points[Math.max(0, i - 1)], 'points[i - 1]');
            const b = required(points[Math.min(count - 1, i + 1)], 'points[i + 1]');
            const p = required(points[i], 'points[i]');
            T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
            n1.crossVectors(T, Z);
            if (n1.lengthSq() < 1e-4) n1.set(1, 0, 0);
            n1.normalize();
            n2.crossVectors(T, n1);
            const t = i / (count - 1);
            const r = radiusAt(radii, i, t);
            for (let j = 0; j <= sides; j++) {
                const ang = (j / sides) * TAU;
                const cs = Math.cos(ang);
                const sn = Math.sin(ang);
                const bump = o.bump ? o.bump(ang, t) : 1;
                const dx = n1.x * cs + n2.x * sn;
                const dy = n1.y * cs + n2.y * sn;
                const dz = n1.z * cs + n2.z * sn;
                const c = typeof o.color === 'function' ? o.color(t, ang, dx, dy, dz, p) : o.color;
                this.vert(
                    p[0] + dx * r * bump,
                    p[1] + dy * r * bump,
                    p[2] + dz * r * bump,
                    dx,
                    dy,
                    dz,
                    c,
                    (j / sides) * (o.uRepeat ?? 1),
                    t * (o.vRepeat ?? 1),
                    o.sway ? o.sway(t) : 0,
                    o.glow ?? 0,
                    o.phase ?? 0
                );
            }
        }
        for (let i = 0; i < count - 1; i++)
            for (let j = 0; j < sides; j++) {
                const a = base + i * (sides + 1) + j;
                this.quad(a, a + 1, a + sides + 2, a + sides + 1);
            }
    }
    // Low-poly (optionally noisy) ellipsoid.
    sphere(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, o: SphereOptions) {
        const seg = o.seg ?? 8;
        const rings = o.rings ?? 5;
        const base = this.n;
        const seed = o.seed ?? 0;
        for (let k = 0; k <= rings; k++) {
            const phi = (k / rings) * Math.PI;
            const sp = Math.sin(phi);
            const cp = Math.cos(phi);
            for (let j = 0; j <= seg; j++) {
                const th = (j / seg) * TAU;
                const ux = sp * Math.cos(th);
                const uy = cp;
                const uz = sp * Math.sin(th);
                const k2 = o.noise
                    ? 1 + o.noise * (noise2(ux * 1.7 + uz * 2.3 + seed, uy * 1.9 + uz * 1.1 - seed, seed) - 0.5) * 2
                    : 1;
                const px = cx + ux * rx * k2;
                const py = cy + uy * ry * k2;
                const pz = cz + uz * rz * k2;
                let nx = ux / rx;
                let ny = uy / ry;
                let nz = uz / rz;
                const l = Math.hypot(nx, ny, nz) || 1;
                nx /= l;
                ny /= l;
                nz /= l;
                const c = typeof o.color === 'function' ? o.color(ux, uy, uz, px, py, pz) : o.color;
                this.vert(px, py, pz, nx, ny, nz, c, j / seg, k / rings, o.sway ?? 0, o.glow ?? 0, o.phase ?? 0);
            }
        }
        for (let k = 0; k < rings; k++)
            for (let j = 0; j < seg; j++) {
                const a = base + k * (seg + 1) + j;
                this.quad(a, a + 1, a + seg + 2, a + seg + 1);
            }
    }
    // Alpha-tested leaf card from the atlas: bent quad strip whose lighting normal can be smoothed outward from a cluster.
    leaf(
        p: Vec3,
        up: Vec3,
        side: Vec3,
        len: number,
        wid: number,
        cell: number,
        color: THREE.Color,
        nrm: Vec3,
        o: LeafOptions = {}
    ) {
        const segs = o.segs ?? 1;
        const bend = o.bend ?? 0;
        const base = this.n;
        const gx = side[1] * up[2] - side[2] * up[1];
        const gy = side[2] * up[0] - side[0] * up[2];
        const gz = side[0] * up[1] - side[1] * up[0];
        const flip = gx * nrm[0] + gy * nrm[1] + gz * nrm[2] < 0;
        const u0 = (cell & 1) * 0.5 + 0.004;
        const v0 = (cell >> 1) * 0.5 + 0.004;
        const dark = o.dark ?? 0.62;
        for (let s = 0; s <= segs; s++) {
            const f = s / segs;
            const cx = p[0] + up[0] * len * f + nrm[0] * bend * f * f * len;
            const cy = p[1] + up[1] * len * f + nrm[1] * bend * f * f * len;
            const cz = p[2] + up[2] * len * f + nrm[2] * bend * f * f * len;
            const k = mix(dark, 1, f);
            _leafC.r = color.r * k;
            _leafC.g = color.g * k;
            _leafC.b = color.b * k;
            const sway = (o.sway ?? 0) * (0.35 + 0.65 * f);
            const hw = wid / 2;
            this.vert(
                cx - side[0] * hw,
                cy - side[1] * hw,
                cz - side[2] * hw,
                nrm[0],
                nrm[1],
                nrm[2],
                _leafC,
                u0,
                v0 + f * 0.492,
                sway,
                o.glow ?? 0,
                o.phase ?? 0
            );
            this.vert(
                cx + side[0] * hw,
                cy + side[1] * hw,
                cz + side[2] * hw,
                nrm[0],
                nrm[1],
                nrm[2],
                _leafC,
                u0 + 0.492,
                v0 + f * 0.492,
                sway,
                o.glow ?? 0,
                o.phase ?? 0
            );
        }
        for (let s = 0; s < segs; s++) {
            const a = base + s * 2;
            if (flip) this.quad(a, a + 2, a + 3, a + 1);
            else this.quad(a, a + 1, a + 3, a + 2);
        }
    }
    // Any three.js geometry, baked with a transform and a colour function (x, y, z, nx, ny, nz) -> Color.
    geo(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, color: GeoColor, o: GeoOptions = {}) {
        const pos = required(geometry.attributes['position'], 'position attribute');
        const nor = required(geometry.attributes['normal'], 'normal attribute');
        const uv = geometry.attributes['uv'];
        const base = this.n;
        const v = new THREE.Vector3();
        const nv = new THREE.Vector3();
        const nm = new THREE.Matrix3().getNormalMatrix(matrix);
        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
            nv.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
            const c = typeof color === 'function' ? color(v.x, v.y, v.z, nv.x, nv.y, nv.z, i) : color;
            this.vert(
                v.x,
                v.y,
                v.z,
                nv.x,
                nv.y,
                nv.z,
                c,
                uv ? uv.getX(i) * (o.uvScale ?? 1) : 0,
                uv ? uv.getY(i) * (o.uvScale ?? 1) : 0,
                typeof o.sway === 'function' ? o.sway(v.y) : (o.sway ?? 0),
                o.glow ?? 0,
                o.phase ?? 0
            );
        }
        if (geometry.index) for (let i = 0; i < geometry.index.count; i++) this.idx.push(base + geometry.index.getX(i));
        else for (let i = 0; i < pos.count; i++) this.idx.push(base + i);
    }
    build() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        if (this.lit) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.col, this.alpha ? 4 : 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geometry.setAttribute('aFx', new THREE.Float32BufferAttribute(this.fx, 3));
        geometry.setIndex(
            new THREE.BufferAttribute(this.n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1)
        );
        geometry.computeBoundingSphere();
        geometry.computeBoundingBox();
        return geometry;
    }
}
