// Calques (layers) de Three.js partagés par tout Echo v2. La caméra du jeu les voit tous ; la pré-passe des normales
// de l'occlusion ambiante (GTAO, Post.ts) ignore ceux qui n'ont pas de surface solide : particules, pluie, voiles.
// Pour exclure un objet de l'occlusion : `putOnLayer(objet, LAYER.particles)` (ou `LAYER.rain` pour la pluie).
// Les objets transparents sont déjà exclus de cette pré-passe, quel que soit leur calque.

import * as THREE from 'three/webgpu';

export const LAYER = {
    /** Le monde solide (calque par défaut de Three.js). */
    world: 0,
    /** Particules, étincelles, poussière, sprites lumineux. */
    particles: 1,
    /** Pluie, gouttes, éclaboussures (météo). */
    rain: 2,
    /** Voiles, brume, rideaux d'eau : visibles, sans relief pour l'occlusion. */
    veils: 3,
    /** Obstacles de la pluie (carte des hauteurs vue du ciel, RainMap.ts) : en plus de leur calque habituel. */
    rainMap: 4,
} as const;

/** Raccourcis (météo). Un objet de pluie doit être sur ce seul calque (`layers.set`) pour sortir de l'occlusion. */
export const RAIN = LAYER.rain;
export const RAIN_MAP = LAYER.rainMap;

/** Calques sans relief : hors de la pré-passe des normales (occlusion ambiante). */
export const NO_RELIEF = [LAYER.particles, LAYER.rain, LAYER.veils] as const;

/** Place un objet (et tout ce qu'il contient) sur un seul calque. */
export function putOnLayer(object: THREE.Object3D, layer: number): void {
    object.traverse((o) => o.layers.set(layer));
}

/** La caméra du jeu voit tous les calques affichés d'Echo v2 (pas celui des obstacles de la pluie). */
export function seeAllLayers(camera: THREE.Camera): void {
    camera.layers.enable(LAYER.world);
    for (const layer of NO_RELIEF) camera.layers.enable(layer);
}

/** Masque des calques solides seulement (pré-passe des normales). */
export function reliefLayers(): THREE.Layers {
    const layers = new THREE.Layers();
    layers.set(LAYER.world);
    return layers;
}
