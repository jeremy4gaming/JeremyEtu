// Objets numérisés (Poly Haven, CC0) posés dans le décor : rochers moussus, blocs, pans de roche, souches, fougères,
// arbustes, orties, herbes folles et oseille, branches mortes. Chaque pièce d'un modèle devient un maillage instancié
// par tranche de 60 cases (un appel de dessin par pièce et par tranche ; la caméra ne dessine que ce qu'elle voit).
// Le choix de la pièce et sa place viennent de PropShapes.ts (sans Three.js), qui donne aussi leurs boîtes de
// collision aux objets solides. Les modèles arrivent après le chargement du niveau ; les plantes se balancent au vent
// (TSL), les petits couvre-sols suivent le préréglage de qualité.
// Bibliothèque par paliers (PropLoad.ts) : textures 4K / 2K / 1K selon le préréglage, rechargées au changement de
// palier ; géométrie en trois niveaux de détail, choisis par tranche selon la distance à la caméra (AssetCatalog.ts).

import * as THREE from 'three/webgpu';
import type { UniformNode } from 'three/webgpu';
import { clamp, cos, positionGeometry, positionLocal, sin, uniform, vec3 } from 'three/tsl';
import { lodFor, type Quality, type Tier } from './AssetCatalog.ts';
import { assetTier, onTierChange, releaseTexture } from './Assets.ts';
import {
    applyModelTextures,
    loadModelPieces,
    loadModelTextures,
    releaseModel,
    type ModelTextures,
    type Piece,
} from './PropLoad.ts';
import { PROP_KINDS, hash2, propPlacement } from './PropShapes.ts';
import type { Decor } from './Room.ts';
import { wetSurface } from './Wetness.ts';

/**
 * La matière d'une pièce en TSL (réglages du glTF, textures du palier posées ensuite) ; pour une plante, le vent
 * balance le haut de la pièce (sa hauteur `y` dans le modèle), le pied reste planté.
 */
function propMaterial(p: Piece, time: UniformNode<'float', number>, wind: number): THREE.MeshStandardNodeMaterial {
    const s = p.source;
    const m = new THREE.MeshStandardNodeMaterial({
        normalScale: s.normalScale,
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
    /** Temps du vent ; `eye` (caméra) choisit le niveau de détail de chaque tranche. */
    update(time: number, eye?: THREE.Vector3): void;
    setQuality(quality: Quality): void;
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

/** Une matière de modèle et les textures qu'elle tient (rendues au changement de palier). */
interface Skin {
    model: string;
    piece: Piece;
    material: THREE.MeshStandardNodeMaterial;
    held: string[];
    turn: number;
}

/** Une tranche instanciée : ses niveaux de détail et son centre (choix du niveau selon la distance). */
interface Chunk {
    mesh: THREE.InstancedMesh;
    piece: Piece;
    center: THREE.Vector3;
    radius: number;
}

export function createProps(scene: THREE.Scene, decor: readonly Decor[]): Props {
    const group = new THREE.Group();
    scene.add(group);
    const time = uniform(0);
    const small: { mesh: THREE.InstancedMesh; total: number }[] = [];
    const chunks: Chunk[] = [];
    const skins = new Map<Piece, Skin>();
    const used = new Set(decor.map((d) => propPlacement(d)?.model).filter((m): m is string => !!m));
    let share: number = SMALL_SHARE.high;
    let quality: Quality = 'high';
    let disposed = false;
    /** Textures d'une matière au palier `tier`, posées ensemble ; les précédentes sont rendues. */
    const skin = async (s: Skin, tier: Tier) => {
        const mine = ++s.turn;
        const textures: ModelTextures = await loadModelTextures(s.model, s.piece.source, tier);
        if (disposed || mine !== s.turn) return textures.urls.forEach(releaseTexture);
        applyModelTextures(s.material, textures);
        s.held.forEach(releaseTexture);
        s.held = textures.urls;
    };
    const load = async () => {
        const loaded = new Map(await Promise.all([...used].map(async (n) => [n, await loadModelPieces(n)] as const)));
        if (disposed) return;
        const tier = assetTier();
        const waits: Promise<void>[] = [];
        for (const [model, pieces] of loaded)
            for (const piece of pieces) {
                const kind = Object.keys(PROP_KINDS).find((k) => model in PROP_KINDS[k]!.models)!;
                const s: Skin = {
                    model,
                    piece,
                    material: propMaterial(piece, time, PROP_KINDS[kind]!.wind ?? 0),
                    held: [],
                    turn: 0,
                };
                skins.set(piece, s);
                waits.push(skin(s, tier));
            }
        // Les matières reçoivent leurs textures avant d'être montrées (pas de programme GPU sans texture).
        await Promise.all(waits);
        if (disposed) return;
        for (const { piece, matrices, kind } of place(decor, loaded).values()) {
            const spec = PROP_KINDS[kind]!;
            const mesh = new THREE.InstancedMesh(piece.lods[0]!, skins.get(piece)!.material, matrices.length);
            matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
            mesh.computeBoundingSphere();
            mesh.castShadow = spec.shadows;
            mesh.receiveShadow = true;
            group.add(mesh);
            const sphere = mesh.boundingSphere!;
            chunks.push({ mesh, piece, center: sphere.center.clone(), radius: sphere.radius });
            if (spec.small) {
                small.push({ mesh, total: matrices.length });
                mesh.count = Math.max(1, Math.round(matrices.length * share));
            }
        }
    };
    load().catch((e: unknown) => console.warn('Echo v2 : objets du décor non chargés', e));
    const stop = onTierChange((tier) => {
        for (const s of skins.values()) void skin(s, tier).catch(() => undefined);
    });
    return {
        update(t, eye) {
            time.value = t;
            if (!eye) return;
            for (const c of chunks) {
                const d = Math.max(0, c.center.distanceTo(eye) - c.radius);
                const geometry = c.piece.lods[lodFor(d, quality, c.piece.lods.length)]!;
                if (c.mesh.geometry !== geometry) c.mesh.geometry = geometry;
            }
        },
        setQuality(next) {
            quality = next;
            share = SMALL_SHARE[next];
            for (const s of small) s.mesh.count = Math.max(1, Math.round(s.total * share));
        },
        dispose() {
            disposed = true;
            stop();
            scene.remove(group);
            group.traverse((o) => {
                if (o instanceof THREE.InstancedMesh) o.dispose();
            });
            for (const s of skins.values()) {
                s.material.dispose();
                s.held.forEach(releaseTexture);
            }
            // Géométries des modèles : rendues au module commun, qui les libère.
            for (const name of used) releaseModel(name);
        },
    };
}
