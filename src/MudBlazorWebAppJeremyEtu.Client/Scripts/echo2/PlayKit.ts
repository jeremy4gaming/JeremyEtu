// Formes et matières (TSL, WebGPU) des objets du jeu qui réagissent, sans animation : cosse fragile côtelée, coque
// dure de graine (couture, craquelures), cosse dorée vernie, éclats de cosse (débris), buisson feuillu et ses baies,
// fleur-interrupteur (tige, pétales, cœur lumineux), nénuphar échancré (nervures), tronc flottant et radeau (écorce
// procédurale, attachée à l'objet : elle ne glisse pas quand il bouge, cernes aux bouts).
// Toutes les formes sont unitaires (posées sur leur base, hauteur 1) : le rendu les étire à la taille de leur boîte.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    atan,
    attribute,
    color,
    cos,
    float,
    length,
    mix,
    mx_noise_float,
    normalize,
    normalLocal,
    positionLocal,
    pow,
    select,
    sin,
    smoothstep,
    time,
    transformNormalToView,
    uv,
    vec2,
    vec3,
} from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const attributeFloat = (name: string) => attribute<'float'>(name, 'float');

/** Profil tourné, hauteur 1, rayon max 0,5 ; `ribs` côtes ; `ridge` : une couture le long du plan x = 0. */
function pod(profile: (t: number) => number, ribs: number, ridge: number): THREE.BufferGeometry {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i += 1) {
        const t = i / 24;
        pts.push(new THREE.Vector2(profile(t), t));
    }
    const g = new THREE.LatheGeometry(pts, 48);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const groove = ribs > 0 ? 1 - 0.09 * Math.pow(1 - Math.abs(Math.cos(a * (ribs / 2))), 2) : 1;
        const seam = 1 + ridge * Math.max(0, 1 - Math.abs(Math.cos(a)) * 9);
        p.setX(i, p.getX(i) * groove * seam);
        p.setZ(i, p.getZ(i) * groove * seam);
    }
    g.computeVertexNormals();
    return g;
}

/** Cosse fragile : un fruit ligneux à sept côtes, effilé vers le haut, une petite queue. */
export const huskGeometry = () =>
    pod((t) => (t > 0.94 ? 0.03 : Math.sin(Math.pow(t / 0.94, 0.8) * Math.PI) * 0.5 * (1 - t * 0.25) + 0.015), 7, 0);

/** Coque dure : une graine ronde et lourde, pointue au sommet, une couture saillante. */
export const shellGeometry = () =>
    pod((t) => Math.sqrt(Math.max(0, Math.sin(t * Math.PI))) * 0.5 * (1 - t * 0.2) + 0.01, 0, 0.06);

/** Grain fibreux d'une cosse ou d'une coque, couleur selon les côtes et la hauteur. */
function podColor(dark: string, base: string, light: string, ribs: number): Node<'vec3'> {
    const p = positionLocal;
    const a = atan(p.z, p.x);
    const rib = ribs > 0 ? abs(cos(a.mul(ribs / 2))) : float(1);
    const fibre = mx_noise_float(vec3(p.x.mul(22), p.y.mul(2.5), p.z.mul(22)))
        .mul(0.5)
        .add(0.5);
    const c = mix(color(dark), color(base), smoothstep(0.1, 0.7, rib).mul(0.6).add(fibre.mul(0.4)));
    return mix(c, color(light), smoothstep(0.55, 1, p.y).mul(0.45));
}

export function huskMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.72, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    m.colorNode = podColor('#5a3920', '#a5703f', '#d6a466', 7);
    return m;
}

/** Coque : brun de noix, craquelures sombres, couture plus claire, vernis léger. */
export function shellMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.3 });
    const p = positionLocal;
    const n = mx_noise_float(p.mul(9));
    const crack = float(1).sub(smoothstep(0, 0.07, abs(n)));
    const seam = float(1).sub(smoothstep(0.02, 0.08, abs(p.x)));
    const base = mix(color('#5b3b22'), color('#86603a'), mx_noise_float(p.mul(3)).mul(0.5).add(0.5));
    m.colorNode = mix(mix(base, color('#2a190d'), crack.mul(0.8)), color('#c39a62'), seam.mul(0.6));
    m.roughnessNode = mix(float(0.5), float(0.85), crack);
    return m;
}

/** Cosse dorée (elle cache un souvenir) : or vernis, qui luit doucement. */
export function goldenMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 0.75,
        roughness: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
    });
    m.colorNode = podColor('#a8741c', '#f2c14a', '#fff0b0', 7);
    m.emissiveNode = color('#ff9d2e').mul(sin(time.mul(2.4)).mul(0.12).add(0.18));
    return m;
}

/** Débris : un éclat courbe de cosse (un morceau de sphère), vu des deux côtés. */
export function debrisGeometry(): THREE.BufferGeometry {
    return new THREE.SphereGeometry(0.2, 5, 3, 0, 1.2, 0.5, 0.9);
}

