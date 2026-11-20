// Végétation et décor du Bois des Sources : arbres feuillus, sapins, buissons, fougères, fleurs, champignons,
// roseaux, rochers, forêt lointaine, l'arbre géant, l'arche de la Source, panneaux et lanternes. Chaque type est
// fusionné en une seule géométrie (peu d'appels de dessin) ; un attribut « souplesse » (0 au pied, 1 en haut) laisse
// le vent balancer feuillages et herbes dans le shader. Tout est original (formes simples, couleurs du guide).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canopy, leafTexture } from './Foliage.ts';
import type { Decor } from './Room.ts';
import { triplanarPbr, type PbrLibrary } from './Pbr.ts';
import { PROP_TYPES } from './Props.ts';
import { noise } from './Terrain.ts';

const hex = (h: string) => new THREE.Color(h);

/** Prépare une pièce : couleurs (dégradé de `low` en bas à `high` en haut, bruité), souplesse, position finale. */
function piece(
    g: THREE.BufferGeometry,
    low: THREE.Color,
    high: THREE.Color,
    sway: number,
    matrix: THREE.Matrix4,
    jitter = 0.15
): THREE.BufferGeometry {
    const geo = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry;
    for (const name of Object.keys(geo.attributes))
        if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const span = Math.max(1e-3, box.max.y - box.min.y);
    const colors: number[] = [];
    const swayA: number[] = [];
    for (let i = 0; i < p.count; i += 1) {
        const t = (p.getY(i) - box.min.y) / span;
        const n = noise(p.getX(i) * 2.3 + 11, p.getZ(i) * 2.3 + p.getY(i)) - 0.5;
        const c = low.clone().lerp(high, Math.min(1, Math.max(0, t + n * jitter * 2)));
        colors.push(c.r, c.g, c.b);
        swayA.push(sway * t);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('sway', new THREE.Float32BufferAttribute(swayA, 1));
    geo.applyMatrix4(matrix);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    return geo;
}

const at = (x: number, y: number, z: number, rot = 0, s = 1, sy = s) =>
    new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
        new THREE.Vector3(s, sy, s)
    );

/** Une boule de feuillage bosselée (icosaèdre déformé). */
function blob(radius: number, seed: number, detail = 1): THREE.BufferGeometry {
    const g = new THREE.IcosahedronGeometry(radius, detail);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i);
        const k = 1 + (noise(v.x * 1.7 + seed, v.y * 1.7 + v.z) - 0.5) * 0.35;
        v.multiplyScalar(k);
        v.y *= 0.85;
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
}

/** Tronc légèrement courbé et évasé au pied. */
function trunk(height: number, radius: number, bend: number): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(radius * 0.65, radius * 1.25, height, 20, 10);
    g.translate(0, height / 2, 0);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const t = p.getY(i) / height;
        p.setX(i, p.getX(i) + Math.sin(t * Math.PI * 0.8) * bend);
        if (t < 0.12) {
            const flare = 1 + (0.12 - t) * 4;
            p.setX(i, p.getX(i) * flare);
            p.setZ(i, p.getZ(i) * flare);
        }
    }
    g.computeVertexNormals();
    return g;
}

const BARK = [hex('#4a3020'), hex('#7a5536')];
const LEAVES = [hex('#2f6a34'), hex('#8cc552')];
const LEAVES_WARM = [hex('#4d7a2a'), hex('#c9d45a')];
const PINE = [hex('#1d4a3a'), hex('#4f8f5a')];

type Bins = Record<'wood' | 'leaf' | 'plant' | 'rock' | 'far' | 'glow' | 'cards', THREE.BufferGeometry[]>;

function tree(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const h = 4.2 * s;
    const bend = (noise(d.x, d.z) - 0.5) * 0.8;
    bins.wood.push(piece(trunk(h, 0.28 * s, bend), BARK[0]!, BARK[1]!, 0.05, at(d.x, d.y, d.z, d.rot)));
    const warm = noise(d.x * 0.1, d.z * 0.1) > 0.62;
    const [low, high] = warm ? LEAVES_WARM : LEAVES;
    const clumps = 4;
    for (let i = 0; i < clumps; i += 1) {
        const a = (d.rot ?? 0) + (i / clumps) * Math.PI * 2;
        const r = i === 0 ? 0 : 1.1 * s;
        const cy = h * (i === 0 ? 1.05 : 0.85) + (i % 2) * 0.4 * s;
        const radius = (i === 0 ? 1.7 : 1.25) * s;
        const x = d.x + Math.cos(a) * r + bend;
        const z = d.z + Math.sin(a) * r;
        // Un cœur sombre (bouche les trous), puis les feuilles.
        bins.leaf.push(
            piece(blob(radius * 0.72, d.x + i, 2), low!.clone().multiplyScalar(0.55), low!, 0.3, at(x, d.y + cy, z))
        );
        bins.cards.push(canopy(x, d.y + cy, z, radius, Math.round(70 * radius), low!, high!, d.x * 13 + i));
    }
}

