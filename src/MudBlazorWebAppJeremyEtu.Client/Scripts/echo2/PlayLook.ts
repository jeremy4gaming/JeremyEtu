// Matières des objets de jeu qui réagissent (charte : docs/echo/matieres.md), en TSL : cosse ligneuse fibreuse et
// cirée, coque de noix craquelée et polie, cosse dorée (feuille d'or sur fibres), éclats de coque, buisson en cartes de
// feuilles (comme le sous-bois du décor) autour d'un cœur sombre, baies charnues translucides, fleur-interrupteur aux
// pétales veloutés et translucides, tige fibreuse, nénuphar cireux nervuré, écorce des troncs flottants.
// Réalistes, mais lisibles comme objets de jeu : couleurs un peu plus franches que le décor et un léger liseré.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    atan,
    attribute,
    cos,
    float,
    length,
    max,
    mix,
    mx_noise_float,
    normalLocal,
    positionLocal,
    pow,
    select,
    sin,
    smoothstep,
    texture,
    time,
    transformNormalToView,
    uv,
    vec2,
    vec3,
    vec4,
    vertexColor,
} from 'three/tsl';
import { foliageTexture } from './Foliage.ts';
import { backlight, bumpNormal, footprint, noise01, rgb, rim, subsurface } from './Materials.ts';

const attributeFloat = (name: string) => attribute<'float'>(name, 'float');

/** Fibres verticales d'une enveloppe de graine (hauteur, unités de l'objet ≈ mètres) et côtes. */
function podFibres(ribs: number): { height: Node<'float'>; rib: Node<'float'>; fibre: Node<'float'> } {
    const p = positionLocal;
    const a = atan(p.z, p.x);
    const rib = ribs > 0 ? abs(cos(a.mul(ribs / 2))) : float(1);
    const fibre = noise01(vec3(p.x.mul(46), p.y.mul(3), p.z.mul(46)));
    const fine = noise01(vec3(p.x.mul(240), p.y.mul(14), p.z.mul(240))).mul(footprint(240));
    const pits = smoothstep(0.62, 0.8, noise01(p.mul(55)));
    const height = fibre.mul(0.004).add(fine.mul(0.0012)).sub(pits.mul(0.0015));
    return { height, rib, fibre };
}

/** Couleur d'une enveloppe : sombre dans les sillons, claire sur les côtes et vers la pointe, fibres. */
function podColor(dark: string, base: string, light: string, rib: Node<'float'>, fibre: Node<'float'>) {
    const c = mix(rgb(dark), rgb(base), smoothstep(0.1, 0.7, rib).mul(0.6).add(fibre.mul(0.4)));
    return mix(c, rgb(light), smoothstep(0.55, 1, positionLocal.y).mul(0.45));
}

/** Cosse fragile : fruit ligneux à sept côtes, fibreux, ciré naturellement (vernis léger et mat). */
export function huskMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ clearcoat: 0.3, clearcoatRoughness: 0.45 });
    const { height, rib, fibre } = podFibres(7);
    m.colorNode = podColor('#4e3019', '#a26a3a', '#d8a868', rib, fibre);
    m.roughnessNode = mix(float(0.72), float(0.5), rib.mul(0.6).add(fibre.mul(0.4)));
    m.normalNode = bumpNormal(height);
    m.emissiveNode = rim(rgb('#ffcf8a'), 0.16);
    return m;
}

/** Coque dure : noix polie, craquelures sombres et creusées, couture plus claire. */
export function shellMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ clearcoat: 0.5, clearcoatRoughness: 0.28 });
    const p = positionLocal;
    const n = mx_noise_float(p.mul(9));
    const crack = float(1).sub(smoothstep(0, 0.06, abs(n)));
    const seam = float(1).sub(smoothstep(0.02, 0.08, abs(p.x)));
    const grain = noise01(p.mul(3));
    const fine = noise01(vec3(p.x.mul(180), p.y.mul(30), p.z.mul(180))).mul(footprint(180));
    const base = mix(rgb('#553620'), rgb('#8c6440'), grain.mul(0.7).add(fine.mul(0.3)));
    m.colorNode = mix(mix(base, rgb('#24150b'), crack.mul(0.85)), rgb('#c39a62'), seam.mul(0.55));
    m.roughnessNode = mix(float(0.42), float(0.88), crack).add(fine.mul(0.08));
    m.normalNode = bumpNormal(crack.mul(-0.006).add(fine.mul(0.0008)).add(seam.mul(0.004)));
    m.emissiveNode = rim(rgb('#ffcf8a'), 0.14);
    return m;
}

