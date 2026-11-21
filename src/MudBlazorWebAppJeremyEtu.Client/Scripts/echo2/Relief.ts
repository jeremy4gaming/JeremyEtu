// Rendu du relief (champs de hauteurs, Heightfield.ts) : des tuiles de TILE × TILE cellules, chacune en quatre niveaux
// de détail choisis selon la distance (THREE.LOD : le moteur choisit à chaque image, sans allocation) ; le plus fin
// suit la surface bilinéaire de la collision (deux triangles par demi-cellule). Une jupe sous chaque bord cache les
// fissures entre tuiles de détails différents. Matière PBR en TSL : herbe sur le plat, terre par plaques et sur les
// pentes moyennes, roche (projection triplanaire) sur les pentes raides et en altitude ; anti-répétition par une
// seconde échelle et un bruit lent ; humidité sous la pluie (Wetness.ts). Ombres portées et reçues.

import * as THREE from 'three/webgpu';
import type { Node, TextureNode } from 'three/webgpu';
import {
    abs,
    float,
    mix,
    mx_noise_float,
    normalize,
    normalWorldGeometry,
    positionWorld,
    pow,
    smoothstep,
    texture,
    transformNormalToView,
    vec3,
    vec4,
} from 'three/tsl';
import { heightAt, normalAt, type Heightfield, type Normal } from './Heightfield.ts';
import type { PbrLibrary, PbrSet } from './Pbr.ts';
import { wetSurface } from './Wetness.ts';

/** Cellules par côté de tuile ; pas d'échantillonnage (en cellules) et distance d'entrée de chaque niveau. */
export const TILE = 32;
export const LEVELS: readonly { step: number; distance: number }[] = [
    { step: 0.5, distance: 0 },
    { step: 1, distance: 70 },
    { step: 2, distance: 150 },
    { step: 4, distance: 280 },
];

/** Sommets d'une tuile (pur : testé sous Node) : positions relatives au centre, normales, indices. */
export interface TileMesh {
    positions: Float32Array;
    normals: Float32Array;
    indices: Uint32Array;
    centerX: number;
    centerZ: number;
}

/**
 * Grille d'une tuile (colonnes c0…c0 + TILE, rangées r0…r0 + TILE, bornées au champ) au pas `step` cellules, plus un
 * anneau de jupe abaissé de `skirt` cases sous le bord.
 */
export function tileMesh(h: Heightfield, c0: number, r0: number, step: number, skirt: number): TileMesh {
    const maxU = h.w / h.cell;
    const maxV = h.d / h.cell;
    const u1 = Math.min(c0 + TILE, maxU);
    const v1 = Math.min(r0 + TILE, maxV);
    const nu = Math.max(1, Math.ceil((u1 - c0) / step)) + 1;
    const nv = Math.max(1, Math.ceil((v1 - r0) / step)) + 1;
    const cx = h.x + ((c0 + u1) / 2) * h.cell;
    const cz = h.z + ((r0 + v1) / 2) * h.cell;
    // Grille élargie d'un anneau (la jupe) : (nu + 2) × (nv + 2).
    const W = nu + 2;
    const D = nv + 2;
    const positions = new Float32Array(W * D * 3);
    const normals = new Float32Array(W * D * 3);
    const n: Normal = { x: 0, y: 1, z: 0 };
    for (let j = 0; j < D; j += 1) {
        const jj = Math.min(nv - 1, Math.max(0, j - 1));
        const z = h.z + Math.min(v1, r0 + jj * step) * h.cell;
        for (let i = 0; i < W; i += 1) {
            const ii = Math.min(nu - 1, Math.max(0, i - 1));
            const x = h.x + Math.min(u1, c0 + ii * step) * h.cell;
            const ring = i === 0 || j === 0 || i === W - 1 || j === D - 1;
            const k = (j * W + i) * 3;
            positions[k] = x - cx;
            positions[k + 1] = heightAt(h, x, z) - (ring ? skirt : 0);
            positions[k + 2] = z - cz;
            normalAt(h, x, z, n);
            normals[k] = n.x;
            normals[k + 1] = n.y;
            normals[k + 2] = n.z;
        }
    }
    const indices = new Uint32Array((W - 1) * (D - 1) * 6);
    let q = 0;
    for (let j = 0; j < D - 1; j += 1)
        for (let i = 0; i < W - 1; i += 1) {
            const a = j * W + i;
            const b = a + 1;
            const c = a + W;
            const d = c + 1;
            // Face vers le haut (sens trigonométrique vu de dessus, y vers le haut).
            indices.set([a, c, b, b, c, d], q);
            q += 6;
        }
    return { positions, normals, indices, centerX: cx, centerZ: cz };
}

