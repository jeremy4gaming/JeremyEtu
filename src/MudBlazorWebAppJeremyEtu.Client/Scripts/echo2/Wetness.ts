// Surfaces mouillées (TSL) : une humidité globale, réglée par la météo (WeatherView.ts), assombrit la couleur des
// matières poreuses et baisse leur rugosité (l'eau remplit les pores : la surface devient lisse et brillante) ; les
// dessus sont plus mouillés que les flancs, et l'abri des arbres (la carte de hauteur de la pluie, RainMap.ts : ce qui
// est sous une branche ou une couronne) garde le sol presque sec. Flaques dans les creux du chemin : eau lisse qui
// reflète le ciel, rides de pluie procédurales (anneaux qui s'élargissent, écrits ici, sans texture).
// Rides de pluie : technique d'Anderson Mancini (threejs-conference, `src/tsl/rainRipples.js`, MIT © 2026 Anderson
// Mancini et Sunag) — un anneau par cellule d'une grille, à phase décalée — réécrite : trois grilles décalées d'une
// seule cellule chacune (au lieu de 3 × 3 voisines), pente analytique, densité réglée par la pluie, effacement au loin.

import * as THREE from 'three/webgpu';
import type { Node, UniformNode } from 'three/webgpu';
import {
    clamp,
    cos,
    exp,
    float,
    floor,
    Fn,
    fract,
    fwidth,
    hash,
    If,
    instancedArray,
    instanceIndex,
    int,
    ivec2,
    length,
    materialColor,
    materialRoughness,
    min,
    mix,
    normalWorldGeometry,
    positionWorld,
    saturate,
    select,
    smoothstep,
    step,
    storage,
    textureLoad,
    uniform,
    vec2,
    vec4,
} from 'three/tsl';

/** Humidité des surfaces (0 : sec, 1 : trempé). */
export const wetness = uniform(0);
/** Étendue des flaques (0 à 1). */
export const puddles = uniform(0);
/** Intensité de la pluie (0 à 1) : densité des rides. */
export const rainFall = uniform(0);
/** Couleur du ciel reflété par les flaques (la brume du moment, réglée par WeatherView.ts). */
export const skyTint = uniform(new THREE.Color(0.6, 0.65, 0.7));
/** Horloge des rides (secondes). */
export const rainClock = uniform(0);

/**
 * Carte de hauteur de la pluie (rouge : hauteur du plus haut obstacle, alpha : 1 s'il y en a un), dessinée par
 * RainMap.ts, puis recopiée dans un tampon (une hauteur par texel, très bas s'il n'y a rien) : les matières et les
 * gouttes lisent le tampon, qui ne compte pas dans la limite de textures par shader (les matières du terrain y sont
 * déjà). Une seule cible et un seul tampon pour toute la vie de la page (libérés en fin de partie, recréés au besoin).
 */
export const RAIN_MAP_MAX = 512;
export const rainTarget = new THREE.RenderTarget(RAIN_MAP_MAX, RAIN_MAP_MAX, {
    type: THREE.HalfFloatType,
    magFilter: THREE.NearestFilter,
    minFilter: THREE.NearestFilter,
    generateMipmaps: false,
    depthBuffer: true,
});
export const rainHeights = instancedArray(RAIN_MAP_MAX * RAIN_MAP_MAX, 'float');
const heightsRead = storage(rainHeights.value, 'float', RAIN_MAP_MAX * RAIN_MAP_MAX).toReadOnly();
/** Côté de la carte en texels (selon le préréglage). */
export const rainMapTexels = uniform(RAIN_MAP_MAX);

/** Hauteur de l'obstacle le plus haut à ces coordonnées de carte (très bas s'il n'y en a pas). */
export function rainHeightAt(at: Node<'vec2'>): Node<'float'> {
    const n = rainMapTexels;
    const cell = clamp(floor(at.mul(n)), float(0), n.sub(1));
    const index = cell.y.mul(n).add(cell.x).toUint();
    return heightsRead.element(index) as unknown as Node<'float'>;
}

