// Formes des objets du jeu qui réagissent, sans animation : cosse fragile côtelée, coque dure de graine (couture),
// éclats de coque (débris), buisson en cartes de feuilles autour d'un cœur sombre, baies, fleur-interrupteur (tige,
// pétales, cœur), nénuphar échancré, tronc flottant et radeau. Toutes lisses (sommets soudés, normales calculées sur
// la forme entière : aucune facette ni couture) ; les matières sont dans PlayLook.ts (réexportées ici).
// Toutes les formes sont unitaires (posées sur leur base, hauteur 1) : le rendu les étire à la taille de leur boîte.

import * as THREE from 'three/webgpu';
import { length, mix, mx_noise_float, sin, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { canopy } from './Foliage.ts';
import { rgb } from './Materials.ts';

export * from './PlayLook.ts';

const rgb3 = (h: string) => new THREE.Color(h);

/** Soude les sommets confondus (coutures de révolution comprises) et recalcule des normales lisses. */
function smooth(g: THREE.BufferGeometry): THREE.BufferGeometry {
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    const out = mergeVertices(g, 1e-5);
    g.dispose();
    out.computeVertexNormals();
    return out;
}

/** Profil tourné, hauteur 1, rayon max 0,5 ; `ribs` côtes arrondies ; `ridge` : une couture le long du plan x = 0. */
function pod(profile: (t: number) => number, ribs: number, ridge: number): THREE.BufferGeometry {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 48; i += 1) {
        const t = i / 48;
        pts.push(new THREE.Vector2(profile(t), t));
    }
    const g = new THREE.LatheGeometry(pts, 96);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const groove = ribs > 0 ? 1 - 0.08 * Math.pow(1 - Math.abs(Math.cos(a * (ribs / 2))), 2.4) : 1;
        const seam = 1 + ridge * Math.pow(Math.max(0, 1 - Math.abs(Math.cos(a)) * 7), 1.5);
        p.setX(i, p.getX(i) * groove * seam);
        p.setZ(i, p.getZ(i) * groove * seam);
    }
    return smooth(g);
}

/** Raccord doux vers la queue (sans marche) entre `from` et 1. */
const taper = (t: number, from: number, body: (t: number) => number, stalk: number) => {
    if (t <= from) return body(t);
    const u = (t - from) / (1 - from);
    const k = u * u * (3 - 2 * u);
    return body(from) * (1 - k) + stalk * k;
};

/** Cosse fragile : un fruit ligneux à sept côtes, effilé vers le haut, une petite queue. */
export const huskGeometry = () =>
    pod(
        (t) => taper(t, 0.86, (x) => Math.sin(Math.pow(x / 0.94, 0.8) * Math.PI) * 0.5 * (1 - x * 0.25) + 0.015, 0.022),
        7,
        0
    );

/** Coque dure : une graine ronde et lourde, pointue au sommet, une couture saillante. */
export const shellGeometry = () =>
    pod(
        (t) => taper(t, 0.9, (x) => Math.sqrt(Math.max(0, Math.sin(x * Math.PI))) * 0.5 * (1 - x * 0.2) + 0.01, 0.012),
        0,
        0.05
    );

/** Débris : un éclat courbe de cosse (un morceau de sphère), vu des deux côtés. */
export function debrisGeometry(): THREE.BufferGeometry {
    return new THREE.SphereGeometry(0.2, 10, 6, 0, 1.2, 0.5, 0.9);
}

