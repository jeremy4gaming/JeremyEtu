import * as THREE from 'three/webgpu';
import type { WorldPalette } from '../Art.ts';
import { Mesher } from './Mesher.ts';
import type { Materials } from './Materials.ts';
import type { FixedData, Layer, MoteData, MoteEntry, MotesOptions, RampStop } from './Types.ts';
import { makeRandom, TAU } from './MathUtil.ts';
import { _c, col, rampA } from './Color.ts';

export class Kit {
    theme: string;
    pal: WorldPalette;
    mats: Materials;
    layers: Layer[] = [];
    geometries: THREE.BufferGeometry[] = [];
    motes: MoteEntry[] = [];
    ticks: ((t: number, calm: boolean) => void)[] = [];
    extras: THREE.Object3D[] = [];
    mist: THREE.Color;
    constructor(theme: string, palette: WorldPalette, mats: Materials) {
        this.theme = theme;
        this.pal = palette;
        this.mats = mats;
        this.mist = col(palette.mist);
    }
    // parallax: horizontal factor (lead applies it to object.x); py: vertical factor handled in update(); period: repeat length (0 = screen-following layer)
    layer(name: string, parallax: number, py: number, period = 0): Layer {
        const layer: Layer = {
            name,
            parallax,
            py,
            period,
            object: new THREE.Group(),
            inner: new THREE.Group(),
            follow: [],
            groups: [],
        };
        layer.inner.userData['anchor'] = 'world';
        layer.groups.push(layer.inner);
        layer.object.name = `scenery-${name}`;
        layer.object.add(layer.inner);
        this.layers.push(layer);
        return layer;
    }
    // Extra group of a periodic layer pinned to the 'top' or 'bottom' edge of the screen (framing foliage).
    anchor(layer: Layer, where: string) {
        const group = new THREE.Group();
        group.userData['anchor'] = where;
        layer.object.add(group);
        layer.groups.push(group);
        return group;
    }
    geometry(mesher: Mesher) {
        const geometry = mesher.build();
        this.geometries.push(geometry);
        return geometry;
    }
    periodic(
        layer: Layer,
        mesher: Mesher,
        material: THREE.Material,
        z: number,
        order = 0,
        group: THREE.Group = layer.inner
    ) {
        const geometry = this.geometry(mesher);
        for (const i of [-1, 0, 1]) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(i * layer.period, 0, z);
            mesh.renderOrder = order;
            group.add(mesh);
        }
    }
    // Follows the camera: userData { fit, sx, sy, dx, dy, followY }.
    fixed(layer: Layer, mesher: Mesher, material: THREE.Material, z: number, data: FixedData = {}) {
        const mesh = new THREE.Mesh(this.geometry(mesher), material);
        mesh.position.z = z;
        mesh.frustumCulled = false;
        mesh.renderOrder = data.order ?? 0;
        Object.assign(mesh.userData, { followY: true }, data);
        layer.object.add(mesh);
        layer.follow.push(mesh);
        return mesh;
    }
    tint(color: THREE.Color, k: number, to: THREE.Color = this.mist) {
        return color.clone().lerp(to, k);
    }
    // Vertical gradient quad of unit size (scaled to the viewport by update): stops are [v, Color, alpha?].
    gradientQuad(
        layer: Layer,
        stops: RampStop[],
        z: number,
        material: THREE.Material = this.mats.flat,
        alpha = false,
        data: FixedData = {}
    ) {
        const b = new Mesher({ lit: false, alpha });
        b.grid(1, 18, (_i, _j, u, v, g) => {
            g.x = u - 0.5;
            g.y = v - 0.5;
            g.z = 0;
            g.a = rampA(_c, stops, v);
            g.c = _c;
        });
        return this.fixed(layer, b, material, z, { fit: true, ...data });
    }
    // Soft round glow: stops are [radius 0..1, Color, alpha].
    radial(
        layer: Layer,
        z: number,
        radius: number,
        stops: RampStop[],
        data: FixedData,
        material: THREE.Material = this.mats.glow,
        rx = 1,
        ry = 1
    ) {
        const b = new Mesher({ lit: false, alpha: true });
        b.grid(28, 10, (_i, _j, u, v, g) => {
            const a = u * TAU;
            g.x = Math.cos(a) * v * radius * rx;
            g.y = Math.sin(a) * v * radius * ry;
            g.z = 0;
            g.a = rampA(_c, stops, v);
            g.c = _c;
        });
        return this.fixed(layer, b, material, z, data);
    }
}
export function motes(K: Kit, count: number, o: MotesOptions) {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), K.mats.dots, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = o.order ?? 5;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const rng = makeRandom(o.seed ?? 11);
    const data: MoteData[] = [];
    const color = col(o.color);
    for (let i = 0; i < count; i++) {
        data.push({
            fx: rng(),
            fy: rng(),
            vx: (rng() - 0.3) * o.drift,
            vy: (rng() - 0.35) * o.rise,
            size: o.size * (0.5 + rng()),
            phase: rng() * TAU,
        });
        _c.copy(color).multiplyScalar(0.5 + rng() * 0.8);
        mesh.setColorAt(i, _c);
    }
    mesh.position.z = o.z;
    K.motes.push({ mesh, data, count, parallax: o.parallax ?? 0.75, py: o.py ?? 0.5, spread: o.spread ?? 1.25 });
    return mesh;
}