/** Buisson : touffe de boules de feuilles bosselées, base en 0, hauteur ~1, rayon ~0,75. */
export function bushGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const blobs: [number, number, number, number][] = [
        [0, 0.45, 0, 0.5],
        [0.38, 0.35, 0.1, 0.36],
        [-0.36, 0.33, -0.08, 0.38],
        [0.05, 0.32, 0.38, 0.34],
        [-0.08, 0.36, -0.38, 0.35],
        [0.12, 0.75, 0.05, 0.32],
    ];
    for (const [x, y, z, r] of blobs) {
        const g = new THREE.IcosahedronGeometry(r, 4);
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i += 1) {
            const k = 1 + Math.sin(p.getX(i) * 9 + p.getZ(i) * 7) * Math.cos(p.getY(i) * 8) * 0.1;
            p.setXYZ(i, p.getX(i) * k + x, Math.max(0, p.getY(i) * k + y), p.getZ(i) * k + z);
        }
        g.deleteAttribute('uv');
        parts.push(g);
    }
    // Sommets soudés : normales lissées (le relief des feuilles vient de la matière).
    const g = mergeVertices(mergeGeometries(parts)!, 1e-4);
    g.computeVertexNormals();
    return g;
}

/**
 * Feuillage du buisson : verts variés, reflets plus clairs au sommet ; `shake` (attribut par instance, 0 à 1) le fait
 * frissonner, le vent le berce.
 */
export function bushMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 });
    const p = positionLocal;
    const leaves = mx_noise_float(p.mul(11)).mul(0.5).add(0.5);
    const patch = mx_noise_float(p.mul(2.5)).mul(0.5).add(0.5);
    const c = mix(color('#24461c'), color('#5f8f34'), leaves.mul(0.7).add(patch.mul(0.3)));
    m.colorNode = mix(c, color('#9cbc55'), smoothstep(0.6, 1.1, p.y).mul(0.4)).mul(leaves.mul(0.5).add(0.6));
    // Relief de feuilles : la normale est bousculée par un bruit fin (des milliers de petites faces).
    const q = p.mul(16);
    const jitter = vec3(mx_noise_float(q), mx_noise_float(q.add(7.1)), mx_noise_float(q.add(13.7)));
    m.normalNode = transformNormalToView(normalize(normalLocal.add(jitter.mul(0.9))));
    m.roughnessNode = mix(float(0.55), float(0.9), leaves);
    // Translucidité suggérée : le haut, éclairé à travers, luit un peu.
    m.emissiveNode = color('#3c5a16').mul(smoothstep(0.4, 1.1, p.y).mul(0.18));
    const shake = (attributeFloat('shake') as Node<'float'>).toVar();
    const phase = attributeFloat('phase') as Node<'float'>;
    const sway = sin(time.mul(1.6).add(phase)).mul(0.03);
    const shiver = sin(time.mul(38).add(phase.mul(3)))
        .mul(shake)
        .mul(0.13);
    const bend = p.y.mul(p.y);
    m.positionNode = p.add(vec3(sway.add(shiver).mul(bend), shake.mul(-0.05).mul(p.y), shiver.mul(0.7).mul(bend)));
    return m;
}

/** Baies lumineuses d'un buisson qui cache un éclat. */
export function berryMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ color: '#ffb23d', roughness: 0.25, clearcoat: 1 });
    m.emissiveNode = color('#ff8a1a').mul(sin(time.mul(3)).mul(0.2).add(0.55));
    return m;
}

/** Pétale de la fleur-interrupteur : une cuillère allongée, base en (0, 0, 0), qui s'étend selon +z. */
export function petalGeometry(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(0.32, 0.12, 0.62);
    g.rotateX(Math.PI);
    g.translate(0, 0.02, 0.3);
    return g;
}

/** Pétales : du blanc nacré au bleu-vert de la rosée vers le cœur ; ils s'éclairent quand le défi tourne. */
export function petalMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({
        roughness: 0.45,
        sheen: 1,
        sheenColor: '#d8fff8',
        side: THREE.DoubleSide,
    });
    const along = smoothstep(0, 0.6, positionLocal.z);
    m.colorNode = mix(color('#26b8c8'), color('#f2fbf6'), along);
    m.emissiveNode = color('#1fb7cf').mul(float(1).sub(along).mul(0.25));
    return m;
}

export function heartMaterial(): THREE.MeshPhysicalNodeMaterial {
    const m = new THREE.MeshPhysicalNodeMaterial({ color: '#c6fff6', roughness: 0.2, clearcoat: 1 });
    m.emissiveNode = color('#2fe2f0').mul(sin(time.mul(3.4)).mul(0.35).add(1.1));
    return m;
}

export function stemMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 });
    m.colorNode = mix(color('#2f5a22'), color('#6c9a3a'), positionLocal.y.clamp(0, 1));
    return m;
}