function geometryOf(t: TileMesh): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(t.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(t.normals, 3));
    g.setIndex(new THREE.BufferAttribute(t.indices, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
}

/** Une texture d'attente de la bibliothèque PBR, suivie pour passer à la vraie dès qu'elle arrive. */
interface Watched {
    node: TextureNode;
    set: PbrSet;
    key: keyof PbrSet;
}

/** Matière du relief (TSL). `watch` reçoit les nœuds de texture à tenir à jour. */
function reliefMaterial(pbr: PbrLibrary, watch: Watched[]): THREE.MeshStandardNodeMaterial {
    const grass = pbr.get('leafy_grass');
    const dirt = pbr.get('forest_ground_04');
    const rock = pbr.get('cliff_side');
    const tex = (set: PbrSet, key: keyof PbrSet, uv: Node<'vec2'>): Node<'vec4'> => {
        const node = texture(set[key], uv);
        watch.push({ node, set, key });
        return node as unknown as Node<'vec4'>;
    };
    const n = normalWorldGeometry;
    const p = positionWorld;
    const macro = mx_noise_float(p.xz.mul(0.031)).mul(0.5).add(0.5);
    const fine = mx_noise_float(p.xz.mul(0.27));
    // Poids : roche sur les pentes raides et en altitude ; terre par plaques et sur les pentes moyennes ; herbe ailleurs.
    const steep = float(1).sub(smoothstep(0.64, 0.8, n.y.add(fine.mul(0.04))));
    const high = smoothstep(55, 95, p.y.add(macro.mul(14)));
    const rockW = steep.max(high.mul(0.7));
    const dirtW = smoothstep(0.66, 0.86, macro.add(float(0.9).sub(n.y).mul(1.6)).add(fine.mul(0.06))).mul(
        float(1).sub(rockW)
    );
    // Projection du dessus, à deux échelles (anti-répétition).
    const near = p.xz.mul(0.21);
    const far = p.xz.mul(0.053);
    const top = (set: PbrSet, key: keyof PbrSet) => mix(tex(set, key, near), tex(set, key, far), macro.mul(0.45));
    const w0 = pow(abs(n), vec3(4));
    const w = w0.div(w0.x.add(w0.y).add(w0.z));
    const s = 0.12;
    const tri = (key: keyof PbrSet) =>
        tex(rock, key, p.zy.mul(s))
            .mul(w.x)
            .add(tex(rock, key, p.xz.mul(s)).mul(w.y))
            .add(tex(rock, key, p.xy.mul(s)).mul(w.z));
    const flat = (key: keyof PbrSet) => mix(top(grass, key), tex(dirt, key, near.mul(0.8)), dirtW);
    // L'herbe photographiée tire sur le brun : ravivée vers le vert-jade de la charte (plus clair par plaques).
    const lush = mix(vec3(0.78, 1.08, 0.62), vec3(0.9, 1.12, 0.7), macro);
    const meadow = mix(top(grass, 'map').rgb.mul(lush), tex(dirt, 'map', near.mul(0.8)).rgb, dirtW);
    const albedo = mix(vec4(meadow, 1), tri('map'), rockW);
    const tint = mix(vec3(0.92, 1.0, 0.9), vec3(1.06, 1.0, 0.94), macro);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    m.colorNode = vec4(albedo.rgb.mul(tint), 1);
    m.roughnessNode = mix(flat('rough'), tri('rough'), rockW).g.mul(0.95).add(0.05);
    // Normales : relief des textures ajouté à la normale du terrain (méthode « UDN »), dessus et triplanaire.
    const unpack = (c: Node<'vec4'>) => c.xyz.mul(2).sub(1);
    const nTop = unpack(flat('normal'));
    const topN = vec3(nTop.x.add(n.x), abs(nTop.z).mul(n.y), nTop.y.add(n.z));
    const nX = unpack(tex(rock, 'normal', p.zy.mul(s)));
    const nY = unpack(tex(rock, 'normal', p.xz.mul(s)));
    const nZ = unpack(tex(rock, 'normal', p.xy.mul(s)));
    const rockN = vec3(abs(nX.z).mul(n.x), nX.y.add(n.y), nX.x.add(n.z))
        .mul(w.x)
        .add(vec3(nY.x.add(n.x), abs(nY.z).mul(n.y), nY.y.add(n.z)).mul(w.y))
        .add(vec3(nZ.x.add(n.x), nZ.y.add(n.y), abs(nZ.z).mul(n.z)).mul(w.z));
    m.normalNode = transformNormalToView(normalize(mix(topN, rockN, rockW)));
    wetSurface(m, { porosity: 0.7, gloss: 0.32, upward: true });
    return m;
}

export interface ReliefView {
    readonly group: THREE.Group;
    /** Passe aux vraies textures dès qu'elles arrivent (à chaque image : quelques comparaisons). */
    update(): void;
    dispose(): void;
}

/** Ajoute le relief à la scène : une LOD par tuile, une matière partagée. */
export function createRelief(scene: THREE.Scene, fields: readonly Heightfield[], pbr: PbrLibrary): ReliefView {
    const group = new THREE.Group();
    group.name = 'relief';
    const watch: Watched[] = [];
    const material = reliefMaterial(pbr, watch);
    const geometries: THREE.BufferGeometry[] = [];
    for (const h of fields) {
        const cols = Math.ceil(h.w / h.cell);
        const rows = Math.ceil(h.d / h.cell);
        for (let r0 = 0; r0 < rows; r0 += TILE)
            for (let c0 = 0; c0 < cols; c0 += TILE) {
                const lod = new THREE.LOD();
                for (const level of LEVELS) {
                    const t = tileMesh(h, c0, r0, level.step, h.cell * level.step * 1.5 + 0.4);
                    const g = geometryOf(t);
                    geometries.push(g);
                    const mesh = new THREE.Mesh(g, material);
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    lod.addLevel(mesh, level.distance, 0.08);
                    lod.position.set(t.centerX, 0, t.centerZ);
                }
                group.add(lod);
            }
    }
    scene.add(group);
    return {
        group,
        update() {
            for (let i = 0; i < watch.length; i += 1) {
                const w = watch[i]!;
                const real = w.set[w.key];
                if (w.node.value !== real) w.node.value = real;
            }
        },
        dispose() {
            scene.remove(group);
            for (const g of geometries) g.dispose();
            material.dispose();
        },
    };
}