function pine(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    bins.wood.push(piece(trunk(5.2 * s, 0.2 * s, 0), BARK[0]!, BARK[1]!, 0, at(d.x, d.y, d.z)));
    // Étages de branches : un cœur sombre (bouche les trous) et des cartes d'aiguilles, plus petits vers la cime.
    for (let i = 0; i < 4; i += 1) {
        const r = (1.5 - i * 0.3) * s;
        const y = d.y + 1.5 * s + i * 1.15 * s;
        bins.leaf.push(piece(blob(r * 0.55, d.x + i, 2), PINE[0]!, PINE[0]!, 0.2, at(d.x, y, d.z, 0, 1, 0.6)));
        bins.cards.push(canopy(d.x, y, d.z, r, Math.round(55 * r), PINE[0]!, PINE[1]!, d.z * 11 + i));
    }
}

function bush(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    for (let i = 0; i < 3; i += 1) {
        const a = (d.rot ?? 0) + i * 2.1;
        const radius = 0.55 * s * (1 - i * 0.12);
        const x = d.x + Math.cos(a) * 0.45 * s;
        const y = d.y + 0.35 * s;
        const z = d.z + Math.sin(a) * 0.45 * s;
        bins.leaf.push(piece(blob(radius * 0.5, d.z + i, 2), hex('#1a3f20'), hex('#1f4a26'), 0.2, at(x, y, z)));
        bins.cards.push(canopy(x, y, z, radius, Math.round(110 * radius), hex('#2f6a34'), hex('#8fcf5a'), d.z * 7 + i));
    }
    // Quelques baies rouges : de petits accents.
    if (noise(d.x, d.z * 3) > 0.55)
        for (let i = 0; i < 4; i += 1) {
            const a = (d.rot ?? 0) + i * 1.6;
            const g = new THREE.SphereGeometry(0.07 * s, 6, 4);
            const m = at(d.x + Math.cos(a) * 0.6 * s, d.y + 0.55 * s, d.z + Math.sin(a) * 0.6 * s);
            bins.plant.push(piece(g, hex('#c2203a'), hex('#ff4d5e'), 0.2, m));
        }
}

/** Fougère : des frondes (rubans courbés) en rosette. */
function fern(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    for (let i = 0; i < 7; i += 1) {
        const a = (d.rot ?? 0) + (i / 7) * Math.PI * 2;
        const g = new THREE.PlaneGeometry(0.22 * s, 1.2 * s, 1, 5);
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < p.count; k += 1) {
            const t = (p.getY(k) + 0.6 * s) / (1.2 * s);
            p.setXYZ(k, p.getX(k) * (1 - t * 0.7), t * 0.75 * s, t * t * 0.8 * s); // se courbe vers l'extérieur
        }
        g.computeVertexNormals();
        const m = new THREE.Matrix4().compose(
            new THREE.Vector3(d.x, d.y, d.z),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a),
            new THREE.Vector3(1, 1, 1)
        );
        bins.plant.push(piece(g, hex('#2f6a34'), hex('#8fd05a'), 0.5, m));
    }
}

const FLOWER_COLORS = ['#ffd04a', '#ff8fb1', '#f5f1e6', '#b58cff', '#ff7a45'];