/** Cosse dorée (elle cache un souvenir) : feuille d'or sur les fibres, qui luit doucement. */
export function goldenMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.1 });
    const { height, rib, fibre } = podFibres(7);
    m.colorNode = podColor('#9a6a18', '#f0bf48', '#fff0b0', rib, fibre);
    m.roughnessNode = mix(float(0.42), float(0.2), rib);
    m.normalNode = bumpNormal(height.mul(0.6));
    const pulse = sin(time.mul(2.4)).mul(0.1).add(0.16);
    m.emissiveNode = rgb('#ff9d2e')
        .mul(pulse)
        .add(rim(rgb('#ffd27a'), 0.5));
    return m;
}

/** Éclats d'une cosse qui éclate (couleur par instance) : fibres, mats. */
export function debrisMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, side: THREE.DoubleSide });
    m.normalNode = bumpNormal(
        noise01(vec3(positionLocal.x.mul(60), positionLocal.y.mul(8), positionLocal.z.mul(60))).mul(0.004)
    );
    return m;
}

/** Balancement (vent) et frisson (frappe) d'un buisson, selon ses attributs par instance `shake` et `phase`. */
function bushMotion(): Node<'vec3'> {
    const p = positionLocal;
    const shake = (attributeFloat('shake') as Node<'float'>).toVar();
    const phase = attributeFloat('phase') as Node<'float'>;
    const sway = sin(time.mul(1.6).add(phase)).mul(0.03);
    const shiver = sin(time.mul(38).add(phase.mul(3)))
        .mul(shake)
        .mul(0.13);
    const bend = p.y.mul(p.y);
    return p.add(vec3(sway.add(shiver).mul(bend), shake.mul(-0.05).mul(p.y), shiver.mul(0.7).mul(bend)));
}

/**
 * Buisson : cartes de rameaux feuillus (la texture du sous-bois du décor), normales en volume, translucides à
 * contre-jour ; un cœur sombre et mat bouche la vue au centre. Groupes de la géométrie : cœur, cartes.
 */
export function bushMaterials(): { materials: THREE.Material[]; map: THREE.Texture } {
    const map = foliageTexture('leaf');
    const cards = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42, metalness: 0 });
    const tex = texture(map, uv()) as unknown as Node<'vec4'>;
    const albedo = tex.rgb.mul(vertexColor().rgb);
    cards.colorNode = vec4(albedo, tex.a);
    cards.roughnessNode = float(0.62);
    cards.normalNode = transformNormalToView(normalLocal);
    cards.emissiveNode = backlight(albedo.mul(vec3(1.3, 1.5, 0.7)), 1.1, 3);
    cards.positionNode = bushMotion();
    // Cœur : la même texture de feuilles, projetée autour (sans transparence), assombrie : on y voit des feuilles.
    const core = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    const p = positionLocal;
    const around = vec2(atan(p.z, p.x).mul(0.48), p.y.mul(1.6));
    const leaves = (texture(map, around) as unknown as Node<'vec4'>).rgb;
    core.colorNode = leaves.mul(vertexColor().rgb).mul(2.2);
    core.positionNode = bushMotion();
    return { materials: [core, cards], map };
}

/** Baies d'un buisson qui cache un éclat : chair translucide, peau cirée, elles luisent pour être vues. */
export function berryMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.12 });
    const spots = smoothstep(0.7, 0.85, noise01(positionLocal.mul(90))).mul(footprint(90));
    m.colorNode = mix(rgb('#e8601a'), rgb('#ffb547'), spots.mul(0.6));
    const flesh = rgb('#ff7a1a');
    const pulse = sin(time.mul(3)).mul(0.12).add(0.32);
    m.emissiveNode = subsurface(flesh, 0.9)
        .add(backlight(flesh, 1.6, 2))
        .add(rgb('#ff8a1a').mul(pulse));
    return m;
}