/** Nénuphar : disque échancré de rayon 0,5, épais de 0,08, dessus en y = 0. */
export function padGeometry(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    const notch = 0.22;
    const n = 40;
    shape.moveTo(0, 0);
    for (let i = 0; i <= n; i += 1) {
        const a = notch + (i / n) * (Math.PI * 2 - notch * 2);
        const r = 0.5 * (1 + Math.sin(a * 7) * 0.015);
        shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    shape.lineTo(0, 0);
    const g = new THREE.ExtrudeGeometry(shape, {
        depth: 0.08,
        bevelEnabled: true,
        bevelSize: 0.015,
        bevelThickness: 0.015,
        bevelSegments: 2,
        curveSegments: 4,
    });
    g.rotateX(-Math.PI / 2); // la face avant regarde vers le haut, l'épaisseur descend
    g.translate(0, -0.08, 0);
    return g;
}

/** Feuille de nénuphar : vert cireux, nervures rayonnantes, bord plus sombre, dessous pourpre. */
export function padMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.42 });
    const p = positionLocal;
    const r = length(p.xz);
    const veins = pow(abs(sin(atan(p.z, p.x).mul(11))), float(30)).mul(smoothstep(0.06, 0.4, r));
    const mottled = mx_noise_float(vec3(p.x.mul(9), 0, p.z.mul(9)))
        .mul(0.5)
        .add(0.5);
    const top = mix(mix(color('#2f6a2b'), color('#6fae48'), mottled), color('#a8d47a'), veins.mul(0.6));
    const rim = smoothstep(0.42, 0.5, r);
    const upper = mix(top, color('#24501f'), rim.mul(0.6));
    m.colorNode = select(normalLocal.y.lessThan(-0.5), color('#5b2c35'), upper) as unknown as Node<'vec3'>;
    m.roughnessNode = mix(float(0.35), float(0.7), rim);
    return m;
}

/** Écorce procédurale (sillons le long de l'axe x, mousse au sommet) : attachée à l'objet, elle ne glisse pas. */
export function barkMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 });
    const p = positionLocal;
    const around = atan(p.z, p.y);
    // Sillons longs (selon l'axe), plaques d'écorce, grain fin ; mousse en petites touffes sur le dessus.
    const furrow = mx_noise_float(vec3(p.x.mul(2.5), around.mul(5), 0.5))
        .mul(0.5)
        .add(0.5);
    const plates = smoothstep(0.42, 0.58, furrow);
    const grain = mx_noise_float(vec3(p.x.mul(14), around.mul(24), 2))
        .mul(0.5)
        .add(0.5);
    const bark = mix(color('#22170f'), color('#7a5536'), plates.mul(0.75).add(grain.mul(0.25)));
    const tuft = mx_noise_float(vec3(p.x.mul(9), around.mul(6), 4))
        .mul(0.5)
        .add(0.5);
    const moss = smoothstep(0.6, 0.95, normalLocal.y).mul(smoothstep(0.55, 0.75, tuft));
    m.colorNode = mix(bark, color('#56782e'), moss.mul(0.7));
    m.roughnessNode = mix(float(0.97), float(0.78), plates);
    return m;
}

/** Bouts d'un tronc : cernes clairs, aubier, écorce au bord (selon les UV du disque). */
export function ringsMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
    const d = length(uv().sub(vec2(0.5, 0.5))).mul(2);
    const wobble = mx_noise_float(vec3(uv().mul(6), 0)).mul(0.04);
    const rings = sin(d.add(wobble).mul(70)).mul(0.5).add(0.5);
    const wood = mix(color('#b98a55'), color('#e2c38f'), rings.mul(0.6).add(d.mul(0.2)));
    m.colorNode = mix(wood, color('#4a321e'), smoothstep(0.86, 0.95, d));
    return m;
}

/** Tronc couché selon x, longueur 1, rayon 0,5, centré (pivot du tangage). Groupes : écorce, bouts. */
export function logGeometry(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.5, 0.52, 1, 18, 4, false);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const r = Math.hypot(p.getX(i), p.getZ(i));
        if (r < 0.3) continue;
        const k = 1 + Math.sin(p.getY(i) * 9 + Math.atan2(p.getZ(i), p.getX(i)) * 5) * 0.025;
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    g.rotateZ(Math.PI / 2);
    return g;
}

/** Radeau : cinq rondins liés côte à côte (selon x), deux liens ; unitaire et centré (de -0,5 à 0,5). */
export function raftGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i += 1) {
        const g = logGeometry().toNonIndexed();
        g.scale(1 - (i % 2) * 0.06, 1, 0.2);
        g.translate((i % 2) * 0.03, 0, -0.4 + i * 0.2);
        parts.push(g);
    }
    for (const x of [-0.3, 0.3]) {
        const band = new THREE.BoxGeometry(0.06, 1.04, 1.02).toNonIndexed();
        band.translate(x, 0, 0);
        band.clearGroups();
        band.addGroup(0, band.getAttribute('position').count, 0);
        parts.push(band);
    }
    const g = mergeGeometries(
        parts.map((q) => {
            q.deleteAttribute('uv');
            return q;
        }),
        false
    )!;
    g.clearGroups();
    return g;
}
