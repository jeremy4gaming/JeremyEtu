// Matières des mécaniques du monde ouvert (TSL, WebGPU) : Goutte de Source (eau vive cristallisée, cœur doré qui
// tourbillonne, irisée), pierre sculptée aux runes qui s'allument (plaques, bornes, portes), bois de piquet, corde
// tressée, corolle charnue des fleurs-rebonds, colonne d'air (voile qui monte en spirale), anneaux de lumière.
// Réalistes mais lisibles comme objets de jeu (charte : docs/echo/matieres.md). Valeurs par instance lues dans des
// attributs (`glow`, `press`…) écrits en place à chaque image : un appel de dessin par sorte d'objet.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    atan,
    attribute,
    float,
    fract,
    mix,
    mx_noise_float,
    normalView,
    positionLocal,
    positionViewDirection,
    positionWorld,
    pow,
    saturate,
    sin,
    smoothstep,
    time,
    uv,
    vec3,
} from 'three/tsl';
import { bumpNormal, glass, noise01, rgb, rim, subsurface } from './Materials.ts';

/** Valeur par instance (attribut instancié de la géométrie). */
export const instanceFloat = (name: string) => attribute<'float'>(name, 'float');

/** Goutte de Source : eau cristallisée et irisée, un cœur doré qui tourbillonne, une lueur qui se voit de loin. */
export function dropMaterial(): { material: THREE.MeshPhysicalNodeMaterial; release: () => void } {
    const m = new THREE.MeshPhysicalNodeMaterial({
        color: '#d9fbff',
        roughness: 0.03,
        ior: 1.36,
        thickness: 0.6,
        attenuationColor: '#7fe3e8',
        attenuationDistance: 0.9,
        iridescence: 0.9,
        iridescenceIOR: 1.35,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        dispersion: 0.35,
    });
    const facing = saturate(normalView.dot(positionViewDirection));
    const swirl = noise01(positionLocal.mul(4).add(vec3(time.mul(0.3), time.mul(0.7), 0)));
    const pulse = sin(time.mul(2.6)).mul(0.2).add(1);
    const core = pow(facing, float(2.5)).mul(swirl.mul(1.4).add(0.4)).mul(pulse).mul(2.4);
    m.emissiveNode = mix(rgb('#5fe0d8'), rgb('#ffd27a'), pow(facing, float(5)))
        .mul(core.add(0.35))
        .add(rim(rgb('#e6fffb'), 0.8, 3));
    return { material: m, release: glass(m, 0.75) };
}

/**
 * Pierre sculptée (plaques, bornes, portes, socles) : grain et taches de lichen ; des runes gravées s'allument selon
 * l'attribut d'instance `glow` (0 à 1), d'une couleur propre à l'objet.
 */
export function runeStoneMaterial(base: string, glowColor: string, scale = 1): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    const p = positionWorld.mul(scale);
    const grain = noise01(p.mul(3.1));
    const lichen = smoothstep(0.62, 0.78, noise01(p.mul(0.9).add(7.3)));
    const stone = mix(rgb(base).mul(0.75), rgb(base).mul(1.12), grain);
    m.colorNode = mix(stone, rgb('#7d8f4a'), lichen.mul(0.55));
    m.roughnessNode = mix(float(0.9), float(0.7), lichen.oneMinus().mul(grain));
    m.normalNode = bumpNormal(grain.mul(0.012).add(noise01(p.mul(14)).mul(0.004)));
    // Runes : traits d'un motif à cellules (gravures fines), allumés par `glow`.
    const cell = fract(positionLocal.xz.mul(2.2).add(positionLocal.y.mul(1.3)));
    const line = smoothstep(0.06, 0.0, abs(cell.x.sub(0.5))).max(smoothstep(0.05, 0.0, abs(cell.y.sub(0.5))));
    const carved = line.mul(smoothstep(0.45, 0.6, noise01(positionLocal.mul(3.3))));
    const glow = instanceFloat('glow');
    m.emissiveNode = rgb(glowColor).mul(carved.mul(glow.mul(3.2).add(0.12)));
    return m;
}

/** Bois de piquet (poteaux des câbles, bornes de course) : fibres verticales, bois grisé par la pluie. */
export function postMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.82 });
    const p = positionWorld;
    const fibre = noise01(vec3(p.x.mul(18), p.y.mul(0.8), p.z.mul(18)));
    m.colorNode = mix(rgb('#4a3826'), rgb('#7a6248'), fibre);
    m.normalNode = bumpNormal(fibre.mul(0.006));
    return m;
}