/** Pétales : du bleu-vert de la rosée au cœur au blanc nacré ; veloutés, nervurés, translucides. */
export function petalMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({
        roughness: 0.5,
        sheen: 0.7,
        sheenRoughness: 0.4,
        sheenColor: '#e6fffb',
        side: THREE.DoubleSide,
    });
    const p = positionLocal;
    const along = smoothstep(0, 0.6, p.z);
    const veins = pow(abs(sin(atan(p.x, p.z.add(0.05)).mul(26))), float(6)).mul(footprint(60));
    const tint = mix(rgb('#22b2c4'), rgb('#f2fbf6'), along);
    m.colorNode = tint.mul(float(1).sub(veins.mul(0.12)));
    m.normalNode = bumpNormal(veins.mul(-0.0015));
    m.emissiveNode = backlight(tint.mul(vec3(0.8, 1.1, 1.1)), 1.2, 2).add(
        rgb('#1fb7cf').mul(float(1).sub(along).mul(0.22))
    );
    return m;
}

/** Cœur de la fleur : étamines lumineuses (le signal du défi). */
export function heartMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ color: '#c6fff6', roughness: 0.35, sheen: 0.5 });
    const stamens = smoothstep(0.55, 0.8, noise01(positionLocal.mul(60)));
    m.normalNode = bumpNormal(stamens.mul(0.006));
    m.emissiveNode = rgb('#2fe2f0')
        .mul(sin(time.mul(3.4)).mul(0.35).add(1.1))
        .mul(stamens.mul(0.5).add(0.75));
    return m;
}

export function stemMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
    const p = positionLocal;
    m.colorNode = mix(rgb('#2f5a22'), rgb('#6c9a3a'), p.y.clamp(0, 1));
    m.normalNode = bumpNormal(noise01(vec3(p.x.mul(300), p.y.mul(6), p.z.mul(300))).mul(0.0008));
    m.emissiveNode = backlight(rgb('#6c9a3a'), 0.6, 3);
    return m;
}

/** Feuille de nénuphar : vert cireux, nervures rayonnantes en relief, bord plus sombre, dessous pourpre. */
export function padMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.42 });
    const p = positionLocal;
    const r = length(p.xz);
    const veins = pow(abs(sin(atan(p.z, p.x).mul(11))), float(30)).mul(smoothstep(0.06, 0.4, r));
    const mottled = noise01(vec3(p.x.mul(9), 0, p.z.mul(9)));
    const cells = noise01(vec3(p.x.mul(90), 0, p.z.mul(90))).mul(footprint(90));
    const top = mix(mix(rgb('#2f6a2b'), rgb('#6fae48'), mottled), rgb('#a8d47a'), veins.mul(0.6));
    const rimDark = smoothstep(0.42, 0.5, r);
    const upper = mix(top, rgb('#24501f'), rimDark.mul(0.6));
    m.colorNode = select(normalLocal.y.lessThan(-0.5), rgb('#5b2c35'), upper) as unknown as Node<'vec3'>;
    m.roughnessNode = mix(float(0.3), float(0.65), max(rimDark, cells.mul(0.4)));
    m.normalNode = bumpNormal(veins.mul(0.003).add(cells.mul(0.0008)));
    return m;
}

/** Écorce procédurale (sillons le long de l'axe x, mousse au sommet) : attachée à l'objet, elle ne glisse pas. */
export function barkMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 });
    const p = positionLocal;
    const around = atan(p.z, p.y);
    const furrow = noise01(vec3(p.x.mul(2.5), around.mul(5), 0.5));
    const plates = smoothstep(0.42, 0.58, furrow);
    const grain = noise01(vec3(p.x.mul(14), around.mul(24), 2));
    const bark = mix(rgb('#22170f'), rgb('#7a5536'), plates.mul(0.75).add(grain.mul(0.25)));
    const tuft = noise01(vec3(p.x.mul(9), around.mul(6), 4));
    const moss = smoothstep(0.6, 0.95, normalLocal.y).mul(smoothstep(0.55, 0.75, tuft));
    m.colorNode = mix(bark, rgb('#56782e'), moss.mul(0.7));
    m.roughnessNode = mix(float(0.97), float(0.78), plates);
    m.normalNode = bumpNormal(plates.mul(0.012).add(grain.mul(0.003)));
    return m;
}
