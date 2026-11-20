// Locomotion de Brin sans patinage : repos, marche et course mélangés selon la vitesse, les deux allures calées sur
// la même phase de pas, et la phase avancée selon la distance réellement parcourue.
//
// Chaque allure est mesurée sur le modèle au chargement : sa « vitesse naturelle » est celle qui minimise le
// glissement des pieds quand ils touchent le sol (moindres carrés, chaque instant pondéré par la proximité du pied
// avec le sol) ; sa « phase d'appui » est l'instant où le pied gauche est le plus en avant (il se pose). Ainsi, à
// toute vitesse, le pied d'appui reste immobile au sol, et marche et course posent le même pied au même moment.

import * as THREE from 'three/webgpu';

export interface Gait {
    /** Durée d'un cycle (deux pas) en lecture normale, en secondes. */
    duration: number;
    /** Vitesse d'avance qui colle les pieds au sol en lecture normale (unités du modèle par seconde). */
    natural: number;
    /** Phase (0 à 1) où le pied gauche se pose. */
    contact: number;
}

/** Vitesses (cases/s) : repos → marche, puis marche → course (fondu entre les deux bornes). */
export const IDLE_TO_WALK: [number, number] = [0.1, 0.45];
export const WALK_TO_RUN: [number, number] = [0.9, 2.3];

const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Poids des trois allures pour une vitesse au sol (cases/s) ; leur somme vaut 1. */
export function gaitWeights(speed: number): { idle: number; walk: number; run: number } {
    const moving = smooth(IDLE_TO_WALK[0], IDLE_TO_WALK[1], speed);
    const run = smooth(WALK_TO_RUN[0], WALK_TO_RUN[1], speed);
    return { idle: 1 - moving, walk: moving * (1 - run), run: moving * run };
}

/**
 * Poids d'appui d'un pied à l'instant i : bas par rapport à sa propre amplitude verticale (en marchant, Brin lève à
 * peine les pieds) et en train de reculer par rapport au corps (la jambe qui revient vers l'avant est en l'air).
 */
export function stance(track: readonly { y: number; z: number }[], i: number): number {
    if (i < 1 || track[i]!.z >= track[i - 1]!.z) return 0;
    let low = Infinity;
    let high = -Infinity;
    for (const q of track) {
        low = Math.min(low, q.y);
        high = Math.max(high, q.y);
    }
    return Math.exp(-(track[i]!.y - low) / (0.2 * (high - low) + 1e-4));
}

/** Mesure une allure sur le modèle (la pose du squelette est rendue telle qu'elle était). */
export function measureGait(model: THREE.Object3D, clip: THREE.AnimationClip): Gait {
    const bones: THREE.Object3D[] = [];
    model.traverse((o) => {
        if (o instanceof THREE.Bone) bones.push(o);
    });
    const saved = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const);
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(clip).play();
    const toModel = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const names = ['footl', 'footr', 'toesl', 'toesr'];
    const nodes = names.map((n) => model.getObjectByName(n));
    const N = 160;
    const tracks = names.map(() => [] as { y: number; z: number }[]);
    for (let i = 0; i <= N; i += 1) {
        mixer.setTime((clip.duration * i) / N);
        model.updateMatrixWorld(true);
        toModel.copy(model.matrixWorld).invert();
        nodes.forEach((node, k) => {
            if (!node) return;
            node.getWorldPosition(p).applyMatrix4(toModel);
            tracks[k]!.push({ y: p.y, z: p.z });
        });
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    bones.forEach((b, i) => {
        b.position.copy(saved[i]![0]);
        b.quaternion.copy(saved[i]![1]);
        b.scale.copy(saved[i]![2]);
    });
    model.updateMatrixWorld(true);

    // Pied au sol à l'avance v : pied(monde) = v + k·vz(modèle) ; k qui l'annule au mieux → v/k = vitesse naturelle.
    const dt = clip.duration / N;
    let num = 0;
    let den = 0;
    for (const track of tracks) {
        for (let i = 1; i < track.length; i += 1) {
            const w = stance(track, i);
            const vz = (track[i]!.z - track[i - 1]!.z) / dt;
            num += w * vz;
            den += w * vz * vz;
        }
    }
    const natural = num < 0 ? -den / num : 1;
    // Le pied gauche se pose quand il est le plus en avant.
    const left = tracks[0]!;
    let best = 0;
    left.forEach((q, i) => {
        if (q.z > left[best]!.z) best = i;
    });
    return { duration: clip.duration, natural, contact: best / N };
}

/**
 * Avance de phase par seconde pour une vitesse (unités du modèle / s) : la distance d'un cycle est celle des allures
 * mélangées (marche et course pondérées), si bien que le pied d'appui ne glisse pas.
 */
export function cyclesPerSecond(speed: number, walk: Gait, run: Gait, runWeight: number): number {
    const distance = (1 - runWeight) * walk.natural * walk.duration + runWeight * run.natural * run.duration;
    return distance > 1e-6 ? speed / distance : 0;
}
