// Outils communs de la végétation générée (Nature, Trees, Crafted) : préparation d'une pièce (couleurs en dégradé,
// souplesse pour le vent, position finale), placement, troncs et branches à normales lisses, et les « bacs » où chaque
// matière est rassemblée avant fusion.

import * as THREE from 'three/webgpu';
import { noise } from './Terrain.ts';

export const hex = (h: string) => new THREE.Color(h);

/**
 * Les pièces à fusionner, par matière : bois (écorce PBR), écorce de bouleau, petites plantes, roche, lueurs, cartes
 * de feuilles, d'aiguilles, imposteurs de la forêt lointaine, terres lointaines, planches sciées (avec UV).
 */
export type Bins = Record<
    'wood' | 'birch' | 'plant' | 'rock' | 'glow' | 'cards' | 'needles' | 'impostor' | 'far' | 'planks',
    THREE.BufferGeometry[]
>;

export const emptyBins = (): Bins => ({
    wood: [],
    birch: [],
    plant: [],
    rock: [],
    glow: [],
    cards: [],
    needles: [],
    impostor: [],
    far: [],
    planks: [],
});

const tint = new THREE.Color();

/**
 * Prépare une pièce : couleurs (dégradé de `low` en bas à `high` en haut, bruité), souplesse, position finale. Garde
 * les coordonnées de texture si `keepUv`. Libère la géométrie source.
 */
export function piece(
    g: THREE.BufferGeometry,
    low: THREE.Color,
    high: THREE.Color,
    sway: number,
    matrix: THREE.Matrix4,
    jitter = 0.15,
    keepUv = false
): THREE.BufferGeometry {
    const geo = g.index ? g.toNonIndexed() : g.clone();
    for (const name of Object.keys(geo.attributes))
        if (name !== 'position' && name !== 'normal' && !(keepUv && name === 'uv')) geo.deleteAttribute(name);
    if (keepUv && !geo.getAttribute('uv'))
        geo.setAttribute(
            'uv',
            new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 2), 2)
        );
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const span = Math.max(1e-3, box.max.y - box.min.y);
    const colors = new Float32Array(p.count * 3);
    const sways = new Float32Array(p.count);
    for (let i = 0; i < p.count; i += 1) {
        const t = (p.getY(i) - box.min.y) / span;
        const n = noise(p.getX(i) * 2.3 + 11, p.getZ(i) * 2.3 + p.getY(i)) - 0.5;
        tint.copy(low).lerp(high, Math.min(1, Math.max(0, t + n * jitter * 2)));
        colors.set([tint.r, tint.g, tint.b], i * 3);
        sways[i] = sway * t;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('sway', new THREE.BufferAttribute(sways, 1));
    geo.applyMatrix4(matrix);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    g.dispose();
    return geo;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Matrice de placement : position, rotation autour de y, échelle (verticale à part). */
export const at = (x: number, y: number, z: number, rot = 0, s = 1, sy = s) =>
    new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(UP, rot),
        new THREE.Vector3(s, sy, s)
    );

/**
 * Tronc légèrement courbé, évasé au pied en contreforts, à l'écorce sillonnée. Assez de côtés et de rangs pour que
 * la silhouette reste ronde de près ; normales lisses (pas de facettes).
 */
export function trunk(
    height: number,
    radius: number,
    bend: number,
    sides = 18,
    buttress = 0.9,
    taper = 0.55
): THREE.BufferGeometry {
    const rows = Math.max(6, Math.round(height * 2.2));
    const g = new THREE.CylinderGeometry(radius * taper, radius, height, sides, rows, true);
    g.translate(0, height / 2, 0);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const t = p.getY(i) / height;
        const a = Math.atan2(p.getZ(i), p.getX(i));
        // Contreforts au pied (plus forts dans 5 directions), sillons d'écorce le long du fût.
        const flare =
            t < 0.16 ? 1 + ((0.16 - t) / 0.16) ** 2 * buttress * (0.55 + 0.45 * Math.max(0, Math.cos(a * 5))) : 1;
        const groove = 1 + (noise(a * 2.5, t * 5 + height) - 0.5) * 0.14;
        p.setX(i, p.getX(i) * flare * groove + Math.sin(t * Math.PI * 0.8) * bend);
        p.setZ(i, p.getZ(i) * flare * groove);
    }
    g.computeVertexNormals();
    return g;
}

/**
 * Une branche (ou une racine) : cylindre effilé de `from` à `to`, légèrement arqué (`arch` > 0 vers le haut). Renvoie
 * la géométrie en coordonnées du monde.
 */
export function limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, arch = 0.15, sides = 8) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, sides, Math.max(3, Math.round(len * 2)), false);
    g.translate(0, len / 2, 0);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const ts = Float32Array.from({ length: p.count }, (_, i) => p.getY(i) / len);
    dir.normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
    g.translate(from.x, from.y, from.z);
    // L'arc se plie vers le haut : décalage perpendiculaire à la branche, du côté du ciel.
    const perp = UP.clone().addScaledVector(dir, -UP.dot(dir));
    if (perp.lengthSq() < 1e-4) perp.set(1, 0, 0);
    perp.normalize();
    for (let i = 0; i < p.count; i += 1) {
        const k = Math.sin(ts[i]! * Math.PI) * arch * len;
        p.setXYZ(i, p.getX(i) + perp.x * k, p.getY(i) + perp.y * k, p.getZ(i) + perp.z * k);
    }
    g.computeVertexNormals();
    return g;
}

/** Une pierre arrondie et bosselée (sphère subdivisée, normales lisses) : galets, cailloux. */
export function pebble(radius: number, seed: number, flat = 0.6): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(radius, 14, 10);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 1) {
        v.fromBufferAttribute(p, i);
        v.multiplyScalar(1 + (noise((v.x * 3) / radius + seed, (v.z * 3) / radius + v.y) - 0.5) * 0.3);
        v.y *= flat;
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
}

/** Générateur pseudo-aléatoire déterministe (graine quelconque). */
export function seeded(seed: number) {
    let k = Math.floor(Math.abs(seed) * 7919 + 17) >>> 0;
    return () => {
        k = (k * 1664525 + 1013904223) >>> 0;
        return k / 4294967296;
    };
}