function flowers(bins: Bins, d: Decor): void {
    for (let i = 0; i < 5; i += 1) {
        const a = (d.rot ?? 0) + i * 1.3;
        const r = 0.25 + (i % 3) * 0.22;
        const x = d.x + Math.cos(a) * r;
        const z = d.z + Math.sin(a) * r;
        const h = 0.3 + noise(x * 3, z * 3) * 0.3;
        const stem = new THREE.CylinderGeometry(0.008, 0.012, h, 4);
        stem.translate(0, h / 2, 0);
        bins.plant.push(piece(stem, hex('#3f7a2e'), hex('#6fae46'), 0.6, at(x, d.y, z)));
        const color = hex(FLOWER_COLORS[Math.floor(noise(x, z) * FLOWER_COLORS.length) % FLOWER_COLORS.length]!);
        const head = new THREE.CircleGeometry(0.055, 7);
        head.rotateX(-Math.PI / 2 + 0.3);
        head.translate(0, h, 0);
        bins.plant.push(piece(head, color.clone().multiplyScalar(0.8), color, 0.6, at(x, d.y, z)));
    }
}

function shroom(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    for (let i = 0; i < 3; i += 1) {
        const a = (d.rot ?? 0) + i * 2.2;
        const k = s * (1 - i * 0.25);
        const x = d.x + Math.cos(a) * 0.3 * s;
        const z = d.z + Math.sin(a) * 0.3 * s;
        const stem = new THREE.CylinderGeometry(0.05 * k, 0.07 * k, 0.32 * k, 6);
        stem.translate(0, 0.16 * k, 0);
        bins.plant.push(piece(stem, hex('#e9dcc0'), hex('#f6efe0'), 0, at(x, d.y, z)));
        const cap = new THREE.SphereGeometry(0.17 * k, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
        cap.scale(1, 0.6, 1);
        cap.translate(0, 0.3 * k, 0);
        bins.glow.push(piece(cap, hex('#ff9a4a'), hex('#ffd36a'), 0, at(x, d.y, z)));
    }
}

function reeds(bins: Bins, d: Decor): void {
    for (let i = 0; i < 6; i += 1) {
        const a = (d.rot ?? 0) + i * 1.1;
        const x = d.x + Math.cos(a) * 0.35;
        const z = d.z + Math.sin(a) * 0.35;
        const h = 0.6 + noise(x * 4, z * 4) * 0.6;
        const g = new THREE.ConeGeometry(0.02, h, 5);
        g.translate(0, h / 2, 0);
        bins.plant.push(piece(g, hex('#4f7a3a'), hex('#a9c96a'), 0.8, at(x, d.y - 0.3, z)));
        if (i % 2 === 0) {
            const tip = new THREE.CapsuleGeometry(0.035, 0.22, 3, 8);
            tip.translate(0, h - 0.15, 0);
            bins.plant.push(piece(tip, hex('#5a3a22'), hex('#7a5232'), 0.8, at(x, d.y - 0.3, z)));
        }
    }
}

function rock(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    const g = new THREE.IcosahedronGeometry(0.6 * s, 3);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const v = new THREE.Vector3().fromBufferAttribute(p, i);
        v.multiplyScalar(1 + (noise(v.x * 2 + d.x, v.z * 2 + v.y) - 0.5) * 0.4);
        v.y *= 0.6;
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    bins.rock.push(piece(g, hex('#5d6a5e'), hex('#9fb08a'), 0, at(d.x, d.y + 0.1 * s, d.z, d.rot)));
}

/** Arbres de la forêt lointaine : silhouettes de sapins (tronc, cœur sombre, cartes de feuilles) que la brume pâlit. */
function farTree(bins: Bins, d: Decor): void {
    const s = d.scale ?? 1;
    bins.far.push(piece(trunk(3 * s, 0.18 * s, 0), BARK[0]!, BARK[0]!, 0, at(d.x, d.y, d.z)));
    for (let i = 0; i < 4; i += 1) {
        const r = (1.4 - i * 0.28) * s;
        const y = d.y + (1.6 + i * 0.9) * s;
        bins.far.push(piece(blob(r * 0.42, d.x + i, 2), hex('#173a30'), hex('#1d4438'), 0, at(d.x, y, d.z, 0, 1, 0.7)));
        bins.cards.push(canopy(d.x, y, d.z, r, 40, hex('#1d4438'), hex('#3a6f52'), d.x * 5 + i));
    }
}

/** La rive lointaine : un anneau de terre basse (ellipse de demi-axes w, d) qui ferme le lac sous la forêt. */
function farBank(bins: Bins, d: Decor): void {
    const g = new THREE.RingGeometry(1, 6, 96, 3);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const x = p.getX(i);
        const z = p.getZ(i);
        const r = Math.hypot(x, z);
        // Berge en pente douce depuis l'eau, puis bosselée.
        p.setY(i, Math.min(1, (r - 1) * 8) * (0.9 + noise(x * 4, z * 4) * 1.2) - 0.4);
    }
    g.computeVertexNormals();
    const m = new THREE.Matrix4().compose(
        new THREE.Vector3(d.x, d.y, d.z),
        new THREE.Quaternion(),
        new THREE.Vector3(d.w ?? 140, 1, d.d ?? 90)
    );
    bins.far.push(piece(g, hex('#26402c'), hex('#3d5a34'), 0, m));
}

