// Lumière de contour (rim light) de Brin, comme au cinéma : une lumière dorée placée derrière lui par rapport à la
// caméra, un peu en hauteur, qui ourle sa silhouette et le détache du fond. Elle n'éclaire que lui : ses matières
// reçoivent leur propre liste de lumières (soleil, ciel, contour) au lieu de celle de la scène, si bien que le décor ne
// la voit jamais. Sans ombre portée (aucun coût d'ombre). Coupée en basse qualité.

import * as THREE from 'three/webgpu';
import { lights } from 'three/tsl';

export interface RimLight {
    /** Donne aux matières de `object` (Brin) la liste de lumières avec le contour. */
    attach(object: THREE.Object3D): void;
    /** À chaque image : derrière Brin (`x, y, z`), à l'opposé de l'œil de la caméra. */
    update(eyeX: number, eyeY: number, eyeZ: number, x: number, y: number, z: number): void;
    /** Après un changement d'ombres (préréglage) : listes de lumières reconstruites. */
    refresh(on: boolean): void;
    dispose(): void;
}

/** Dorée comme le soleil du matin, assez forte pour un liseré net sur la cape et les cheveux. */
const COLOR = '#ffd49a';
const INTENSITY = 3.4;

export function createRimLight(world: readonly THREE.Light[]): RimLight {
    const rim = new THREE.DirectionalLight(COLOR, INTENSITY);
    rim.castShadow = false;
    const attached = new Set<THREE.Material>();
    let node = lights([...world, rim]);
    const give = (material: THREE.Material) => {
        const m = material as THREE.NodeMaterial;
        if (!m.isNodeMaterial) return;
        m.lightsNode = node;
        m.needsUpdate = true;
        attached.add(m);
    };
    return {
        attach(object) {
            object.traverse((o) => {
                if (!(o instanceof THREE.Mesh)) return;
                const list = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of list as THREE.Material[]) give(m);
            });
        },
        update(eyeX, eyeY, eyeZ, x, y, z) {
            // Hors de la scène : ses matrices sont tenues à jour à la main.
            // Derrière Brin, décalée sur la droite de l'écran et en hauteur : un contour franc sur un flanc, les
            // épaules et le haut de la tête (une lumière exactement en face de la caméra ne toucherait aucun bord).
            const length = Math.hypot(x - eyeX, z - eyeZ) || 1;
            const bx = (x - eyeX) / length;
            const bz = (z - eyeZ) / length;
            rim.position.set(x + bx * 4 - bz * 3.5, y + 3.5 + Math.max(0, eyeY - y) * 0.3, z + bz * 4 + bx * 3.5);
            rim.target.position.set(x, y + 0.6, z);
            rim.updateMatrixWorld();
            rim.target.updateMatrixWorld();
        },
        refresh(on) {
            rim.intensity = on ? INTENSITY : 0;
            node = lights([...world, rim]);
            for (const m of [...attached]) give(m);
        },
        dispose() {
            attached.clear();
        },
    };
}
