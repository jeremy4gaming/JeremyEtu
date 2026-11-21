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
import { wetSurface } from './Wetness.ts';
import type { Solid } from './Room.ts';
import { mass, noise, type Palette, type Ring } from './TerrainMass.ts';
import { mushroomCap, mushroomGills, mushroomStem } from './PropLook.ts';

export { noise } from './TerrainMass.ts';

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

/** Rayon des coins du dessus, par aspect (cases). */
const ROUND = { isle: 1.6, cliff: 0.9, stone: 0.45 } as const;

/** Masse de terre (îles, rives), de roche (falaise, corniches) ou pierre de gué. */
function earth(b: Solid, look: 'isle' | 'cliff' | 'stone', seed: number): THREE.BufferGeometry {
    const p = PALETTES[look];
    const top = b.y + b.h;
    const bottom = b.y;
    if (look === 'stone') return mass(b, ROUND.stone, boulderRings(top, bottom, sideColor(p, 2)), p, seed);
    const rough = look === 'cliff' ? 0.5 : 0.32;
    const colour = sideColor(p, look === 'cliff' ? 9 : 5);
    const rings: Ring[] = [
        { y: top - 0.1, scale: 1, grow: 0.05, bump: rough * 0.15, color: colour },
        { y: top - 0.45, scale: 1, bump: rough * 0.6, color: colour },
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
    return mass(b, ROUND[look], rings, p, seed);
}

/**
 * Pierre de gué : un gros galet dont le dessus est aplani à la hauteur de la collision, l'arête arrondie, le ventre
 * bombé sous la surface de l'eau (personne ne s'y appuie), bosselé.
 */
function boulderRings(top: number, bottom: number, colour: Ring['color']): Ring[] {
    const rings: Ring[] = [
        { y: top - 0.06, scale: 1, grow: 0.06, bump: 0.02, color: colour },
        { y: top - 0.2, scale: 1, grow: 0.14, bump: 0.05, color: colour },
        { y: top - 0.45, scale: 1, grow: 0.22, bump: 0.08, color: colour },
        { y: top - 0.8, scale: 1, grow: 0.26, bump: 0.1, color: colour },
        { y: top - 1.25, scale: 1, grow: 0.18, bump: 0.1, color: colour },
    ];
    rings.push({ y: Math.max(bottom, top - 2), scale: 0.85, bump: 0.08, color: colour });
    return rings;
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
    return mass(b, Math.min(b.w, b.d) * 0.3, rings, p, seed);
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
    return mass(b, Math.min(b.w, b.d) * 0.3, rings, p, seed);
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
    const g = new THREE.CylinderGeometry(r, r * 1.04, b.w, 32, Math.max(6, Math.round(b.w * 1.5)), false);
    // Écorce bosselée : des creux seulement (le dessus reste à la hauteur de la collision).
    const raw = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < raw.count; i += 1) {
        const a = Math.atan2(raw.getZ(i), raw.getX(i));
        const k = 1 - noise(a * 3, raw.getY(i) * 1.7) * 0.07;
        raw.setXYZ(i, raw.getX(i) * k, raw.getY(i), raw.getZ(i) * k);
    }
    g.computeVertexNormals();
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

/** Pied du champignon-tremplin : profil tourné (bulbe au pied, anneau sous le chapeau), lisse. */
function stemGeometry(r: number, h: number): THREE.BufferGeometry {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i += 1) {
        const t = i / 24;
        const bulb = Math.exp(-((t / 0.18) ** 2)) * 0.12;
        const ring = Math.exp(-(((t - 0.82) / 0.04) ** 2)) * 0.06;
        pts.push(new THREE.Vector2(r * (0.33 + 0.06 * (1 - t) + bulb + ring), t * h));
    }
    pts.unshift(new THREE.Vector2(0, 0));
    pts.push(new THREE.Vector2(0, h));
    return new THREE.LatheGeometry(pts, 48);
}

/** Dessous du chapeau : un cône très ouvert du bord vers le pied, où se voient les lamelles. */
function gillsGeometry(r: number): THREE.BufferGeometry {
    const pts = [
        new THREE.Vector2(r * 0.3, r * 0.2),
        new THREE.Vector2(r * 0.8, r * 0.07),
        new THREE.Vector2(r * 1.1, 0),
    ];
    return new THREE.LatheGeometry(pts, 96);
}

/**
 * Champignon-tremplin (accent jouable, chaud et saturé) : chapeau corail charnu aux verrues crème, lamelles dessous,
 * pied fibreux à bulbe et anneau ; matières PBR translucides (PropLook.ts).
 */
function mushroom(b: Solid, materials: THREE.Material[]): { group: THREE.Group; cap: THREE.Group } {
    const group = new THREE.Group();
    const r = Math.min(b.w, b.d) / 2;
    const top = b.y + b.h;
    const stem = new THREE.Mesh(stemGeometry(r, b.h), materials[0]);
    stem.position.y = -0.05;
    // Chapeau et lamelles unitaires, mis à l'échelle : une seule matière pour tous les champignons.
    const capGeometry = new THREE.SphereGeometry(1, 96, 40, 0, Math.PI * 2, 0, Math.PI / 2);
    capGeometry.scale(1, 0.55, 1);
    const capMesh = new THREE.Mesh(capGeometry, materials[1]);
    const gills = new THREE.Mesh(gillsGeometry(1), materials[2]);
    gills.position.y = 0.005;
    for (const m of [capMesh, gills]) m.scale.setScalar(r * 1.12);
    const cap = new THREE.Group();
    cap.add(capMesh, gills);
    cap.position.y = b.h - r * 0.62 + 0.02; // le sommet du chapeau affleure le dessus de la collision
    group.add(stem, cap);
    for (const m of [stem, capMesh, gills]) m.castShadow = m.receiveShadow = true;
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
    /** Terres : matières numérisées (herbe, sente de terre, roche moussue) ; pierres de gué ; troncs couchés. */
    const earthParts: THREE.BufferGeometry[] = [];
    const stoneParts: THREE.BufferGeometry[] = [];
    const woodParts: THREE.BufferGeometry[] = [];
    const springs: (Springy & { cap: THREE.Group; squash: number; speed: number })[] = [];
    const group = new THREE.Group();
    const shroomMaterials = [mushroomStem(), mushroomCap(), mushroomGills()];
    solids.forEach((b, i) => {
        if (b.live) return; // plateformes vivantes et cosses : dessinées par PlayView.ts
        const seed = i * 1.37;
        switch (b.kind) {
            case 'isle':
            case 'cliff':
                earthParts.push(earth(b, b.kind, seed));
                break;
            case 'stone':
                stoneParts.push(earth(b, b.kind, seed));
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
                woodParts.push(log(b));
                break;
            case 'mushroom': {
                const m = mushroom(b, shroomMaterials);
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
    wetSurface(material, { porosity: 0.5, gloss: 0.4, sheltered: true });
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
        puddles: true,
    });
    const stoneMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    triplanarPbr(stoneMaterial, {
        top: pbr.get('mossy_rock'),
        side: pbr.get('mossy_rock'),
        topScale: 0.45,
        sideScale: 0.45,
        tint: 0.3,
        bump: 1.3,
    });
    const woodMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    triplanarPbr(woodMaterial, {
        top: pbr.get('bark_brown_02'),
        side: pbr.get('bark_brown_02'),
        topScale: 0.7,
        sideScale: 0.7,
        tint: 0.55,
    });
    for (const [list, m] of [
        [parts, material],
        [earthParts, earthMaterial],
        [stoneParts, stoneMaterial],
        [woodParts, woodMaterial],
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
