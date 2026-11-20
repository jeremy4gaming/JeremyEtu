// Habillage des boîtes de collision d'un niveau (guide de style, règle 3 : « les plateformes sont des masses, pas des
// coupes ») : un dessus de mousse exactement à la hauteur de la collision, une lèvre d'herbe qui déborde à peine, puis
// un corps arrondi et bosselé qui plonge dans l'ombre vers le bas. Pierres de gué, nénuphars, tronc couché,
// champignons-étagères de l'arbre géant, couronne feuillue et champignons-tremplins ont chacun leur forme.
// Tout le terrain fixe est fusionné en un seul maillage (couleurs par sommet) ; les champignons-tremplins restent à
// part pour pouvoir s'écraser quand on rebondit dessus.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { triplanar, type DetailTextures } from './Detail.ts';
import { triplanarPbr, type PbrLibrary } from './Pbr.ts';
import type { Solid } from './Room.ts';

/** Bruit de valeur 2D lissé, déterministe (pas de dépendance). */
function hash(x: number, y: number): number {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
}
export function noise(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number) => noise(x, y) * 0.6 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.1;

interface Palette {
    moss: THREE.Color;
    mossDark: THREE.Color;
    rim: THREE.Color;
    side: THREE.Color;
    deep: THREE.Color;
}

const hex = (h: string) => new THREE.Color(h);
const PALETTES: Record<'isle' | 'cliff' | 'stone' | 'crown' | 'shelf', Palette> = {
    isle: {
        moss: hex('#8fc25a'),
        mossDark: hex('#5f9a3e'),
        rim: hex('#6aa346'),
        side: hex('#6b5a3e'),
        deep: hex('#1d3a40'),
    },
    cliff: {
        moss: hex('#86b856'),
        mossDark: hex('#4f8a3c'),
        rim: hex('#5e9442'),
        side: hex('#8b9688'),
        deep: hex('#2a4448'),
    },
    stone: {
        moss: hex('#9cbf6a'),
        mossDark: hex('#7a9a68'),
        rim: hex('#8a9a86'),
        side: hex('#8c968a'),
        deep: hex('#2f4a4c'),
    },
    crown: {
        moss: hex('#7fbf4a'),
        mossDark: hex('#4f9a36'),
        rim: hex('#3f8a34'),
        side: hex('#2f7a3a'),
        deep: hex('#1d4a34'),
    },
    shelf: {
        moss: hex('#f0dcaa'),
        mossDark: hex('#e2b877'),
        rim: hex('#e07a2e'),
        side: hex('#f3e5c4'),
        deep: hex('#c9a77a'),
    },
};

/** Point du contour d'un rectangle arrondi (superellipse d'exposant `n`) de demi-tailles (hw, hd), angle `a`. */
function contour(a: number, hw: number, hd: number, n: number): [number, number] {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [hw * Math.sign(c) * Math.abs(c) ** (2 / n), hd * Math.sign(s) * Math.abs(s) ** (2 / n)];
}

interface Ring {
    y: number;
    scale: number;
    /** Bosses (cases) ajoutées vers l'extérieur ou l'intérieur. */
    bump: number;
    color: (depth: number, n: number) => THREE.Color;
}

/**
 * Une masse : un dessus plat (rectangle arrondi), puis des anneaux de flanc qui descendent. Le dessus coïncide avec
 * le dessus de la boîte ; les flancs peuvent déborder un peu (la lèvre d'herbe), jamais le dessus.
 */
