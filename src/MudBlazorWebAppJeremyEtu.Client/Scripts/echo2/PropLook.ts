// Matières des objets fabriqués et des créatures (charte : docs/echo/matieres.md), en TSL : bois tourné des
// lanternes, papier de lanterne translucide éclairé de l'intérieur (côtes de bambou en ombre), planches du panneau,
// champignon-tremplin (chapeau charnu translucide aux verrues crème, lamelles dessous, pied fibreux), et la peau des
// Ronceurs reprise en PBR (rugosité calibrée, velours de prune, yeux vernis) sans toucher à leurs textures ni formes.

import * as THREE from 'three/webgpu';
import type { UniformNode } from 'three/webgpu';
import {
    abs,
    atan,
    float,
    materialRoughness,
    mix,
    positionLocal,
    pow,
    sin,
    smoothstep,
    time,
    uv,
    vec2,
    vec3,
    vertexColor,
} from 'three/tsl';
import { backlight, bumpNormal, footprint, noise01, rgb, rim, subsurface, woodGrain } from './Materials.ts';

/** Bois tourné et huilé (poteau, potence, chapeaux de la lanterne) : fibres le long de y. */
export function turnedWood(tone = '#6a4528'): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    const grain = woodGrain(positionLocal, 'y');
    m.colorNode = rgb(tone).mul(grain.mul(0.45).add(0.75));
    m.roughnessNode = mix(float(0.55), float(0.8), grain);
    m.normalNode = bumpNormal(grain.mul(0.0015));
    return m;
}

/**
 * Papier de lanterne : fibres, côtes de bambou ; translucide au soleil ; allumée (`lit`, 0 à 1, scintillement
 * compris), la flamme l'éclaire de l'intérieur, plus fort au milieu, les côtes restant en ombre.
 */
export function lanternPaper(lit: UniformNode<'float', number>): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ side: THREE.DoubleSide, roughness: 0.8, sheen: 0.3 });
    const p = positionLocal;
    const a = atan(p.z, p.x);
    const ribs = pow(abs(sin(a.mul(6))), float(40));
    const fibres = noise01(vec3(p.x.mul(400), p.y.mul(40), p.z.mul(400))).mul(footprint(400));
    const blotch = noise01(p.mul(18));
    const paper = mix(rgb('#ead3a4'), rgb('#f8ead0'), blotch.mul(0.6).add(fibres.mul(0.4)));
    m.colorNode = paper.mul(float(1).sub(ribs.mul(0.25)));
    m.normalNode = bumpNormal(fibres.mul(0.0003).sub(ribs.mul(0.001)));
    const middle = float(1).sub(abs(p.y).mul(2.6)).clamp(0.2, 1);
    const flame = rgb('#ffa64a').mul(lit.mul(1.7)).mul(middle);
    const through = float(1).sub(ribs.mul(0.75)).mul(blotch.mul(0.3).add(0.75));
    m.emissiveNode = flame
        .mul(through)
        .add(backlight(paper, 0.6, 3))
        .add(rgb('#ffb347').mul(0.03));
    return m;
}

/** Planches sciées du panneau (couleurs par sommet, fibres le long de u), usées et grisées. */
export function plankMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0 });
    const t = uv();
    const q = vec3(t.x.mul(3), t.y.mul(40), 0);
    const veins = smoothstep(0.35, 0.75, noise01(q.add(vec3(noise01(vec3(t.mul(4), 1)).mul(2), 0, 0))));
    const fibres = noise01(vec3(t.x.mul(30), t.y.mul(400), 2));
    const weathered = noise01(vec3(t.mul(vec2(2, 6)), 3));
    m.colorNode = vertexColor()
        .rgb.mul(mix(float(0.7), float(1.1), veins.mul(0.6).add(fibres.mul(0.4))))
        .mul(mix(float(0.85), float(1.05), weathered));
    m.roughnessNode = mix(float(0.72), float(0.9), weathered);
    m.normalNode = bumpNormal(veins.mul(0.0015).add(fibres.mul(0.0004)));
    return m;
}