/** Corde tressée (tyrolienne) ou liane (fibre verte et feuilles) : torsade le long de la coordonnée `uv.x`. */
export function ropeMaterial(vine: boolean): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: vine ? 0.65 : 0.9 });
    const twist = sin(
        uv()
            .x.mul(vine ? 60 : 140)
            .add(uv().y.mul(Math.PI * 6))
    )
        .mul(0.5)
        .add(0.5);
    const fleck = noise01(positionWorld.mul(9));
    m.colorNode = vine
        ? mix(rgb('#2f4a1c'), rgb('#6f8f3a'), twist.mul(0.6).add(fleck.mul(0.4)))
        : mix(rgb('#5a4630'), rgb('#a88b62'), twist.mul(0.7).add(fleck.mul(0.3)));
    m.normalNode = bumpNormal(twist.mul(0.01));
    if (vine) m.emissiveNode = subsurface(rgb('#6fae3a'), 0.25);
    return m;
}

/**
 * Corolle charnue des fleurs-rebonds : pétales épais et veloutés, du corail au rose au bord, translucides au soleil ;
 * cœur doré qui s'allume au rebond (attribut `glow`).
 */
export function bloomMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({
        roughness: 0.5,
        sheen: 1,
        sheenRoughness: 0.4,
        sheenColor: '#ffd0e0',
    });
    const r = positionLocal.xz.length();
    const vein = abs(sin(atan(positionLocal.z, positionLocal.x).mul(18)))
        .mul(0.5)
        .add(0.5);
    const edge = smoothstep(0.25, 1.0, r);
    m.colorNode = mix(mix(rgb('#ffcf6a'), rgb('#ff7a5c'), smoothstep(0.05, 0.3, r)), rgb('#e8457e'), edge).mul(
        vein.mul(0.25).add(0.8)
    );
    m.normalNode = bumpNormal(vein.mul(0.008));
    const glow = instanceFloat('glow');
    const heart = smoothstep(0.32, 0.0, r);
    m.emissiveNode = subsurface(rgb('#ff7a7a'), 0.35)
        .add(rgb('#ffd27a').mul(heart.mul(glow.mul(4).add(0.4))))
        .add(rim(rgb('#ffe0ec'), 0.25, 3));
    return m;
}

/** Tige fibreuse (fleurs-rebonds). */
export function stalkMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 });
    const fibre = noise01(vec3(positionLocal.x.mul(40), positionLocal.y.mul(2), positionLocal.z.mul(40)));
    m.colorNode = mix(rgb('#3d6a26'), rgb('#7aa14a'), fibre);
    m.emissiveNode = subsurface(rgb('#5a8a2a'), 0.2);
    return m;
}

/**
 * Colonne d'air : voile additif qui monte en spirale (bandes de bruit qui défilent), plus dense au milieu, fondu en
 * bas et en haut ; le cylindre a son uv : x autour, y de bas en haut.
 */
export function airMaterial(): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
    });
    const u = uv();
    const swirl = mx_noise_float(vec3(u.x.mul(6).add(u.y.mul(3)), u.y.mul(4).sub(time.mul(1.6)), 0))
        .mul(0.5)
        .add(0.5);
    const streak = pow(swirl, float(3));
    const fade = smoothstep(0, 0.12, u.y).mul(smoothstep(1, 0.7, u.y));
    const facing = pow(saturate(normalView.dot(positionViewDirection).abs()), float(1.5));
    m.colorNode = rgb('#e8fbff');
    m.opacityNode = streak.mul(fade).mul(facing.mul(0.5).add(0.15)).mul(0.55);
    return m;
}

/** Anneau ou trait de lumière (arrivée de course, onde de choc, marqueurs) : couleur HDR, opacité `amount`. */
export function lightMaterial(color: string, amount: Node<'float'> | number = 1): THREE.MeshBasicNodeMaterial {
    const m = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });
    const flicker = sin(time.mul(5).add(positionWorld.x)).mul(0.1).add(0.9);
    m.colorNode = rgb(color).mul(2.2);
    m.opacityNode = (typeof amount === 'number' ? float(amount) : amount).mul(flicker);
    return m;
}
