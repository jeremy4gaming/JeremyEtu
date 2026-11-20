// L'eau du Bois des Sources : rivière, bassin, lac et le large. Chaque étendue a son courant (la rivière coule, le
// bassin s'éloigne de la chute, le lac est presque calme) ; matières en TSL dans WaterMaterials.ts (reflet du ciel,
// réfraction du fond, absorption selon l'épaisseur, écume des rives d'après une texture de distance au rivage
// calculée au chargement). La cascade : rideau animé, ruisseau qui l'alimente sur le plateau, bruine et brume au pied.

import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { Decor, Solid, Water } from './Room.ts';
import { createSplashes, type Splashes } from './Splash.ts';
import { spriteCloud, type SpriteCloud } from './Sprites.ts';
import type { SimEvent, State } from './Types.ts';
import { fallMaterial, surfaceMaterial, type SurfaceOptions } from './WaterMaterials.ts';

/** La zone couverte par la carte de l'eau : les eaux du parcours, plus une marge d'eau libre. */
export interface FieldRect {
    x: number;
    z: number;
    w: number;
    d: number;
}

/**
 * Carte de l'eau du parcours (2 texels par case) : en rouge, la distance au rivage le plus proche (0 au bord, 1 à
 * 4 cases) ; en vert et bleu, le courant (cases/s, centré sur 0,5) ; en alpha, la force des vagues. Le bord de la
 * carte est de l'eau libre : au-delà, la surface continue telle quelle jusqu'à la rive lointaine.
 */
function waterField(waters: readonly Water[], solids: readonly Solid[], decor: readonly Decor[], surface: number) {
    const margin = 6;
    const x0 = Math.min(...waters.map((w) => w.x)) - margin;
    const z0 = Math.min(...waters.map((w) => w.z)) - margin;
    const rect: FieldRect = {
        x: x0,
        z: z0,
        w: Math.max(...waters.map((w) => w.x + w.w)) + margin - x0,
        d: Math.max(...waters.map((w) => w.z + w.d)) + margin - z0,
    };
    const nx = Math.min(512, Math.round(rect.w * 2));
    const nz = Math.min(512, Math.round(rect.d * 2));
    const data = new Uint8Array(nx * nz * 4);
    // Ce qui perce la surface : les boîtes qui passent par la hauteur de l'eau.
    const piercing = solids.filter((b) => b.y < surface + 0.4 && b.y + b.h > surface - 0.4);
    const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let j = 0; j < nz; j += 1)
        for (let i = 0; i < nx; i += 1) {
            const x = rect.x + ((i + 0.5) / nx) * rect.w;
            const z = rect.z + ((j + 0.5) / nz) * rect.d;
            let best = 4;
            for (const b of piercing) {
                const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
                const dz = Math.max(b.z - z, 0, z - (b.z + b.d));
                best = Math.min(best, Math.hypot(dx, dz));
            }
            const w = waters.find((v) => x > v.x && x < v.x + v.w && z > v.z && z < v.z + v.d);
            const c = w ? currentOf(w, decor) : OPEN_WATER;
            data.set(
                [byte(best / 4), byte(c.flow[0] / 4 + 0.5), byte(c.flow[1] / 4 + 0.5), byte(c.chop / 2)],
                (j * nx + i) * 4
            );
        }
    const texture = new THREE.DataTexture(data, nx, nz);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return { texture, rect };
}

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
    /** Avec Brin (état, position, événements) : gerbe quand il tombe à l'eau, rides sous ses pas (Splash.ts). */
    update(time: number, state?: State, pose?: { x: number; y: number; z: number }, events?: readonly SimEvent[]): void;
    dispose(): void;
}

/** Courant et force des vagues d'une étendue : rivière (en travers du chemin), bassin de la cascade, lac. */
const OPEN_WATER: { flow: [number, number]; chop: number } = { flow: [0.04, 0.02], chop: 0.6 };

function currentOf(w: Water, decor: readonly Decor[]): { flow: [number, number]; chop: number } {
    const fall = decor.find(
        (d) => d.type === 'waterfall' && d.x > w.x && d.x < w.x + w.w + 1 && d.z > w.z && d.z < w.z + w.d
    );
    if (fall) return { flow: [-0.45, 0], chop: 1.3 }; // l'eau s'éloigne de la chute, agitée
    if (w.d > w.w * 2) return { flow: [0, 0.35], chop: 1 };
    return { flow: [0.04, 0.02], chop: 0.7 };
}

