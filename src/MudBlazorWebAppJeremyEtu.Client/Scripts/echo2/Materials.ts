// La charte des matières d'Echo v2, en code (docs/echo/matieres.md) : familles de matières et leurs plages
// calibrées (rugosité, relief), relief procédural en TSL (gradient de surface de Mikkelsen, sans texture, qui s'efface
// quand le motif devient plus fin que le pixel : pas de scintillement), translucidité des matières minces (feuilles,
// pétales, papier, chapeau de champignon), diffusion sous la surface approchée (peau, chair), liseré de lisibilité des
// objets de jeu, et le préréglage de qualité : la vraie transmission (réfraction de l'image) n'est calculée qu'en
// ultra ; ailleurs, un verre « simulé » (reflets, cœur lumineux) en tient lieu.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    cameraViewMatrix,
    dFdx,
    dFdy,
    faceDirection,
    float,
    fwidth,
    length,
    max,
    mx_noise_float,
    normalView,
    positionLocal,
    positionView,
    positionViewDirection,
    pow,
    saturate,
    smoothstep,
    uniform,
    vec3,
    vec4,
} from 'three/tsl';
import { SUN_DIRECTION } from './Sky.ts';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/**
 * Densité de texels visée pour tout ce qui est à portée de jeu (texels par mètre, 1 case = 1 m) : les textures
 * numérisées du décor sont posées à 1k pour environ 2 m ; le détail procédural de Brin et des objets de jeu suit la
 * même finesse (motifs d'au moins 2 mm), au-delà il s'efface (voir `footprint`).
 */
export const TEXELS_PER_METER = 512;

/** Familles de matières : rugosité (min, max) et profondeur du relief fin (mètres). Voir docs/echo/matieres.md. */
export const FAMILY = {
    wood: { rough: [0.55, 0.85], relief: 0.0015 },
    bark: { rough: [0.8, 0.97], relief: 0.004 },
    plant: { rough: [0.45, 0.7], relief: 0.0004 },
    stone: { rough: [0.7, 0.95], relief: 0.003 },
    cloth: { rough: [0.75, 0.95], relief: 0.0004 },
    skin: { rough: [0.48, 0.62], relief: 0.0002 },
    hair: { rough: [0.35, 0.5], relief: 0.0006 },
    leather: { rough: [0.5, 0.72], relief: 0.0005 },
    mushroom: { rough: [0.4, 0.65], relief: 0.001 },
    crystal: { rough: [0.04, 0.12], relief: 0 },
    water: { rough: [0.02, 0.08], relief: 0 },
    paper: { rough: [0.7, 0.9], relief: 0.0003 },
} as const;

/** 0 en basse qualité (le relief fin disparaît), 1 sinon. */
export const detailGain = uniform(1);
/** 1 tant que le verre est simulé, 0 en ultra (vraie transmission) : dose les effets qui imitent la transmission. */
export const fakeGlass = uniform(1);

interface Glassy {
    material: THREE.MeshPhysicalNodeMaterial;
    transmission: number;
}
const glassy = new Set<Glassy>();
let current: Quality = 'high';

/** Préréglage de qualité des matières (appelé avec celui du rendu). */
export function setMaterialQuality(quality: Quality): void {
    current = quality;
    detailGain.value = quality === 'low' ? 0 : 1;
    fakeGlass.value = quality === 'ultra' ? 0 : 1;
    for (const g of glassy) applyGlass(g);
}

function applyGlass(g: Glassy) {
    const want = current === 'ultra' ? g.transmission : 0;
    if (g.material.transmission === want) return;
    g.material.transmission = want;
    g.material.needsUpdate = true;
}

/** Verre ou eau : vraie transmission en ultra seulement. Rendre la fonction renvoyée pour l'oublier. */
export function glass(material: THREE.MeshPhysicalNodeMaterial, transmission: number): () => void {
    const g = { material, transmission };
    glassy.add(g);
    applyGlass(g);
    return () => glassy.delete(g);
}

