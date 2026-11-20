// L'eau du Bois des Sources : rivière, bassin et lac. Une surface animée (petites vagues croisées), turquoise clair
// près des rives et plus profonde au large, qui reflète le ciel en incidence rasante, avec des éclats de soleil et une
// écume qui borde chaque rive, chaque pierre et chaque nénuphar (texture de distance au rivage, calculée au
// chargement). Et la cascade : un rideau d'eau qui défile, de l'écume et de la bruine à son pied, le ruisseau qui
// l'alimente sur le plateau.

import * as THREE from 'three';
import type { Decor, Solid, Water } from './Room.ts';
import { SKY, SUN_DIRECTION } from './Sky.ts';

/** Distance (cases) de chaque point de la surface au rivage le plus proche, dans une texture (0 au bord, 1 à 4 cases). */
function shoreTexture(w: Water, solids: readonly Solid[], surface: number): THREE.DataTexture {
    const res = 2; // texels par case
    const nx = Math.max(4, Math.min(256, Math.round(w.w * res)));
    const nz = Math.max(4, Math.min(256, Math.round(w.d * res)));
    const data = new Uint8Array(nx * nz * 4);
    // Ce qui perce la surface : les boîtes qui passent par la hauteur de l'eau, et qui touchent l'étendue.
    const piercing = solids.filter(
        (b) =>
            b.y < surface + 0.4 &&
            b.y + b.h > surface - 0.4 &&
            b.x < w.x + w.w + 4 &&
            b.x + b.w > w.x - 4 &&
            b.z < w.z + w.d + 4 &&
            b.z + b.d > w.z - 4
    );
    for (let j = 0; j < nz; j += 1)
        for (let i = 0; i < nx; i += 1) {
            const x = w.x + ((i + 0.5) / nx) * w.w;
            const z = w.z + ((j + 0.5) / nz) * w.d;
            let best = 4;
            for (const b of piercing) {
                const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
                const dz = Math.max(b.z - z, 0, z - (b.z + b.d));
                best = Math.min(best, Math.hypot(dx, dz));
            }
            const v = Math.round((best / 4) * 255);
            data.set([v, v, v, 255], (j * nx + i) * 4);
        }
    const texture = new THREE.DataTexture(data, nx, nz);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

const WATER_VERTEX = `
    varying vec2 vUv;
    varying vec3 vWorld;
    #include <fog_pars_vertex>
    void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }`;

const WATER_FRAGMENT = `
    uniform float uTime;
    uniform sampler2D uShore;
    uniform vec3 uShallow;
    uniform vec3 uDeep;
    uniform vec3 uSky;
    uniform vec3 uSun;
    varying vec2 vUv;
    varying vec3 vWorld;
    #include <fog_pars_fragment>
    float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), u.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), u.x), u.y);
    }
    void main() {
        vec2 p = vWorld.xz;
        // Petites vagues croisées : la pente de la surface.
        float t = uTime;
        vec2 slope = vec2(
            cos(p.x * 0.9 + t * 1.3) * 0.5 + cos((p.x + p.y) * 1.7 - t * 1.9) * 0.3 + (vnoise(p * 1.3 + t * 0.4) - 0.5),
            cos(p.y * 1.1 - t * 1.1) * 0.5 + cos((p.x - p.y) * 1.5 + t * 1.6) * 0.3 + (vnoise(p * 1.3 - t * 0.35) - 0.5)
        ) * 0.11;
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 view = normalize(cameraPosition - vWorld);
        float shore = texture2D(uShore, vUv).r;
        // Couleur : clair près des rives, profond au large.
        vec3 col = mix(uShallow, uDeep, smoothstep(0.05, 0.8, shore));
        // Reflet du ciel en incidence rasante (Fresnel).
        float fres = pow(1.0 - max(dot(n, view), 0.0), 4.0);
        col = mix(col, uSky, fres * 0.65);
        // Éclats du soleil.
        vec3 h = normalize(uSun + view);
        col += vec3(1.0, 0.95, 0.8) * pow(max(dot(n, h), 0.0), 260.0) * 1.4;
        // Écume le long des rives, qui frémit.
        float edge = 1.0 - smoothstep(0.0, 0.12, shore + (vnoise(p * 2.5 + t * 0.6) - 0.5) * 0.05);
        float lace = smoothstep(0.55, 0.75, vnoise(p * 3.0 - t * 0.5)) * (1.0 - smoothstep(0.08, 0.25, shore));
        col = mix(col, vec3(0.9, 0.95, 0.93), clamp(edge * 0.55 + lace * 0.3, 0.0, 1.0));
        gl_FragColor = vec4(col, 0.93);
        #include <fog_fragment>
    }`;

const FALL_FRAGMENT = `
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vWorld;
    #include <fog_pars_fragment>
    float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), u.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), u.x), u.y);
    }
    void main() {
        // Des filets d'eau qui descendent vite, plus blancs vers le pied.
        float streak = vnoise(vec2(vUv.x * 26.0, vUv.y * 3.0 + uTime * 3.2));
        streak = smoothstep(0.35, 0.9, streak);
        vec3 col = mix(vec3(0.45, 0.78, 0.8), vec3(0.95, 0.99, 1.0), streak * 0.8 + (1.0 - vUv.y) * 0.35);
        float alpha = 0.72 + streak * 0.25;
        alpha *= smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
        gl_FragColor = vec4(col, alpha);
        #include <fog_fragment>
    }`;

/** Un point doux (bruine). */
function softDot(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
}

/** Ruban d'eau de `length` cases vers +x depuis (x0, y, z0), qui serpente et s'élargit par endroits. */
function streamRibbon(x0: number, y: number, z0: number, length: number, width: number): THREE.BufferGeometry {
    const steps = 40;
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const x = x0 + t * length;
        const zc = z0 + Math.sin(t * 5.2) * 0.9 * t;
        const half = (width / 2) * (0.75 + 0.35 * Math.sin(t * 9 + 1) ** 2) * (1 - t * 0.35);
        positions.push(x, y, zc - half, x, y, zc + half);
        uvs.push(t, 0, t, 1);
        if (i < steps) {
            const a = i * 2;
            index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
}

export interface WaterView {
    update(time: number): void;
    dispose(): void;
}

export function createWater(
    scene: THREE.Scene,
    waters: readonly Water[],
    solids: readonly Solid[],
    decor: readonly Decor[]
): WaterView {
    const time = { value: 0 };
    const group = new THREE.Group();
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];
    const surfaceMaterial = (shore: THREE.Texture) => {
        const material = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.merge([
                THREE.UniformsLib.fog,
                {
                    uTime: time,
                    uShore: { value: shore },
                    uShallow: { value: new THREE.Color('#57c2b6') },
                    uDeep: { value: new THREE.Color('#1c6474') },
                    uSky: { value: SKY.zenith.clone().lerp(SKY.horizon, 0.45) },
                    uSun: { value: SUN_DIRECTION },
                },
            ]),
            vertexShader: WATER_VERTEX,
            fragmentShader: WATER_FRAGMENT,
            transparent: true,
            fog: true,
        });
        material.uniforms['uTime'] = time;
        materials.push(material);
        return material;
    };
    for (const w of waters) {
        const surface = w.y + w.h;
        const shore = shoreTexture(w, solids, surface);
        textures.push(shore);
        const material = surfaceMaterial(shore);
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(w.w, w.d), material);
        plane.rotation.x = -Math.PI / 2;
        plane.position.set(w.x + w.w / 2, surface, w.z + w.d / 2);
        const uv = plane.geometry.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i)); // v vers +z
        plane.renderOrder = 1;
        group.add(plane);
    }

    // Au-delà du niveau, l'eau s'étend jusqu'à l'horizon (un peu plus bas, sous les étendues du parcours).
    if (waters.length) {
        const open = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        open.needsUpdate = true;
        textures.push(open);
        const surface = Math.min(...waters.map((w) => w.y + w.h)) - 0.03;
        const cx = waters.reduce((a, w) => a + w.x + w.w / 2, 0) / waters.length;
        const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), surfaceMaterial(open));
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(cx, surface, 0);
        sea.renderOrder = 0;
        group.add(sea);
    }

    // Cascades : rideau, ruisseau sur le plateau, écume et bruine au pied.
    const puff = softDot();
    textures.push(puff);
    const mists: THREE.Points[] = [];
    for (const d of decor.filter((x) => x.type === 'waterfall')) {
        const width = d.w ?? 6;
        const height = d.h ?? 10;
        const fall = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: time }]),
            vertexShader: WATER_VERTEX,
            fragmentShader: FALL_FRAGMENT,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            fog: true,
        });
        fall.uniforms['uTime'] = time;
        materials.push(fall);
        // Le rideau se bombe un peu vers l'avant en tombant.
        const g = new THREE.PlaneGeometry(width, height, 8, 12);
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i += 1) {
            const t = 0.5 - p.getY(i) / height; // 0 en haut, 1 en bas
            p.setZ(i, Math.sin(t * Math.PI * 0.5) * 0.9);
        }
        g.computeVertexNormals();
        const curtain = new THREE.Mesh(g, fall);
        curtain.userData['noAO'] = true;
        curtain.rotation.y = -Math.PI / 2; // face vers -x
        curtain.position.set(d.x, d.y + height / 2, d.z);
        group.add(curtain);
        // Le ruisseau qui l'alimente, sur le plateau.
        // Le ruisseau : un ruban sinueux de largeur variable ; l'écume borde ses deux rives (rivage selon v).
        const across = new Uint8Array(16 * 4);
        for (let i = 0; i < 16; i += 1) {
            const v = Math.round(Math.sin(((i + 0.5) / 16) * Math.PI) * 140);
            across.set([v, v, v, 255], i * 4);
        }
        const banks = new THREE.DataTexture(across, 1, 16);
        banks.magFilter = banks.minFilter = THREE.LinearFilter;
        banks.needsUpdate = true;
        textures.push(banks);
        const stream = new THREE.Mesh(
            streamRibbon(d.x + 1.3, d.y + height + 0.03, d.z, 16, width * 0.7),
            surfaceMaterial(banks)
        );
        group.add(stream);
        // Bruine : des points clairs qui jaillissent du pied et retombent.
        const count = 220;
        const pos = new Float32Array(count * 3);
        const mist = new THREE.Points(
            new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)),
            new THREE.PointsMaterial({
                color: '#eaf7f5',
                map: puff,
                size: 0.55,
                transparent: true,
                opacity: 0.5,
                depthWrite: false,
            })
        );
        mist.userData = {
            x: d.x - 0.4,
            y: d.y,
            z: d.z,
            width,
            seed: Array.from({ length: count }, () => Math.random()),
        };
        mist.frustumCulled = false;
        mists.push(mist);
        group.add(mist);
    }
    scene.add(group);

    return {
        update(t) {
            time.value = t;
            for (const mist of mists) {
                const { x, y, z, width, seed } = mist.userData as {
                    x: number;
                    y: number;
                    z: number;
                    width: number;
                    seed: number[];
                };
                const pos = mist.geometry.getAttribute('position') as THREE.BufferAttribute;
                for (let i = 0; i < pos.count; i += 1) {
                    const s = seed[i]!;
                    const life = (t * 0.6 + s * 7) % 1;
                    pos.setXYZ(
                        i,
                        x - life * (1.5 + s * 2.5),
                        y + Math.sin(life * Math.PI) * (1.2 + s * 1.5),
                        z + (s - 0.5) * width + Math.sin(s * 40 + t) * 0.3
                    );
                }
                pos.needsUpdate = true;
            }
        },
        dispose() {
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
            });
            materials.forEach((m) => m.dispose());
            mists.forEach((m) => (m.material as THREE.Material).dispose());
            textures.forEach((t) => t.dispose());
        },
    };
}
