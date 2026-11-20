// Objets numérisés (Poly Haven, CC0) posés dans le décor : rochers moussus, fougères et souches. Chaque pièce d'un
// modèle devient un maillage instancié (un appel de dessin par pièce, quel que soit le nombre d'exemplaires). Les
// modèles arrivent après le chargement du niveau : ils remplacent alors les rochers et fougères générés.

import * as THREE from 'three/webgpu';
import type { Decor } from './Room.ts';
import { noise } from './Terrain.ts';

const ROOT = new URL('../assets/echo2/polyhaven/models/', globalThis.location?.href ?? 'http://localhost/').href;

/** Types de décor pris en charge, et comment y poser un modèle. */
interface Kind {
    models: string[];
    /** Échelle du modèle pour une décoration d'échelle 1. */
    scale: number;
    /** Enfoncement dans le sol (en proportion de la hauteur du modèle). */
    sink: number;
    shadows: boolean;
}

const KINDS: Record<string, Kind> = {
    rock: { models: ['rock_moss_set_01', 'rock_moss_set_02', 'tree_stump_01'], scale: 0.5, sink: 0.3, shadows: true },
    fern: { models: ['fern_02'], scale: 1.5, sink: 0.05, shadows: false },
};

/** Les types de décor que ce module remplace (Nature ne les génère plus). */
export const PROP_TYPES = new Set(Object.keys(KINDS));

interface Piece {
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    /** Bas de la pièce (y min). */
    bottom: number;
    height: number;
}

async function loadPieces(name: string): Promise<Piece[]> {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(`${ROOT}${name}/${name}.gltf`);
    const pieces: Piece[] = [];
    gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const geometry = o.geometry as THREE.BufferGeometry;
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const material = o.material as THREE.MeshStandardMaterial;
        if (material.map) material.map.anisotropy = 4;
        pieces.push({ geometry, material, bottom: box.min.y, height: box.max.y - box.min.y });
    });
    return pieces;
}

export interface Props {
    dispose(): void;
}

export function createProps(scene: THREE.Scene, decor: readonly Decor[]): Props {
    const group = new THREE.Group();
    scene.add(group);
    let disposed = false;
    const load = async () => {
        const names = [...new Set(Object.values(KINDS).flatMap((k) => k.models))];
        const loaded = new Map(await Promise.all(names.map(async (n) => [n, await loadPieces(n)] as const)));
        if (disposed) return;
        // Pour chaque pièce : la liste des matrices de ses exemplaires.
        const placements = new Map<Piece, { matrices: THREE.Matrix4[]; shadows: boolean }>();
        for (const d of decor) {
            const kind = KINDS[d.type];
            if (!kind) continue;
            const h = noise(d.x * 3.1, d.z * 2.7);
            const model = kind.models[Math.floor(h * 997) % kind.models.length]!;
            const pieces = loaded.get(model)!;
            const piece = pieces[Math.floor(noise(d.z * 1.9, d.x * 4.3) * 991) % pieces.length]!;
            const s = (d.scale ?? 1) * kind.scale * (model === 'tree_stump_01' ? 1.3 : 1);
            const y = d.y - piece.bottom * s - piece.height * s * kind.sink;
            const m = new THREE.Matrix4().compose(
                new THREE.Vector3(d.x, y, d.z),
                new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.rot ?? h * 6.28),
                new THREE.Vector3(s, s, s)
            );
            const entry = placements.get(piece) ?? { matrices: [], shadows: kind.shadows };
            entry.matrices.push(m);
            placements.set(piece, entry);
        }
        for (const [piece, { matrices, shadows }] of placements) {
            const mesh = new THREE.InstancedMesh(piece.geometry, piece.material, matrices.length);
            matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
            mesh.computeBoundingSphere();
            mesh.castShadow = shadows;
            mesh.receiveShadow = true;
            group.add(mesh);
        }
    };
    load().catch((e: unknown) => console.warn('Echo v2 : objets du décor non chargés', e));
    return {
        dispose() {
            disposed = true;
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.InstancedMesh) {
                    o.geometry.dispose();
                    const m = o.material as THREE.MeshStandardMaterial;
                    m.map?.dispose();
                    m.normalMap?.dispose();
                    m.roughnessMap?.dispose();
                    m.dispose();
                }
            });
        },
    };
}