/** L'arbre géant : un tronc énorme aux racines étalées, des lianes, une masse de feuilles sous la couronne. */
function giantTree(bins: Bins, d: Decor): void {
    const h = d.h ?? 15;
    const g = trunk(h, 2.1, 0.4);
    bins.wood.push(piece(g, hex('#3d2818'), hex('#7a5536'), 0, at(d.x, d.y, d.z)));
    for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const root = new THREE.CylinderGeometry(0.15, 0.6, 3.2, 6);
        root.rotateZ(Math.PI / 2.6);
        root.translate(1.6, 0.4, 0);
        bins.wood.push(piece(root, hex('#3d2818'), hex('#6a4a2e'), 0, at(d.x, d.y, d.z, a)));
    }
    // Feuillage autour de la couronne (sous son tapis, jamais dessus : on y marche).
    for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * Math.PI * 2;
        const x = d.x + Math.cos(a) * 4.2;
        const y = d.y + h - 1.6 + (i % 3) * 0.4;
        const z = d.z + Math.sin(a) * 4.2;
        bins.leaf.push(piece(blob(1.6, i * 3.1, 2), hex('#1f4a26'), hex('#2f6a34'), 0.15, at(x, y, z)));
        bins.cards.push(canopy(x, y, z, 2.2, 160, hex('#2f6a34'), hex('#8fcf5a'), i * 31));
    }
    // Lianes qui pendent.
    for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2 + 0.2;
        const len = 3 + noise(i, 2) * 5;
        const vine = new THREE.CylinderGeometry(0.04, 0.04, len, 3);
        vine.translate(0, -len / 2, 0);
        bins.plant.push(
            piece(
                vine,
                hex('#3f7a2e'),
                hex('#5f9a3e'),
                0.4,
                at(d.x + Math.cos(a) * 3.6, d.y + h - 2, d.z + Math.sin(a) * 3.6)
            )
        );
    }
}

/** L'arche de la Source : deux piliers de pierre moussue, un linteau en arc, des runes qui luisent. */
function arch(bins: Bins, d: Decor): void {
    for (const side of [-1, 1]) {
        const pillar = new THREE.BoxGeometry(0.9, 4.6, 0.9, 1, 4, 1);
        pillar.translate(0, 2.3, 0);
        bins.rock.push(piece(pillar, hex('#6f7f72'), hex('#a9b8a0'), 0, at(d.x, d.y, d.z + side * 2.2)));
        const rune = new THREE.BoxGeometry(0.05, 0.5, 0.3);
        rune.translate(-0.48, 2.4, 0);
        bins.glow.push(piece(rune, hex('#7fe8ff'), hex('#c8f6ff'), 0, at(d.x, d.y, d.z + side * 2.2)));
    }
    for (let i = 0; i < 9; i += 1) {
        const t = i / 8;
        const a = Math.PI * (1 - t);
        const stone = new THREE.BoxGeometry(0.85, 0.7, 0.8);
        const m = new THREE.Matrix4().compose(
            new THREE.Vector3(d.x, d.y + 4.6 + Math.sin(a) * 1.2, d.z + Math.cos(a) * 2.3),
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -a + Math.PI / 2),
            new THREE.Vector3(1, 1, 1)
        );
        bins.rock.push(piece(stone, hex('#6f7f72'), hex('#a9b8a0'), 0, m));
    }
    // La Source : une vasque de pierre et l'eau lumineuse.
    const basin = new THREE.CylinderGeometry(1.3, 1.5, 0.45, 18);
    basin.translate(0, 0.22, 0);
    bins.rock.push(piece(basin, hex('#6f7f72'), hex('#9fb08a'), 0, at(d.x + 3, d.y, d.z)));
    const pool = new THREE.CylinderGeometry(1.1, 1.1, 0.05, 18);
    pool.translate(0, 0.46, 0);
    bins.glow.push(piece(pool, hex('#6fe0ff'), hex('#bff4ff'), 0, at(d.x + 3, d.y, d.z)));
}