function mass(b: Solid, n: number, rings: Ring[], palette: Palette, seed: number): THREE.BufferGeometry {
    const cx = b.x + b.w / 2;
    const cz = b.z + b.d / 2;
    const hw = b.w / 2;
    const hd = b.d / 2;
    const top = b.y + b.h;
    const count = Math.max(24, Math.min(180, Math.round((b.w + b.d) * 3)));
    const positions: number[] = [];
    const colors: number[] = [];
    const push = (x: number, y: number, z: number, c: THREE.Color) => {
        positions.push(x, y, z);
        colors.push(c.r, c.g, c.b);
    };
    const moss = (x: number, z: number) =>
        palette.mossDark
            .clone()
            .lerp(palette.moss, THREE.MathUtils.smoothstep(fbm(x * 0.35 + seed, z * 0.35), 0.3, 0.7));

    // Dessus : anneaux concentriques plats (pour la variété de couleur), et le centre.
    const capScales = [1, 0.8, 0.55, 0.3];
    const capStart = 0;
    for (const k of capScales)
        for (let i = 0; i < count; i += 1) {
            const [x, z] = contour((i / count) * Math.PI * 2, hw * k, hd * k, n);
            push(cx + x, top, cz + z, moss(cx + x, cz + z));
        }
    const centre = positions.length / 3;
    push(cx, top, cz, moss(cx, cz));
    const index: number[] = [];
    const quad = (a: number, b2: number, c: number, d: number) => index.push(a, c, b2, b2, c, d);
    for (let r = 0; r < capScales.length - 1; r += 1)
        for (let i = 0; i < count; i += 1) {
            const j = (i + 1) % count;
            const o = capStart + r * count;
            quad(o + i, o + j, o + count + i, o + count + j);
        }
    const inner = capStart + (capScales.length - 1) * count;
    for (let i = 0; i < count; i += 1) index.push(inner + i, centre, inner + ((i + 1) % count));
    const cap = new THREE.BufferGeometry();
    cap.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    cap.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    cap.setIndex(index);
    cap.computeVertexNormals();
    // Le dessus est plat : normales vers le haut (pas d'arêtes sombres).
    const normal = cap.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < normal.count; i += 1) normal.setXYZ(i, 0, 1, 0);

    // Flancs : anneaux du bord du dessus vers le bas.
    const sidePos: number[] = [];
    const sideCol: number[] = [];
    const allRings: Ring[] = [{ y: top, scale: 1, bump: 0, color: () => palette.rim }, ...rings];
    for (const ring of allRings)
        for (let i = 0; i < count; i += 1) {
            const a = (i / count) * Math.PI * 2;
            const [x, z] = contour(a, hw * ring.scale, hd * ring.scale, n);
            const len = Math.hypot(x, z) || 1;
            const bumpy = (fbm(a * 3 + seed, ring.y * 0.45) - 0.45) * 2 * ring.bump;
            const px = cx + x + (x / len) * bumpy;
            const pz = cz + z + (z / len) * bumpy;
            const c = ring.color(top - ring.y, fbm(px * 0.6, ring.y * 0.6 + seed));
            sidePos.push(px, ring.y, pz);
            sideCol.push(c.r, c.g, c.b);
        }
    const sideIndex: number[] = [];
    for (let r = 0; r < allRings.length - 1; r += 1)
        for (let i = 0; i < count; i += 1) {
            const j = (i + 1) % count;
            const o = r * count;
            sideIndex.push(o + i, o + j, o + count + i, o + j, o + count + j, o + count + i);
        }
    const sides = new THREE.BufferGeometry();
    sides.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sides.setAttribute('color', new THREE.Float32BufferAttribute(sideCol, 3));
    sides.setIndex(sideIndex);
    sides.computeVertexNormals();
    return mergeGeometries([cap, sides])!;
}

/** Couleur des flancs : lèvre d'herbe, puis terre (ou roche) qui s'assombrit vers le teal profond. */
function sideColor(p: Palette, depthScale: number) {
    return (depth: number, n: number) => {
        if (depth < 0.35) return p.rim.clone().lerp(p.side, depth / 0.35);
        const t = Math.min(1, (depth - 0.35) / depthScale);
        return p.side
            .clone()
            .multiplyScalar(0.85 + n * 0.3)
            .lerp(p.deep, t * t * 0.9 + 0.05);
    };
}

/** Masse de terre (îles, rives), de roche (falaise, corniches) ou pierre de gué. */
function earth(b: Solid, look: 'isle' | 'cliff' | 'stone', seed: number): THREE.BufferGeometry {
    const p = PALETTES[look];
    const top = b.y + b.h;
    const bottom = b.y;
    const rough = look === 'cliff' ? 0.55 : look === 'stone' ? 0.12 : 0.35;
    const n = look === 'stone' ? 2.6 : look === 'cliff' ? 7 : 5;
    const colour = sideColor(p, look === 'cliff' ? 9 : 5);
    const rings: Ring[] = [
        { y: top - 0.1, scale: 1.02, bump: rough * 0.2, color: colour },
        { y: top - 0.45, scale: 1.0, bump: rough * 0.6, color: colour },
    ];
    const steps = Math.max(2, Math.round((top - 0.45 - bottom) / 1.2));
    for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        rings.push({
            y: top - 0.45 - (top - 0.45 - bottom) * t,
            scale: 1 - (look === 'cliff' ? 0.04 : 0.16) * t * t,
            bump: rough,
            color: colour,
        });
    }
    return mass(b, n, rings, p, seed);
}