/** Recopie de la carte dessinée dans le tampon des hauteurs (calcul GPU, un texel par fil). */
export const copyRainMap = Fn(() => {
    const n = rainMapTexels.toUint();
    const x = instanceIndex.mod(n);
    const y = instanceIndex.div(n);
    If(y.lessThan(n), () => {
        const t = textureLoad(rainTarget.texture, ivec2(int(x), int(y))) as unknown as Node<'vec4'>;
        rainHeights.element(instanceIndex).assign(select(t.a.greaterThan(0.5), t.r, float(-1e4)));
    });
})().compute(RAIN_MAP_MAX * RAIN_MAP_MAX);

export const rainMapCenter = uniform(new THREE.Vector2());
export const rainMapSize = uniform(64);
/** 1 quand la carte est à jour (sinon pas d'abri : tout est exposé). */
export const shelterGain = uniform(0);

/** Coordonnées dans la carte de hauteur d'un point du monde (x, z) : la même formule pour l'écriture et la lecture. */
export function rainMapUv(xz: Node<'vec2'>): Node<'vec2'> {
    return xz.sub(rainMapCenter).div(rainMapSize).add(0.5);
}

/**
 * Abri en ce point (0 : à découvert, 1 : sous une couronne) : quatre lectures de la carte autour du point ; un
 * obstacle compte s'il est au moins 2,2 cases plus haut (une branche, pas Brin qui passe). Effacé au bord de la carte.
 */
export function shelter(): Node<'float'> {
    const p = positionWorld;
    const tap = (dx: number, dz: number) => {
        return step(p.y.add(2.2), rainHeightAt(rainMapUv(p.xz.add(vec2(dx, dz)))));
    };
    const covered = tap(0.45, 0.2).add(tap(-0.2, 0.45)).add(tap(-0.45, -0.2)).add(tap(0.2, -0.45)).mul(0.25);
    const edge = length(p.xz.sub(rainMapCenter)).div(rainMapSize);
    return covered.mul(smoothstep(0.48, 0.38, edge)).mul(shelterGain);
}

export interface WetOptions {
    /** Part de la couleur perdue une fois trempé (0 : pas poreux, 1 : très poreux comme la terre). */
    porosity?: number;
    /** Rugosité une fois trempé (une surface déjà plus lisse le reste). */
    gloss?: number;
    /** Abri des arbres (sol, rochers, écorce) ; inutile pour les feuillages, en haut des couronnes. */
    sheltered?: boolean;
    /** Les dessus plus mouillés que les flancs (sinon uniforme). */
    upward?: boolean;
}

/** Humidité locale de la surface (nœud TSL). */
export function surfaceWetness(o: WetOptions = {}): Node<'float'> {
    let w: Node<'float'> = wetness;
    if (o.upward !== false) w = w.mul(mix(float(0.6), float(1), saturate(normalWorldGeometry.y)));
    if (o.sheltered) w = w.mul(float(1).sub(shelter().mul(0.8)));
    return w;
}

/**
 * Rend une matière sensible à la pluie : couleur assombrie et rugosité baissée selon l'humidité locale. À appeler une
 * fois la matière finie (ses `colorNode` et `roughnessNode`, ou sa couleur et sa rugosité de base, sont repris).
 */
export function wetSurface(m: THREE.MeshStandardNodeMaterial, o: WetOptions = {}): THREE.MeshStandardNodeMaterial {
    const w = surfaceWetness(o);
    const base = vec4((m.colorNode ?? materialColor) as Node<'vec4'>);
    const rough = (m.roughnessNode ?? materialRoughness) as Node<'float'>;
    const dark = mix(float(1), float(1 - (o.porosity ?? 0.5) * 0.6), w);
    m.colorNode = vec4(base.rgb.mul(dark), base.a);
    m.roughnessNode = mix(rough, min(rough, float(o.gloss ?? 0.3)), w);
    return m;
}

