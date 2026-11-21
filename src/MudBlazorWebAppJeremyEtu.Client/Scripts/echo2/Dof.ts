// Profondeur de champ légère (ultra), centrée sur Brin : le lointain se fond doucement, Brin et le terrain de jeu
// autour de lui restent nets, et ce qui frôle l'objectif (feuilles, troncs entre la caméra et Brin) floute aussi.
// Flou gaussien séparable à demi-résolution (deux passes), mélangé selon la distance de chaque pixel : une
// approximation propre et peu coûteuse, sans bokeh. Coupée sur Safari et les mobiles (PerfProfile.ts).
// Principe (mise au point sur un sujet, mélange net/flou selon l'écart de profondeur) repris d'« AutoFocusDOF » et
// du flou séparable de « threejs-conference » d'Anderson Mancini (voir docs/echo/credits.md).

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { max, mix, smoothstep, uniform } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';

export interface FocusBlur {
    /** Distance de mise au point (caméra → Brin), en mètres. */
    readonly focus: THREE.UniformNode<'float', number>;
    /** Mélange de l'image nette `sharp` avec le flou de la scène, selon la distance du pixel (`viewZ`). */
    apply(
        sharp: Node<'vec4'>,
        scene: THREE.TextureNode,
        viewZ: Node<'float'>
    ): { color: Node<'vec4'>; owned: { dispose(): void } };
}

export function createFocusBlur(): FocusBlur {
    const focus = uniform(8);
    return {
        focus,
        apply(sharp, scene, viewZ) {
            const blurred = gaussianBlur(scene, null, 3, { resolutionScale: 0.5 });
            const z = viewZ.negate();
            // Lointain : net jusqu'à ~2 fois la distance de Brin (plus une marge), flou franc vers 4 fois.
            const far = smoothstep(focus.mul(1.7).add(6), focus.mul(4).add(26), z).mul(0.9);
            // Premier plan : seulement très près de l'objectif.
            const near = smoothstep(focus.mul(0.42), focus.mul(0.18), z);
            const color = mix(sharp, blurred, max(far, near));
            return { color: color as unknown as Node<'vec4'>, owned: blurred };
        },
    };
}