/** Champignon-étagère sur l'arbre géant : dessus crème et plat, bord orange, dessous bombé à lamelles. */
function shelf(b: Solid, seed: number): THREE.BufferGeometry {
    const p = PALETTES.shelf;
    const top = b.y + b.h;
    const colour = (depth: number, n: number) =>
        depth < 0.25 ? p.rim : p.side.clone().lerp(p.deep, Math.min(1, depth / 2.2) * 0.6 + n * 0.15);
    const rings: Ring[] = [
        { y: top - 0.12, scale: 1.04, bump: 0.05, color: colour },
        { y: top - 0.35, scale: 1.0, bump: 0.08, color: colour },
        { y: top - 0.9, scale: 0.82, bump: 0.1, color: colour },
        { y: top - 1.6, scale: 0.55, bump: 0.08, color: colour },
        { y: b.y, scale: 0.2, bump: 0, color: colour },
    ];
    return mass(b, 3, rings, p, seed);
}

/** Dessus de la couronne : un tapis de feuilles plat, des bords feuillus qui retombent. */
function crown(b: Solid, seed: number): THREE.BufferGeometry {
    const p = PALETTES.crown;
    const top = b.y + b.h;
    const colour = sideColor(p, 2.5);
    const rings: Ring[] = [
        { y: top - 0.15, scale: 1.08, bump: 0.25, color: colour },
        { y: top - 0.8, scale: 1.12, bump: 0.45, color: colour },
        { y: top - 1.6, scale: 0.9, bump: 0.4, color: colour },
        { y: b.y, scale: 0.5, bump: 0.2, color: colour },
    ];
    return mass(b, 3, rings, p, seed);
}

/** Nénuphar : un disque fendu, à fleur d'eau, nervuré du centre vers le bord. */
function pad(b: Solid, seed: number): THREE.BufferGeometry {
    const top = b.y + b.h;
    const r = Math.min(b.w, b.d) / 2 + 0.05;
    const cx = b.x + b.w / 2;
    const cz = b.z + b.d / 2;
    const notch = seed * 2.3;
    const segments = 40;
    const positions: number[] = [cx, top, cz];
    const colors: number[] = [];
    const light = hex('#8dcf5e');
    const dark = hex('#4f9a3c');
    const edge = hex('#3f7f34');
    const c0 = light.clone();
    colors.push(c0.r, c0.g, c0.b);
    for (let i = 0; i <= segments; i += 1) {
        // L'entaille : un angle de 25° laissé ouvert.
        const a = notch + 0.22 + (i / segments) * (Math.PI * 2 - 0.44);
        positions.push(cx + Math.cos(a) * r, top, cz + Math.sin(a) * r);
        const vein = Math.abs(Math.sin(i * 1.7)) > 0.85 ? 0.3 : 0;
        const c = dark.clone().lerp(edge, 0.5).lerp(light, vein);
        colors.push(c.r, c.g, c.b);
    }
    const index: number[] = [];
    for (let i = 1; i <= segments; i += 1) index.push(0, i + 1, i);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    // Une épaisseur : le dessous, un peu plus petit et plus sombre.
    const under = g.clone();
    under.scale(1, 1, 1);
    under.translate(0, -0.08, 0);
    const uc = under.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < uc.count; i += 1) uc.setXYZ(i, 0.2, 0.38, 0.22);
    return mergeGeometries([g, under])!;
}

/** Tronc couché selon x : cylindre d'écorce (dessus à la hauteur de la collision), cernes clairs aux bouts. */
function log(b: Solid): THREE.BufferGeometry {
    const r = b.d / 2;
    const top = b.y + b.h;
    const g = new THREE.CylinderGeometry(r, r * 1.04, b.w, 14, 6, false);
    g.rotateZ(Math.PI / 2);
    g.translate(b.x + b.w / 2, top - r, b.z + b.d / 2);
    const position = g.getAttribute('position') as THREE.BufferAttribute;
    const colors: number[] = [];
    const bark = hex('#7a5532');
    const barkDark = hex('#4a321e');
    const ring = hex('#d9b483');
    const moss = hex('#7fae4e');
    for (let i = 0; i < position.count; i += 1) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        const atEnd = Math.abs(x - b.x) < 0.01 || Math.abs(x - (b.x + b.w)) < 0.01;
        const radial = Math.hypot(y - (top - r), z - (b.z + b.d / 2)) / r;
        let c = atEnd && radial < 0.95 ? ring.clone().lerp(bark, (Math.sin(radial * 18) + 1) * 0.15) : bark.clone();
        if (!atEnd) c.lerp(barkDark, noise(x * 1.5, z * 4) * 0.6);
        if (!atEnd && y > top - r * 0.35 && noise(x * 0.8, 3) > 0.55) c = moss.clone();
        colors.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
    return g.toNonIndexed();
}

