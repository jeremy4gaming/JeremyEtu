// Matières des créatures du monde ouvert (TSL) : mousse veloutée (moussins, dos du gardien), pierre polie au lichen
// (galets), plumage de roseau (flûtiaux), bogue de châtaigne lumineuse de l'intérieur (lanterniers), écorce dressée
// (gardien), yeux vernis. Toutes originales ; réalistes et lisibles (sheen, translucidité, liseré léger).

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { atan, float, mix, positionLocal, pow, sin, smoothstep, time, vec3 } from 'three/tsl';
import { bumpNormal, noise01, rgb, rim, subsurface } from './Materials.ts';

/** Mousse veloutée : touffes, bouts plus clairs, translucide au soleil. `glow` : la mousse s'allume (gardien). */
export function mossMaterial(dark: string, light: string, glow?: Node<'float'>): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.9, sheen: 1, sheenRoughness: 0.55, sheenColor: light });
    const p = positionLocal;
    const tuft = noise01(p.mul(14));
    const patch = noise01(p.mul(3.2).add(4.1));
    m.colorNode = mix(rgb(dark), rgb(light), tuft.mul(0.6).add(patch.mul(0.4)));
    m.normalNode = bumpNormal(tuft.mul(0.02));
    const base = subsurface(rgb(light), 0.25).add(rim(rgb(light), 0.25, 3));
    const pulse = sin(time.mul(7)).mul(0.3).add(0.7);
    m.emissiveNode = glow ? base.add(rgb('#b8ff6a').mul(glow.mul(pulse).mul(tuft.add(0.3)).mul(2.2))) : base;
    return m;
}

/** Pierre polie et lichen (galets). */
export function pebbleMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.45, clearcoat: 0.25, clearcoatRoughness: 0.5 });
    const p = positionLocal;
    const grain = noise01(p.mul(9));
    const lichen = smoothstep(0.6, 0.75, noise01(p.mul(4).add(2.7)));
    m.colorNode = mix(mix(rgb('#6f7378'), rgb('#a4a39b'), grain), rgb('#c9c46a'), lichen.mul(0.7));
    m.normalNode = bumpNormal(grain.mul(0.006).add(lichen.mul(0.01)));
    m.emissiveNode = rim(rgb('#dfe6ea'), 0.2, 3);
    return m;
}

/** Plumage de roseau (flûtiaux) : barbes fines, dos bleu-vert, ventre crème, reflets. */
export function featherMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({
        roughness: 0.55,
        sheen: 0.8,
        sheenColor: '#bff4ff',
        sheenRoughness: 0.3,
    });
    const p = positionLocal;
    const barb = sin(atan(p.z, p.x).mul(60).add(p.y.mul(40)))
        .mul(0.5)
        .add(0.5);
    const belly = smoothstep(0.02, -0.14, p.y);
    m.colorNode = mix(mix(rgb('#1f6f78'), rgb('#3fa7a0'), barb.mul(0.5)), rgb('#efe2c4'), belly.mul(0.8));
    m.normalNode = bumpNormal(barb.mul(0.004));
    m.emissiveNode = rim(rgb('#c8fff6'), 0.3, 3);
    return m;
}

/** Bogue lumineuse (lanterniers) : piquants sombres, braise qui luit par les fentes. */
export function huskLanternMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.75 });
    const p = positionLocal;
    const spikes = noise01(p.mul(22));
    const slit = smoothstep(0.7, 0.86, noise01(vec3(atan(p.z, p.x).mul(3), p.y.mul(6), 1.3)));
    m.colorNode = mix(rgb('#3d2a17'), rgb('#7d5a2f'), spikes);
    m.normalNode = bumpNormal(spikes.mul(0.02));
    const flicker = sin(time.mul(9).add(p.y.mul(7)))
        .mul(0.15)
        .add(0.85);
    m.emissiveNode = rgb('#ffb347')
        .mul(slit.mul(flicker).mul(3.5))
        .add(subsurface(rgb('#ff9a3a'), 0.2));
    return m;
}

/** Écorce dressée (gardien) : plaques verticales, sillons profonds. */
export function trunkMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93 });
    const p = positionLocal;
    const around = atan(p.z, p.x);
    const furrow = noise01(vec3(around.mul(5), p.y.mul(1.6), 0.5));
    const plates = smoothstep(0.4, 0.6, furrow);
    const grain = noise01(vec3(around.mul(30), p.y.mul(9), 2));
    m.colorNode = mix(rgb('#1f150d'), rgb('#6d4c30'), plates.mul(0.75).add(grain.mul(0.25)));
    m.roughnessNode = mix(float(0.97), float(0.8), plates);
    m.normalNode = bumpNormal(plates.mul(0.03).add(grain.mul(0.006)));
    return m;
}

/** Œil vernis : blanc nacré, iris coloré et pupille (devant : z local) ; `glow` : l'iris luit (multiplié par `gain`). */
export function eyeMaterial(iris: string, glow = 0, gain?: Node<'float'>): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    const front = positionLocal.z.div(positionLocal.length().max(1e-4));
    const irisMask = smoothstep(0.72, 0.8, front);
    const pupil = smoothstep(0.9, 0.94, front);
    m.colorNode = mix(mix(rgb('#f4f1ea'), rgb(iris), irisMask), rgb('#0b0a08'), pupil);
    const lit = rgb(iris).mul(irisMask.mul(pow(front.max(0), float(2))).mul(glow));
    if (glow > 0) m.emissiveNode = gain ? lit.mul(gain) : lit;
    return m;
}

/** Bec, pattes, cornes : matière lisse à teinte unie. */
export function plainMaterial(color: string, roughness = 0.6): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness });
    m.colorNode = rgb(color).mul(noise01(positionLocal.mul(20)).mul(0.15).add(0.92));
    return m;
}