/** Lumière du soleil (couleur × intensité ramenée à l'échelle des émissions) et sa direction dans la vue. */
const SUN_LIGHT = vec3(1, 0.94, 0.84);
const sunWorld = uniform(SUN_DIRECTION.clone());
const sunView = cameraViewMatrix.mul(vec4(sunWorld, 0)).xyz.normalize();

/** Couleur (sRGB en hexadécimal, convertie en linéaire) en nœud vec3. */
export function rgb(hex: string): Node<'vec3'> {
    const c = new THREE.Color(hex);
    return vec3(c.r, c.g, c.b);
}

/** Bruit de 0 à 1. */
export const noise01 = (p: Node<'vec3'>): Node<'float'> => mx_noise_float(p).mul(0.5).add(0.5);

/**
 * 1 tant qu'un motif de fréquence `freq` (cycles par unité de `p`) couvre plusieurs pixels, 0 quand il devient plus fin
 * que le pixel : le relief fin s'efface au loin au lieu de scintiller.
 */
export function footprint(freq: number, p: Node<'vec3'> = positionLocal): Node<'float'> {
    return float(1).sub(smoothstep(0.25, 0.8, length(fwidth(p)).mul(freq)));
}

/**
 * Normale (vue) perturbée par une hauteur procédurale (mêmes unités que la position), par le gradient de surface en
 * espace écran (Mikkelsen, « Bump Mapping Unparametrized Surfaces on the GPU ») ; `base` : normale de départ.
 */
export function bumpNormal(height: Node<'float'>, base: Node<'vec3'> = normalView): Node<'vec3'> {
    const h = height.mul(detailGain);
    const sx = dFdx(positionView);
    const sy = dFdy(positionView);
    const r1 = sy.cross(base);
    const r2 = base.cross(sx);
    const det = sx.dot(r1).mul(faceDirection);
    const grad = det.sign().mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
    return abs(det).mul(base).sub(grad).normalize();
}

/**
 * Translucidité d'une matière mince (feuille, pétale, papier, chapeau de champignon) : vue à contre-jour, la lumière
 * du soleil la traverse, teintée par `tint` (couleur transmise), plus fort sur les faces détournées du soleil.
 */
export function backlight(tint: Node<'vec3'>, strength: number, power = 3): Node<'vec3'> {
    const toward = pow(max(positionView.normalize().dot(sunView), 0), float(power));
    const away = saturate(normalView.dot(sunView).negate().mul(0.5).add(0.5));
    return tint.mul(SUN_LIGHT).mul(toward.mul(away.mul(0.7).add(0.3)).mul(strength));
}

/**
 * Diffusion sous la surface approchée (peau, chair de champignon, baies) : la lumière déborde un peu au-delà de la
 * limite d'ombre (éclairage « enveloppé »), teintée par `tint` (rouge sang pour la peau).
 */
export function subsurface(tint: Node<'vec3'>, strength: number, wrap = 0.5): Node<'vec3'> {
    const ndl = normalView.dot(sunView);
    const bleed = saturate(ndl.add(wrap).div(1 + wrap)).sub(saturate(ndl));
    return tint.mul(SUN_LIGHT).mul(bleed.mul(strength));
}

/** Liseré de lisibilité (objets de jeu) : un léger halo sur les bords vus de biais. */
export function rim(tint: Node<'vec3'>, strength: number, power = 3): Node<'vec3'> {
    const facing = saturate(normalView.dot(positionViewDirection));
    return tint.mul(pow(float(1).sub(facing), float(power)).mul(strength));
}

/** Fibres de bois le long de l'axe `along` (motif d'environ 4 mm), avec des veines plus larges. Hauteur 0..1. */
export function woodGrain(p: Node<'vec3'>, along: 'x' | 'y' | 'z' = 'y'): Node<'float'> {
    const stretch = along === 'x' ? vec3(0.05, 1, 1) : along === 'y' ? vec3(1, 0.05, 1) : vec3(1, 1, 0.05);
    const q = p.mul(stretch);
    const fibre = noise01(q.mul(260)).mul(footprint(260, p));
    const vein = noise01(q.mul(28).add(noise01(p.mul(3)).mul(2)));
    return fibre.mul(0.35).add(smoothstep(0.35, 0.75, vein).mul(0.65));
}