/** Buisson : cartes de rameaux (comme le sous-bois) autour d'un cœur sombre ; base en 0, hauteur ~1, rayon ~0,75. */
export function bushGeometry(): THREE.BufferGeometry {
    const cards = canopy(
        0,
        0.46,
        0,
        { r: 0.68, ry: 0.46, count: 160, card: 0.6, tufts: 9 },
        rgb3('#4a6a2c'),
        rgb3('#a6c66a'),
        11
    );
    // Cœur plus petit que la couronne de cartes : il bouche la vue sans jamais dépasser dessous.
    const core = new THREE.IcosahedronGeometry(0.36, 4);
    core.scale(1, 0.72, 1);
    core.translate(0, 0.42, 0);
    const solid = core.toNonIndexed();
    core.dispose();
    const n = solid.getAttribute('position').count;
    const dark = new THREE.Color('#2e4a22');
    solid.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    solid.setAttribute(
        'color',
        new THREE.Float32BufferAttribute(
            Float32Array.from({ length: n * 3 }, (_, i) => [dark.r, dark.g, dark.b][i % 3]!),
            3
        )
    );
    solid.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(n).fill(0.2), 1));
    // Les cartes ne descendent pas sous le sol.
    const p = cards.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) p.setY(i, Math.max(0.02, p.getY(i)));
    const g = mergeGeometries([solid, cards], true)!;
    solid.dispose();
    cards.dispose();
    return g;
}

/** Baie : une sphère lisse, à peine aplatie. */
export function berryGeometry(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.07, 24, 16);
    g.scale(1, 0.92, 1);
    return g;
}

/** Cœur de la fleur : un bouton d'étamines. */
export function heartGeometry(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.16, 32, 20);
    g.scale(1, 0.8, 1);
    return g;
}

/** Tige : fine, plus large au pied, base en 0 et hauteur 1. */
export function stemGeometry(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.03, 0.055, 1, 14, 8);
    g.translate(0, 0.5, 0);
    return g;
}

/** Pétale de la fleur-interrupteur : une cuillère allongée creusée, base en (0, 0, 0), qui s'étend selon +z. */
export function petalGeometry(): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(0.5, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(0.32, 0.12, 0.62);
    g.rotateX(Math.PI);
    g.translate(0, 0.02, 0.3);
    return g;
}

/** Nénuphar : disque échancré de rayon 0,5, épais de 0,08, dessus en y = 0. */
export function padGeometry(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    const notch = 0.22;
    const n = 64;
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
        bevelSegments: 3,
        curveSegments: 4,
    });
    g.rotateX(-Math.PI / 2); // la face avant regarde vers le haut, l'épaisseur descend
    g.translate(0, -0.08, 0);
    return g;
}

/** Bouts d'un tronc : cernes clairs, aubier, écorce au bord (selon les UV du disque). */
export function ringsMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
    const d = length(uv().sub(vec2(0.5, 0.5))).mul(2);
    const wobble = mx_noise_float(vec3(uv().mul(6), 0)).mul(0.04);
    const rings = sin(d.add(wobble).mul(70)).mul(0.5).add(0.5);
    const wood = mix(rgb('#b98a55'), rgb('#e2c38f'), rings.mul(0.6).add(d.mul(0.2)));
    m.colorNode = mix(wood, rgb('#4a321e'), smoothstep(0.86, 0.95, d));
    return m;
}

/** Tronc couché selon x, longueur 1, rayon 0,5, centré (pivot du tangage). Groupes : écorce, bouts. */
export function logGeometry(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.5, 0.52, 1, 32, 6, false);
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

/** Radeau : cinq rondins liés côte à côte (selon x), deux cordes en travers ; unitaire et centré (de -0,5 à 0,5). */
export function raftGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i += 1) {
        const g = logGeometry().toNonIndexed();
        g.scale(1 - (i % 2) * 0.06, 1, 0.2);
        g.translate((i % 2) * 0.03, 0, -0.4 + i * 0.2);
        parts.push(g);
    }
    for (const x of [-0.3, 0.3])
        for (const y of [-0.5, 0.5]) {
            const rope = new THREE.CylinderGeometry(0.035, 0.035, 1.02, 10, 1, false).toNonIndexed();
            rope.rotateX(Math.PI / 2);
            rope.translate(x, y, 0);
            rope.clearGroups();
            parts.push(rope);
        }
    const g = mergeGeometries(
        parts.map((q) => {
            q.deleteAttribute('uv');
            q.clearGroups();
            return q;
        }),
        false
    )!;
    g.clearGroups();
    return g;
}