export function createWater(
    scene: THREE.Scene,
    waters: readonly Water[],
    solids: readonly Solid[],
    decor: readonly Decor[]
): WaterView {
    const time = uniform(0);
    const group = new THREE.Group();
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];
    const clouds: SpriteCloud[] = [];
    const puff = softDot();
    textures.push(puff);
    let splashes: Splashes | null = null;
    const surface = (shore: THREE.Texture, current: Omit<SurfaceOptions, 'shore'>) => {
        const m = surfaceMaterial(time, { shore, ...current });
        materials.push(m);
        return m;
    };
    // Une seule surface d'eau pour tout le niveau, jusqu'à la rive lointaine (pas de jonction entre étendues) ; la
    // carte de l'eau y place les rives, les courants et la force des vagues.
    if (waters.length) {
        const level = Math.min(...waters.map((w) => w.y + w.h));
        const field = waterField(waters, solids, decor, level);
        textures.push(field.texture);
        splashes = createSplashes(waters, level, puff);
        group.add(splashes.object);
        const sea = new THREE.Mesh(
            new THREE.PlaneGeometry(1400, 1400),
            surface(field.texture, { rect: field.rect, ripples: splashes.ripples })
        );
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(field.rect.x + field.rect.w / 2, level, field.rect.z + field.rect.d / 2);
        sea.renderOrder = 1;
        sea.userData['noAO'] = true;
        group.add(sea);
    }

    // Cascades : rideau, ruisseau sur le plateau, bruine et brume au pied.
    const falls: { mist: SpriteCloud; haze: SpriteCloud; d: Decor; width: number; seed: number[] }[] = [];
    for (const d of decor.filter((x) => x.type === 'waterfall')) {
        const width = d.w ?? 6;
        const height = d.h ?? 10;
        const fall = fallMaterial(time);
        materials.push(fall);
        // Le rideau se bombe un peu vers l'avant en tombant.
        const g = new THREE.PlaneGeometry(width, height, 12, 24);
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
        // Le ruisseau qui l'alimente : un ruban sinueux qui coule vers la chute ; l'écume borde ses deux rives.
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
            surface(banks, { flow: [-1.4, 0], chop: 1.2 })
        );
        stream.userData['noAO'] = true;
        group.add(stream);
        // Bruine (gouttes qui jaillissent du pied et retombent) et brume (volutes lentes qui montent et se dissipent).
        const mist = spriteCloud(260, { color: '#eef8f6', size: 0.4, map: puff, opacity: 0.55 });
        const haze = spriteCloud(40, { color: '#e6f3f1', size: 3.2, map: puff, opacity: 0.16 });
        clouds.push(mist, haze);
        group.add(mist.object, haze.object);
        falls.push({ mist, haze, d, width, seed: Array.from({ length: 260 }, () => Math.random()) });
    }
    scene.add(group);

    return {
        update(t, state, pose, events) {
            time.value = t;
            for (const f of falls) animateFall(f, t);
            if (state && pose && events) splashes?.update(t, state, pose.x, pose.y, pose.z, events);
        },
        dispose() {
            scene.remove(group);
            splashes?.dispose();
            group.traverse((o) => {
                if (o instanceof THREE.Mesh) o.geometry.dispose();
            });
            materials.forEach((m) => m.dispose());
            clouds.forEach((c) => c.dispose());
            textures.forEach((x) => x.dispose());
        },
    };
}

/** Bruine et brume au pied d'une cascade. */
function animateFall(
    f: { mist: SpriteCloud; haze: SpriteCloud; d: Decor; width: number; seed: number[] },
    t: number
): void {
    const { d, width, seed } = f;
    const x = d.x - 0.4;
    const pos = f.mist.positions;
    for (let i = 0; i < seed.length; i += 1) {
        const s = seed[i]!;
        const life = (t * 0.7 + s * 7) % 1;
        pos[i * 3] = x - life * (1.2 + s * 2.8);
        pos[i * 3 + 1] = d.y + Math.sin(life * Math.PI) * (0.8 + s * 1.8);
        pos[i * 3 + 2] = d.z + (s - 0.5) * width + Math.sin(s * 40 + t) * 0.3;
    }
    f.mist.touch();
    const haze = f.haze.positions;
    for (let i = 0; i < haze.length / 3; i += 1) {
        const s = seed[i]!;
        const life = (t * 0.08 + s * 3) % 1;
        haze[i * 3] = x - 0.5 - life * 3 - s * 1.5;
        haze[i * 3 + 1] = d.y + 0.4 + life * 4;
        haze[i * 3 + 2] = d.z + (s - 0.5) * width * 1.2 + Math.sin(t * 0.3 + s * 9) * 0.6;
    }
    f.haze.touch();
}