export interface Springy {
    /** Le champignon rebondit (écrasé puis étiré, en ressort amorti). */
    bounce(): void;
    readonly solid: Solid;
}

export interface Terrain {
    readonly springs: Springy[];
    update(dt: number): void;
    dispose(): void;
}

/** Champignon-tremplin : pied crème, chapeau corail tacheté (accent jouable, chaud et saturé). */
function mushroom(b: Solid): { group: THREE.Group; cap: THREE.Group } {
    const group = new THREE.Group();
    const r = Math.min(b.w, b.d) / 2;
    const top = b.y + b.h;
    const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.32, r * 0.42, b.h, 14),
        new THREE.MeshStandardMaterial({ color: '#f4ead2', roughness: 0.8 })
    );
    stem.position.y = b.h / 2 - 0.05;
    const capGeometry = new THREE.SphereGeometry(r * 1.12, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2);
    capGeometry.scale(1, 0.55, 1);
    const colors: number[] = [];
    const position = capGeometry.getAttribute('position') as THREE.BufferAttribute;
    const coral = hex('#ff6a45');
    const cream = hex('#fff1d6');
    for (let i = 0; i < position.count; i += 1) {
        const spot = noise(position.getX(i) * 3 + 7, position.getZ(i) * 3) > 0.7 && position.getY(i) > 0.12;
        const c = spot ? cream : coral.clone().lerp(hex('#d9452c'), 1 - position.getY(i) / (r * 0.6));
        colors.push(c.r, c.g, c.b);
    }
    capGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const capMesh = new THREE.Mesh(
        capGeometry,
        new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.55,
            emissive: '#5a1a08',
            emissiveIntensity: 0.15,
        })
    );
    const cap = new THREE.Group();
    cap.add(capMesh);
    cap.position.y = b.h - r * 0.62 + 0.02; // le sommet du chapeau affleure le dessus de la collision
    group.add(stem, cap);
    for (const m of [stem, capMesh]) m.castShadow = m.receiveShadow = true;
    group.position.set(b.x + b.w / 2, top - b.h, b.z + b.d / 2);
    return { group, cap };
}

export function createTerrain(
    scene: THREE.Scene,
    solids: readonly Solid[],
    detail: DetailTextures,
    pbr: PbrLibrary
): Terrain {
    const parts: THREE.BufferGeometry[] = [];
    /** Terres et pierres : matières numérisées (herbe, sente de terre, roche moussue). */
    const earthParts: THREE.BufferGeometry[] = [];
    const springs: (Springy & { cap: THREE.Group; squash: number; speed: number })[] = [];
    const group = new THREE.Group();
    solids.forEach((b, i) => {
        const seed = i * 1.37;
        switch (b.kind) {
            case 'isle':
            case 'cliff':
            case 'stone':
                earthParts.push(earth(b, b.kind, seed));
                break;
            case 'branch':
                parts.push(shelf(b, seed));
                break;
            case 'crown':
                parts.push(crown(b, seed));
                break;
            case 'pad':
                parts.push(pad(b, i));
                break;
            case 'log':
                parts.push(log(b));
                break;
            case 'mushroom': {
                const m = mushroom(b);
                group.add(m.group);
                const spring = {
                    solid: b,
                    cap: m.cap,
                    squash: 0,
                    speed: 0,
                    bounce() {
                        spring.speed = -9;
                    },
                };
                springs.push(spring);
                break;
            }
            default:
                break;
        }
    });
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    triplanar(material, detail.moss, detail.rock, { top: 0.22, side: 0.16 });
    const earthMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    triplanarPbr(earthMaterial, {
        top: pbr.get('leafy_grass'),
        side: pbr.get('mossy_rock'),
        path: pbr.get('forest_ground_04'),
        topScale: 0.28,
        sideScale: 0.2,
        pathScale: 0.32,
        tint: 0.45,
        bump: 1.2,
    });
    for (const [list, m] of [
        [parts, material],
        [earthParts, earthMaterial],
    ] as const) {
        if (!list.length) continue;
        const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))), m);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        list.forEach((g) => g.dispose());
    }
    scene.add(group);

    return {
        springs,
        update(dt) {
            for (const s of springs) {
                // Ressort amorti : écrasé au rebond, il oscille puis se calme.
                s.speed += (-s.squash * 180 - s.speed * 9) * dt;
                s.squash += s.speed * dt;
                s.cap.scale.set(1 - s.squash * 0.5, 1 + s.squash, 1 - s.squash * 0.5);
            }
        },
        dispose() {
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