/** Chapeau du champignon-tremplin : corail charnu, verrues crème en relief, humide, translucide à contre-jour. */
export function mushroomCap(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ clearcoat: 0.3, clearcoatRoughness: 0.35 });
    const p = positionLocal; // chapeau unitaire (rayon 1), mis à l'échelle
    const warts = smoothstep(0.6, 0.66, noise01(vec3(p.x.mul(4.5), p.y.mul(1.5), p.z.mul(4.5)))).mul(
        smoothstep(0.12, 0.3, p.y)
    );
    const skin = noise01(p.mul(26)).mul(footprint(26));
    const top = smoothstep(0, 0.6, p.y);
    const flesh = mix(rgb('#c8381f'), rgb('#ff6a45'), top.mul(0.7).add(skin.mul(0.3)));
    m.colorNode = mix(flesh, rgb('#fff0d4'), warts);
    m.roughnessNode = mix(float(0.42), float(0.75), warts).add(skin.mul(0.06));
    m.normalNode = bumpNormal(warts.mul(0.02).add(skin.mul(0.001)));
    m.emissiveNode = backlight(rgb('#ff6a3a'), 0.8, 2)
        .add(subsurface(rgb('#ff4a2a'), 0.5))
        .add(rim(rgb('#ffb08a'), 0.12));
    return m;
}

/** Lamelles sous le chapeau : fines arêtes rayonnantes crème rosé, mates. */
export function mushroomGills(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    const p = positionLocal;
    const a = atan(p.z, p.x);
    const gills = pow(abs(sin(a.mul(70))), float(3));
    m.colorNode = mix(rgb('#a8806a'), rgb('#f2dcc4'), gills);
    m.normalNode = bumpNormal(gills.mul(0.004));
    return m;
}

/** Pied : crème fibreux (fibres verticales), à peine translucide. */
export function mushroomStem(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    const p = positionLocal;
    const fibres = noise01(vec3(p.x.mul(60), p.y.mul(3), p.z.mul(60)));
    const fine = noise01(vec3(p.x.mul(300), p.y.mul(12), p.z.mul(300))).mul(footprint(300));
    m.colorNode = mix(rgb('#d8c8a6'), rgb('#f6eedc'), fibres.mul(0.6).add(fine.mul(0.4)));
    m.roughnessNode = mix(float(0.62), float(0.85), fibres);
    m.normalNode = bumpNormal(fibres.mul(0.003).add(fine.mul(0.0006)));
    m.emissiveNode = subsurface(rgb('#e8c8a0'), 0.3);
    return m;
}

/**
 * Peau d'un Ronceur reprise en PBR cohérent : ses textures (couleur, normales, rugosité), une rugosité ramenée dans la
 * plage « peau végétale » de la charte, un velours de prune, et des yeux vernis. Un léger liseré : c'est un ennemi.
 */
export function foeMaterial(source: THREE.MeshStandardMaterial): THREE.MeshPhysicalNodeMaterial {
    const eyes = source.name.toLowerCase().includes('eye');
    const m = new THREE.MeshPhysicalNodeMaterial({
        map: source.map,
        normalMap: source.normalMap,
        normalScale: source.normalScale.clone(),
        roughnessMap: source.roughnessMap,
        roughness: 1,
        metalness: 0,
        side: source.side,
        specularIntensity: 0.7,
        sheen: eyes ? 0 : 0.6,
        sheenColor: '#b8c8ff',
        sheenRoughness: 0.45,
        clearcoat: eyes ? 1 : 0,
        clearcoatRoughness: 0.05,
    });
    m.name = source.name;
    m.roughnessNode = eyes ? float(0.2) : mix(float(0.52), float(0.82), materialRoughness);
    const wobble = sin(time.mul(1.3)).mul(0.02).add(1);
    m.emissiveNode = eyes
        ? rim(rgb('#ffb060'), 0.1)
        : subsurface(rgb('#5a2a8a'), 0.35).add(rim(rgb('#ff7a9a'), 0.14).mul(wobble));
    return m;
}

/** Profil tourné d'un chapeau de lanterne aux arêtes arrondies (rayon `r`, épaisseur `h`). */
export function roundedDisc(r: number, h: number): THREE.LatheGeometry {
    const pts: THREE.Vector2[] = [new THREE.Vector2(0, -h / 2)];
    const e = h * 0.45;
    for (let i = 0; i <= 6; i += 1) {
        const a = -Math.PI / 2 + (i / 6) * Math.PI;
        pts.push(new THREE.Vector2(r - e + Math.cos(a) * e, Math.sin(a) * (h / 2)));
    }
    pts.push(new THREE.Vector2(0, h / 2));
    return new THREE.LatheGeometry(pts, 32);
}
