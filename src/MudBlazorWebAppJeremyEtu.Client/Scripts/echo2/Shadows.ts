// Ombres du soleil en cascade (CSMShadowNode, WebGPU) : plusieurs cartes d'ombre emboîtées le long du regard, nettes
// près de Brin et couvrant tout le niveau visible au loin, avec un fondu entre deux cascades. Taille et nombre de
// cascades suivent le préréglage ; en basse qualité, pas d'ombre portée (le disque sous Brin reste).
//
// Changer de cascades demande de reconstruire l'éclairage des matières : l'ombre est coupée le temps d'une image (la
// reconstruction libère l'ancienne), puis la nouvelle est posée.
//
// Le soleil est fixe : seule la cascade la plus proche (Brin, ce qui bouge près de lui) est redessinée à chaque image.
// Les suivantes le sont une image sur deux, puis une sur quatre (en alternance pour étaler le coût), ou tout de suite
// si la caméra a tourné ou avancé assez pour que l'ancienne carte ne couvre plus sa tranche. Une cascade non
// redessinée garde sa carte et sa matrice : l'ombre reste juste, elle suit seulement le regard avec un léger retard.
// Même idée que les mises à jour d'ombre à la demande de « threejs-conference » (voir docs/echo/credits.md).

import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import type { Quality } from './Post.ts';

/**
 * Pour chaque cascade : une mise à jour toutes les `every` images (décalée de `phase`), ou dès que la caméra a tourné
 * de plus de `turn` degrés ou avancé de plus de `move` mètres.
 */
const cosOf = (deg: number) => Math.cos((deg * Math.PI) / 180);
const REFRESH = [
    { every: 1, phase: 0, turn: 1, move: 0 },
    { every: 2, phase: 1, turn: cosOf(0.75), move: 0.4 },
    { every: 4, phase: 0, turn: cosOf(1.5), move: 1 },
    { every: 4, phase: 2, turn: cosOf(1.5), move: 1 },
];

interface Seen {
    position: THREE.Vector3;
    forward: THREE.Vector3;
    age: number;
}

const _forward = new THREE.Vector3();

/** Faut-il redessiner la cascade `i`, vu ce que la caméra a fait depuis sa dernière mise à jour ? */
function due(i: number, seen: Seen, camera: THREE.Camera, frame: number): boolean {
    const rule = REFRESH[Math.min(i, REFRESH.length - 1)]!;
    if (rule.every <= 1 || seen.age >= rule.every * 2) return true;
    camera.getWorldDirection(_forward);
    if (_forward.dot(seen.forward) < rule.turn) return true;
    if (camera.position.distanceToSquared(seen.position) > rule.move * rule.move) return true;
    return (frame + rule.phase) % rule.every === 0 && seen.age >= rule.every;
}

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
    /** À chaque image, avant le rendu (la caméra du jeu décide quelles cascades redessiner). */
    update(camera: THREE.Camera): void;
    /** Vrai quand un changement de cascades est entièrement posé. */
    readonly settled: boolean;
    dispose(): void;
}

export function createSunShadows(sun: THREE.DirectionalLight): SunShadows {
    let wanted: Cascades | null = null;
    let csm: CSMShadowNode | null = null;
    let current: Cascades | null = null;
    /** Images rendues depuis la dernière pose (une ombre jamais rendue se remplace sans coupure). */
    let frames = 0;
    let pending = false;
    /** Dernière mise à jour de chaque cascade (créé à la pose, réutilisé ensuite). */
    let seen: Seen[] = [];

    /** Cascades lointaines : redessinées seulement quand il le faut. */
    const throttle = (camera: THREE.Camera) => {
        const lights = csm?.lights ?? [];
        if (seen.length !== lights.length)
            seen = lights.map(() => ({ position: new THREE.Vector3(), forward: new THREE.Vector3(), age: 1e9 }));
        for (let i = 0; i < lights.length; i += 1) {
            const shadow = lights[i]?.shadow;
            const s = seen[i];
            if (!shadow || !s) continue;
            shadow.autoUpdate = false;
            s.age += 1;
            if (!due(i, s, camera, frames)) continue;
            shadow.needsUpdate = true;
            s.age = 0;
            s.position.copy(camera.position);
            camera.getWorldDirection(s.forward);
        }
    };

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
        seen = [];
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

    /**
     * Même nombre de cascades (moyenne ↔ haute) : taille des cartes et portée changées sur place. La taille est un
     * uniforme et la carte se redimensionne à sa prochaine mise à jour : aucune matière à recompiler (sinon plusieurs
     * secondes de gel).
     */
    const resize = (c: Cascades) => {
        current = c;
        sun.shadow.mapSize.set(c.size, c.size);
        sun.shadow.camera.far = MARGIN + c.far * 2;
        if (!csm) return;
        for (const light of csm.lights) {
            const shadow = light.shadow;
            if (!shadow) continue;
            shadow.mapSize.set(c.size, c.size);
            shadow.camera.far = MARGIN + c.far * 2;
            shadow.camera.updateProjectionMatrix();
            shadow.needsUpdate = true;
        }
        csm.maxFar = c.far;
        if (csm.camera) csm.updateFrustums();
    };

    return {
        setQuality(quality) {
            wanted = CASCADES[quality];
            if (wanted === current && !pending) return;
            if (csm && current && wanted && !pending && wanted.count === current.count) return resize(wanted);
            if (!csm || frames === 0) install(wanted);
            else {
                // Une image sans ombre : la reconstruction des matières lâche l'ancienne carte.
                sun.castShadow = false;
                pending = true;
                frames = 0;
            }
        },
        update(camera) {
            if (pending && frames > 0) install(wanted);
            if (csm) throttle(camera);
            frames += 1;
        },
        get settled() {
            return !pending;
        },
        dispose() {
            release();
        },
    };
}
