// Ombres du soleil en cascade (CSMShadowNode, WebGPU) : plusieurs cartes d'ombre emboîtées le long du regard, nettes
// près de Brin et couvrant tout le niveau visible au loin, avec un fondu entre deux cascades. Taille et nombre de
// cascades suivent le préréglage ; en basse qualité, pas d'ombre portée (le disque sous Brin reste).
//
// Changer de cascades demande de reconstruire l'éclairage des matières : l'ombre est coupée le temps d'une image (la
// reconstruction libère l'ancienne), puis la nouvelle est posée.

import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import type { Quality } from './Post.ts';

interface Cascades {
    count: number;
    size: number;
    /** Portée des ombres (au-delà, le brouillard et la distance les rendent inutiles). */
    far: number;
}

const CASCADES: Record<Quality, Cascades | null> = {
    low: null,
    medium: { count: 3, size: 1024, far: 70 },
    high: { count: 3, size: 2048, far: 110 },
    ultra: { count: 4, size: 2048, far: 160 },
};

/** Recul de la caméra d'ombre derrière chaque cascade : les arbres hors champ projettent quand même leur ombre. */
const MARGIN = 60;

export interface SunShadows {
    setQuality(quality: Quality): void;
    /** À chaque image, avant le rendu. */
    update(): void;
    dispose(): void;
}

export function createSunShadows(sun: THREE.DirectionalLight): SunShadows {
    let wanted: Cascades | null = null;
    let csm: CSMShadowNode | null = null;
    let current: Cascades | null = null;
    /** Images rendues depuis la dernière pose (une ombre jamais rendue se remplace sans coupure). */
    let frames = 0;
    let pending = false;

    const release = () => {
        csm?.dispose();
        csm = null;
        delete sun.shadow.shadowNode;
    };

    const install = (c: Cascades | null) => {
        release();
        current = c;
        pending = false;
        frames = 0;
        sun.castShadow = c !== null;
        if (!c) return;
        sun.shadow.mapSize.set(c.size, c.size);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
        sun.shadow.camera.near = 1;
        sun.shadow.camera.far = MARGIN + c.far * 2;
        csm = new CSMShadowNode(sun, { cascades: c.count, maxFar: c.far, mode: 'practical', lightMargin: MARGIN });
        csm.fade = true;
        sun.shadow.shadowNode = csm;
    };

    return {
        setQuality(quality) {
            wanted = CASCADES[quality];
            if (wanted === current && !pending) return;
            if (!csm || frames === 0) install(wanted);
            else {
                // Une image sans ombre : la reconstruction des matières lâche l'ancienne carte.
                sun.castShadow = false;
                pending = true;
                frames = 0;
            }
        },
        update() {
            if (pending && frames > 0) install(wanted);
            frames += 1;
        },
        dispose() {
            release();
        },
    };
}