/** Grilles des rides : cellules par case, gouttes par seconde et par cellule, décalage. */
const RIPPLE_GRIDS = [
    [2.6, 0.9, 0],
    [3.4, 1.15, 0.37],
    [2.1, 0.75, 0.71],
] as const;

/**
 * Pente (x, z) des rides de pluie en `p` (cases, plan horizontal) : dans chaque cellule, une goutte tombe à un
 * endroit et un instant tirés au hasard, son anneau s'élargit et s'éteint ; plus la pluie est forte, plus il y a de
 * cellules actives. Atténuée quand l'anneau devient plus fin que le pixel (pas de scintillement au loin).
 */
export function rainRipples(p: Node<'vec2'>, t: UniformNode<'float', number> = rainClock): Node<'vec2'> {
    let acc: Node<'vec2'> = vec2(0);
    for (const [scale, rate, shift] of RIPPLE_GRIDS) {
        const q = p.mul(scale).add(shift * 7.3);
        const cell = floor(q).add(8192);
        const f = fract(q).sub(0.5);
        const seed = cell.x
            .mul(1031)
            .add(cell.y)
            .add(shift * 9973);
        const centre = vec2(hash(seed), hash(seed.add(1)))
            .sub(0.5)
            .mul(0.36);
        const life = fract(t.mul(rate).add(hash(seed.add(2))));
        const live = step(hash(seed.add(3).add(floor(t.mul(rate).add(hash(seed.add(2)))))), rainFall);
        const v = f.sub(centre);
        const d = length(v).max(1e-4);
        const x = d.sub(life.mul(0.3));
        const fade = float(1).sub(life);
        const env = exp(x.mul(x).mul(-900)).mul(fade).mul(fade).mul(live);
        acc = acc.add(v.div(d).mul(cos(x.mul(70)).mul(env)));
    }
    const blur = saturate(float(1).sub(fwidth(p.x).mul(10)));
    return acc.mul(0.55).mul(blur);
}

/** Taille (cases) d'une cellule de flaque : la même que le son (WeatherSound.ts, `PUDDLE_CELL`). */
const PUDDLE_CELL = 1.6;

/** Hachage entier d'une cellule dans [0, 1[ : celui de `cellHash` (WeatherSound.ts), en arithmétique 32 bits du GPU. */
function cellHash(cell: Node<'vec2'>): Node<'float'> {
    const ix = cell.x.toInt().toUint();
    const iz = cell.y.toInt().toUint();
    const h0 = ix.mul(374761393).add(iz.mul(668265263));
    const h1 = h0.bitXor(h0.shiftRight(13)).mul(1274126177);
    return h1
        .bitXor(h1.shiftRight(16))
        .toFloat()
        .mul(1 / 4294967296);
}

/**
 * Flaques (0 à 1) sur un dessus de la sente : aux cellules où le son entend une flaque (`puddleAt` de WeatherSound.ts,
 * surface « terre » : part des cellules = lissé(0,1 ; 0,85 ; étendue) × 0,3), une flaque ronde au milieu de la
 * cellule, au bord ondulé (`wobble`, en part du rayon), qui grandit avec l'étendue ; pas d'eau sous les arbres.
 */
export function puddleMask(xz: Node<'vec2'>, wobble: Node<'float'>, onPath: Node<'float'>): Node<'float'> {
    const q = xz.div(PUDDLE_CELL);
    const cell = floor(q);
    const t = saturate(puddles.sub(0.1).div(0.75));
    const coverage = t.mul(t).mul(t.mul(-2).add(3)).mul(0.3);
    const chosen = step(cellHash(cell), coverage.sub(1e-4));
    const radius = mix(float(0.18), float(0.44), saturate(puddles.mul(1.3)));
    const d = length(fract(q).sub(0.5)).add(wobble.mul(radius));
    const flat = smoothstep(0.82, 0.95, normalWorldGeometry.y);
    return smoothstep(radius, radius.sub(0.04), d).mul(chosen).mul(onPath).mul(flat).mul(float(1).sub(shelter()));
}