function sign(bins: Bins, d: Decor): void {
    const post = new THREE.BoxGeometry(0.14, 1.1, 0.14);
    post.translate(0, 0.55, 0);
    bins.wood.push(piece(post, hex('#5a3a22'), hex('#7a5232'), 0, at(d.x, d.y, d.z, d.rot)));
    const board = new THREE.BoxGeometry(0.9, 0.5, 0.08);
    board.translate(0, 1.05, 0.08);
    bins.wood.push(piece(board, hex('#9a6e44'), hex('#c49a64'), 0, at(d.x, d.y, d.z, d.rot)));
}

const BUILDERS: Partial<Record<string, (bins: Bins, d: Decor) => void>> = {
    tree,
    pine,
    bush,
    fern,
    flowers,
    shroom,
    reeds,
    rock,
    farTree,
    farBank,
    giantTree,
    arch,
    sign,
};

/** Vent : déplacement du sommet des plantes selon `sway` et la position (ondes qui traversent la forêt). */
export function windy(material: THREE.MeshStandardMaterial, time: { value: number }, strength: number) {
    material.onBeforeCompile = (shader) => {
        shader.uniforms['uTime'] = time;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', 'attribute float sway;\nuniform float uTime;\n#include <common>')
            .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                float wave = sin(uTime * 1.6 + position.x * 0.35 + position.z * 0.22) * 0.6
                           + sin(uTime * 2.7 + position.x * 0.9) * 0.25;
                transformed.x += wave * sway * ${strength.toFixed(3)};
                transformed.z += cos(uTime * 1.3 + position.z * 0.4) * sway * ${(strength * 0.6).toFixed(3)};`
            );
    };
}

export interface Nature {
    update(time: number): void;
    dispose(): void;
}

export function createNature(scene: THREE.Scene, decor: readonly Decor[], pbr: PbrLibrary): Nature {
    const bins: Bins = { wood: [], leaf: [], plant: [], rock: [], far: [], glow: [], cards: [] };
    for (const d of decor) if (!PROP_TYPES.has(d.type)) BUILDERS[d.type]?.(bins, d);
    const time = { value: 0 };
    const group = new THREE.Group();
    const make = (parts: THREE.BufferGeometry[], material: THREE.Material, shadows: boolean) => {
        if (!parts.length) return;
        const geometry = mergeGeometries(parts)!;
        parts.forEach((g) => g.dispose());
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = shadows;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
    };
    const std = (roughness: number, side: THREE.Side = THREE.FrontSide) =>
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0, side });
    const leaf = std(0.85);
    windy(leaf, time, 0.18);
    const plant = std(0.8, THREE.DoubleSide);
    windy(plant, time, 0.12);
    const glow = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.4,
        emissive: '#ffffff',
        emissiveIntensity: 0.55,
    });
    glow.onBeforeCompile = (shader) => {
        // Lueur de la couleur du sommet (champignons, runes, eau de la Source).
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb;'
        );
    };
    const leafMap = leafTexture();
    const cards = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: leafMap,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.75,
    });
    windy(cards, time, 0.16);
    make(bins.cards, cards, true);
    const bark = std(0.95);
    triplanarPbr(bark, {
        top: pbr.get('bark_brown_02'),
        side: pbr.get('bark_brown_02'),
        topScale: 0.6,
        sideScale: 0.45,
        tint: 0.35,
    });
    make(bins.wood, bark, true);
    make(bins.leaf, leaf, true);
    make(bins.plant, plant, false);
    const stone = std(0.9);
    triplanarPbr(stone, {
        top: pbr.get('mossy_rock'),
        side: pbr.get('mossy_rock'),
        topScale: 0.4,
        sideScale: 0.4,
        tint: 0.3,
    });
    make(bins.rock, stone, true);
    make(bins.far, new THREE.MeshLambertMaterial({ vertexColors: true }), false);
    make(bins.glow, glow, false);
    scene.add(group);

    return {
        update(t) {
            time.value = t;
        },
        dispose() {
            leafMap.dispose();
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.Mesh) {
                    o.geometry.dispose();
                    (o.material as THREE.Material).dispose();
                }
            });
        },
    };
}
