import * as THREE from 'three/webgpu';
import type { BuildContext } from './Context.ts';

// L'allure propre de chaque espèce qui emprunte encore le modèle d'une autre (voir LOOKS_LIKE dans Creatures.ts) :
// une rotation de teinte de sa peinture et des proportions à elle. Le Pinceur est un crabe corail large et plat, le
// Bourdon un insecte dodu, la Nuée un gros nuage violet… En attendant un modèle Blender par espèce, on ne confond plus
// deux ennemis d'un coup d'œil. Les yeux gardent leurs couleurs (matériau `eyes`).
export interface SpeciesLook {
    // Rotation de teinte (degrés), saturation et luminosité appliquées à la peinture du modèle.
    hue: number;
    saturate?: number;
    brightness?: number;
    // Proportions : longueur, hauteur, largeur.
    scale?: readonly [number, number, number];
}

export const SPECIES_LOOKS: Readonly<Record<string, SpeciesLook>> = Object.freeze({
    semeur: { hue: -105, saturate: 0.9, scale: [0.95, 0.85, 0.95] },
    bourdon: { hue: 18, saturate: 1.35, brightness: 0.92, scale: [1.3, 1.2, 1.3] },
    pinceur: { hue: 150, saturate: 1.25, scale: [1.3, 0.72, 1.3] },
    sauteur: { hue: 150, saturate: 1.1, scale: [1.15, 0.85, 0.8] },
    nuee: { hue: 225, saturate: 0.55, brightness: 1.15, scale: [1.9, 1.25, 1.6] },
    givreur: { hue: 175, saturate: 0.8, brightness: 1.15, scale: [1, 1.08, 1] },
    // Les boss qui empruntent le Gardien-racine : machine de cuivre verdi, cœur d'orage indigo.
    'vanne-mere': { hue: 140, saturate: 0.9, scale: [1.08, 1, 1.08] },
    'coeur-orage': { hue: 215, saturate: 1.1, brightness: 1.1, scale: [1, 1.1, 1] },
});

const recoloured = new WeakMap<THREE.Texture, Map<string, THREE.Texture>>();

function recolour(ctx: BuildContext, source: THREE.Texture, look: SpeciesLook): THREE.Texture {
    const key = `${look.hue}/${look.saturate ?? 1}/${look.brightness ?? 1}`;
    let cache = recoloured.get(source);
    if (!cache) {
        cache = new Map();
        recoloured.set(source, cache);
    }
    const cached = cache.get(key);
    if (cached) return cached;
    const image = source.image as CanvasImageSource & { width: number; height: number };
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d') as CanvasRenderingContext2D;
    g.filter = `hue-rotate(${look.hue}deg) saturate(${look.saturate ?? 1}) brightness(${look.brightness ?? 1})`;
    g.drawImage(image, 0, 0);
    const texture = ctx.ownMap(new THREE.CanvasTexture(canvas));
    texture.colorSpace = source.colorSpace;
    texture.flipY = source.flipY;
    texture.wrapS = source.wrapS;
    texture.wrapT = source.wrapT;
    texture.channel = source.channel;
    cache.set(key, texture);
    return texture;
}

type Painted = THREE.Material & { map?: THREE.Texture | null; emissiveMap?: THREE.Texture | null };

// Applique l'allure d'une espèce à un acteur : peinture reteintée (hors yeux) et proportions sur le groupe du modèle.
export function applySpeciesLook(ctx: BuildContext, root: THREE.Object3D, look: SpeciesLook) {
    if (typeof document === 'undefined') return;
    root.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        const repaint = (material: THREE.Material) => {
            const painted = material as Painted;
            if (/eye/i.test(material.name) || !painted.map?.image) return material;
            const copy = ctx.ownMaterial(material.clone()) as Painted;
            copy.map = recolour(ctx, painted.map, look);
            if (painted.emissiveMap?.image) copy.emissiveMap = recolour(ctx, painted.emissiveMap, look);
            return copy;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(repaint) : repaint(mesh.material);
    });
    const body = root.children[0];
    if (body && look.scale) body.scale.set(look.scale[0], look.scale[1], look.scale[2]);
}
