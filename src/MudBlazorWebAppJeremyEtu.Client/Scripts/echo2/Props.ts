// Objets numérisés (Poly Haven, CC0) posés dans le décor : rochers moussus, blocs, pans de roche, souches, fougères,
// arbustes, orties, herbes folles et oseille, branches mortes. Chaque pièce d'un modèle devient un maillage instancié
// par tranche de 60 cases (un appel de dessin par pièce et par tranche ; la caméra ne dessine que ce qu'elle voit).
// Le choix de la pièce et sa place viennent de PropShapes.ts (sans Three.js), qui donne aussi leurs boîtes de
// collision aux objets solides. Les modèles arrivent après le chargement du niveau ; les plantes se balancent au vent
// (TSL), les petits couvre-sols suivent le préréglage de qualité.

import * as THREE from 'three/webgpu';
import type { UniformNode } from 'three/webgpu';
import { clamp, cos, positionGeometry, positionLocal, sin, uniform, vec3 } from 'three/tsl';
import { loadGltf, releaseGltf } from './Assets.ts';
import { PROP_KINDS, hash2, propPlacement } from './PropShapes.ts';
import type { Decor } from './Room.ts';
import { wetSurface } from './Wetness.ts';

const ROOT = new URL('../assets/echo2/polyhaven/models/', globalThis.location?.href ?? 'http://localhost/').href;

interface Piece {
    geometry: THREE.BufferGeometry;
    source: THREE.MeshStandardMaterial;
    bottom: number;
    height: number;
}

const modelUrl = (name: string) => `${ROOT}${name}/${name}.gltf`;

/** Les pièces d'un modèle, chargé par le module commun (Assets.ts : version compressée si elle existe). */
async function loadPieces(name: string): Promise<Piece[]> {
    const gltf = await loadGltf(modelUrl(name));
    const pieces: Piece[] = [];
    gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const geometry = o.geometry as THREE.BufferGeometry;
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        pieces.push({
            geometry,
            source: o.material as THREE.MeshStandardMaterial,
            bottom: box.min.y,
            height: Math.max(1e-3, box.max.y - box.min.y),
        });
    });
    return pieces;
}

/**
 * La matière d'une pièce en TSL (mêmes textures PBR que le glTF) ; pour une plante, le vent balance le haut de la
 * pièce (sa hauteur `y` dans le modèle), le pied reste planté.
 */
function propMaterial(p: Piece, time: UniformNode<'float', number>, wind: number): THREE.MeshStandardNodeMaterial {
    const s = p.source;
    if (s.map) s.map.anisotropy = 8;
    const m = new THREE.MeshStandardNodeMaterial({
        map: s.map,
        normalMap: s.normalMap,
        normalScale: s.normalScale,
        roughnessMap: s.roughnessMap,
        metalnessMap: s.metalnessMap,
        aoMap: s.aoMap,
        color: s.color,
        roughness: s.roughness,
        metalness: s.metalness,
        alphaTest: s.alphaTest || (s.transparent ? 0.5 : 0),
        side: s.side,
    });
    if (wind > 0) {
        const k = clamp(positionGeometry.y.sub(p.bottom).div(p.height), 0, 1);
        const lift = k.mul(k).mul(wind);
        const q = positionLocal;
        const wave = sin(time.mul(1.7).add(q.x.mul(0.4)).add(q.z.mul(0.3)))
            .mul(0.6)
            .add(sin(time.mul(2.9).add(q.x)).mul(0.25));
        m.positionNode = q.add(
            vec3(
                wave.mul(lift),
                0,
                cos(time.mul(1.3).add(q.z.mul(0.5)))
                    .mul(lift)
                    .mul(0.6)
            )
        );
    }
    // Sous la pluie : roche, souches et fougères foncent et luisent, moins sous les arbres (Wetness.ts).
    return wetSurface(m, { porosity: 0.6, gloss: 0.5, sheltered: true });
}

/** Part des petits couvre-sols gardés selon le préréglage (les exemplaires sont mêlés au hasard). */
const SMALL_SHARE = { low: 0.25, medium: 0.55, high: 0.85, ultra: 1 } as const;

export interface Props {
    update(time: number): void;
    setQuality(quality: keyof typeof SMALL_SHARE): void;
    dispose(): void;
}

interface Placed {
    piece: Piece;
    kind: string;
    matrices: THREE.Matrix4[];
}

const UP = new THREE.Vector3(0, 1, 0);

/** Les exemplaires de chaque pièce, par type de décor et par tranche de 60 cases. */
function place(decor: readonly Decor[], loaded: Map<string, Piece[]>): Map<string, Placed> {
    const placements = new Map<string, Placed>();
    // Ordre au hasard (déterministe) : réduire le nombre d'exemplaires éclaircit partout, pas d'un côté.
    const sorted = [...decor].sort((a, b) => hash2(a.x * 1.3, a.z) - hash2(b.x * 1.3, b.z));
    for (const d of sorted) {
        const p = propPlacement(d);
        const piece = p && loaded.get(p.model)?.[p.piece];
        if (!p || !piece) continue;
        const m = new THREE.Matrix4().compose(
            new THREE.Vector3(d.x, p.y, d.z),
            new THREE.Quaternion().setFromAxisAngle(UP, p.rot),
            new THREE.Vector3(p.scale, p.scale, p.scale)
        );
        const key = `${d.type}:${p.model}:${p.piece}:${Math.floor(d.x / 60)}`;
        const entry = placements.get(key) ?? { piece, kind: d.type, matrices: [] };
        entry.matrices.push(m);
        placements.set(key, entry);
    }
    return placements;
}

export function createProps(scene: THREE.Scene, decor: readonly Decor[]): Props {
    const group = new THREE.Group();
    scene.add(group);
    const time = uniform(0);
    const small: { mesh: THREE.InstancedMesh; total: number }[] = [];
    const materials = new Map<Piece, THREE.MeshStandardNodeMaterial>();
    const used = new Set(decor.map((d) => propPlacement(d)?.model).filter((m): m is string => !!m));
    let share: number = SMALL_SHARE.high;
    let disposed = false;
    const load = async () => {
        const loaded = new Map(await Promise.all([...used].map(async (n) => [n, await loadPieces(n)] as const)));
        if (disposed) return;
        for (const { piece, matrices, kind } of place(decor, loaded).values()) {
            const spec = PROP_KINDS[kind]!;
            let material = materials.get(piece);
            if (!material) materials.set(piece, (material = propMaterial(piece, time, spec.wind ?? 0)));
            const mesh = new THREE.InstancedMesh(piece.geometry, material, matrices.length);
            matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
            mesh.computeBoundingSphere();
            mesh.castShadow = spec.shadows;
            mesh.receiveShadow = true;
            group.add(mesh);
            if (spec.small) {
                small.push({ mesh, total: matrices.length });
                mesh.count = Math.max(1, Math.round(matrices.length * share));
            }
        }
    };
    load().catch((e: unknown) => console.warn('Echo v2 : objets du décor non chargés', e));
    return {
        update(t) {
            time.value = t;
        },
        setQuality(quality) {
            share = SMALL_SHARE[quality];
            for (const s of small) s.mesh.count = Math.max(1, Math.round(s.total * share));
        },
        dispose() {
            disposed = true;
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.InstancedMesh) o.dispose();
            });
            for (const m of materials.values()) m.dispose();
            // Géométries et textures des modèles : rendues au module commun, qui les libère.
            for (const name of used) releaseGltf(modelUrl(name));
        },
    };
}
