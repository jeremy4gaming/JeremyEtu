// Réglages du mouvement et de la caméra d'Echo v2 (3D), tous modifiables en direct (?debug). Unités : la case
// (Brin mesure 1,4 case de haut), la seconde, le degré.
// Valeurs par défaut : celles de Super Mario Odyssey (constantes extraites du jeu par la communauté), ramenées à la
// taille de Brin (Mario : 160 unités, 60 images/s ; 1 case ≈ 114 unités). Détail : docs/echo/mouvement.md.

export interface Tuning {
    runSpeed: number;
    groundAccel: number;
    groundDecel: number;
    turnAccel: number;
    turnRate: number;
    airAccel: number;
    airDecel: number;
    airTurnRate: number;
    gravity: number;
    /** Saut à l'arrêt, bouton gardé (maximum) et simple appui (minimum). */
    jumpHeight: number;
    minJumpHeight: number;
    /** Multiplicateur des hauteurs de saut en pleine course. */
    runJumpScale: number;
    fallGravity: number;
    maxFall: number;
    coyoteTime: number;
    jumpBuffer: number;
    /** 1 : garder saut appuyé fait planer dès la descente. */
    glideOnHold: number;
    glideFall: number;
    glideSpeed: number;
    wallSlide: number;
    wallJumpPush: number;
    wallJumpHeight: number;
    wallJumpLock: number;
    ledgeReach: number;
    attackTime: number;
    attackCooldown: number;
    attackReach: number;
    camDistance: number;
    camPitch: number;
    camSpeed: number;
    camMouse: number;
    camAuto: number;
    camReturnDelay: number;
    camReturnTime: number;
    camFollow: number;
}

export interface TuningField {
    key: keyof Tuning;
    label: string;
    group: string;
    min: number;
    max: number;
    step: number;
    unit: string;
}

export const DEFAULT_TUNING: Tuning = {
    runSpeed: 7.35, // 14 u/image
    groundAccel: 11, // pleine vitesse en 40 images
    groundDecel: 44, // arrêt en 10 images
    turnAccel: 44, // demi-tour : freinage, puis repart
    turnRate: 450, // 6,5 à 8,5 °/image
    airAccel: 16, // 0,5 u/image²
    airDecel: 4, // frottement de l'air 0,99 par image
    airTurnRate: 360, // 6 °/image
    gravity: 47.25, // 1,5 u/image²
    jumpHeight: 2.26, // 258 u à l'arrêt, bouton gardé
    minJumpHeight: 0.92, // 105 u, simple appui
    runJumpScale: 1.21, // 312 u en pleine course
    fallGravity: 1, // même gravité en chute
    maxFall: 18.4, // 35 u/image
    coyoteTime: 0.1, // 6 images
    jumpBuffer: 0.08, // 5 images
    glideOnHold: 1,
    glideFall: 2.6,
    glideSpeed: 6,
    wallSlide: 4,
    wallJumpPush: 4.5, // 8,6 u/image
    wallJumpHeight: 2.43, // 23 u/image sous 0,95 u/image²
    wallJumpLock: 0.42, // 25 images
    ledgeReach: 0.45,
    attackTime: 0.16,
    attackCooldown: 0.3,
    attackReach: 1.2,
    camDistance: 8,
    camPitch: 22,
    camSpeed: 160,
    camMouse: 0.25,
    camAuto: 1,
    camReturnDelay: 1,
    camReturnTime: 0.6,
    camFollow: 0.12,
};

const RUN = 'Course';
const JUMP = 'Saut';
const HELP = 'Aides au saut';
const GLIDE = 'Plané';
const WALL = 'Mur et rebord';
const HIT = 'Frappe';
const CAM = 'Caméra';

export const TUNING_FIELDS: readonly TuningField[] = [
    { key: 'runSpeed', label: 'Vitesse de course', group: RUN, min: 3, max: 16, step: 0.1, unit: 'c/s' },
    { key: 'groundAccel', label: 'Accélération au sol', group: RUN, min: 10, max: 300, step: 1, unit: 'c/s²' },
    { key: 'groundDecel', label: 'Freinage au sol', group: RUN, min: 10, max: 300, step: 1, unit: 'c/s²' },
    { key: 'turnAccel', label: 'Demi-tour (dérapage)', group: RUN, min: 10, max: 400, step: 1, unit: 'c/s²' },
    { key: 'turnRate', label: 'Rotation au sol', group: RUN, min: 90, max: 2000, step: 10, unit: '°/s' },
    { key: 'airAccel', label: 'Contrôle en l’air', group: RUN, min: 5, max: 200, step: 1, unit: 'c/s²' },
    { key: 'airDecel', label: 'Freinage en l’air', group: RUN, min: 0, max: 200, step: 1, unit: 'c/s²' },
    { key: 'airTurnRate', label: 'Rotation en l’air', group: RUN, min: 30, max: 2000, step: 10, unit: '°/s' },
    { key: 'gravity', label: 'Gravité (montée)', group: JUMP, min: 15, max: 150, step: 1, unit: 'c/s²' },
    { key: 'jumpHeight', label: 'Saut à l’arrêt, bouton gardé', group: JUMP, min: 0.5, max: 7, step: 0.01, unit: 'c' },
    { key: 'minJumpHeight', label: 'Saut à l’arrêt, simple appui', group: JUMP, min: 0.3, max: 4, step: 0.01, unit: 'c' },
    { key: 'runJumpScale', label: 'Saut plus haut en pleine course', group: JUMP, min: 1, max: 1.6, step: 0.01, unit: '×' },
    { key: 'fallGravity', label: 'Gravité en chute', group: JUMP, min: 1, max: 4, step: 0.05, unit: '×' },
    { key: 'maxFall', label: 'Chute maximale', group: JUMP, min: 6, max: 40, step: 0.5, unit: 'c/s' },
    { key: 'coyoteTime', label: 'Saut après le bord', group: HELP, min: 0, max: 0.3, step: 0.01, unit: 's' },
    { key: 'jumpBuffer', label: 'Saut mémorisé avant l’atterrissage', group: HELP, min: 0, max: 0.3, step: 0.01, unit: 's' },
    { key: 'glideOnHold', label: 'Planer en gardant saut (0 non, 1 oui)', group: GLIDE, min: 0, max: 1, step: 1, unit: '' },
    { key: 'glideFall', label: 'Vitesse de descente', group: GLIDE, min: 0.5, max: 8, step: 0.1, unit: 'c/s' },
    { key: 'glideSpeed', label: 'Vitesse horizontale', group: GLIDE, min: 2, max: 14, step: 0.1, unit: 'c/s' },
    { key: 'wallSlide', label: 'Glissade le long du mur', group: WALL, min: 0.5, max: 12, step: 0.1, unit: 'c/s' },
    { key: 'wallJumpPush', label: 'Saut au mur : poussée', group: WALL, min: 2, max: 16, step: 0.1, unit: 'c/s' },
    { key: 'wallJumpHeight', label: 'Saut au mur : hauteur', group: WALL, min: 0.5, max: 6, step: 0.05, unit: 'c' },
    { key: 'wallJumpLock', label: 'Saut au mur : contrôle repris après', group: WALL, min: 0, max: 0.5, step: 0.01, unit: 's' },
    { key: 'ledgeReach', label: 'Portée d’accroche au rebord', group: WALL, min: 0, max: 1, step: 0.05, unit: 'c' },
    { key: 'attackTime', label: 'Durée du coup', group: HIT, min: 0.05, max: 0.4, step: 0.01, unit: 's' },
    { key: 'attackCooldown', label: 'Délai entre deux coups', group: HIT, min: 0.05, max: 1, step: 0.01, unit: 's' },
    { key: 'attackReach', label: 'Portée du coup', group: HIT, min: 0.4, max: 2.5, step: 0.05, unit: 'c' },
    { key: 'camDistance', label: 'Distance', group: CAM, min: 4, max: 16, step: 0.1, unit: 'c' },
    { key: 'camPitch', label: 'Hauteur (angle de départ)', group: CAM, min: 0, max: 60, step: 1, unit: '°' },
    { key: 'camSpeed', label: 'Vitesse au stick / aux flèches', group: CAM, min: 30, max: 400, step: 5, unit: '°/s' },
    { key: 'camMouse', label: 'Sensibilité de la souris', group: CAM, min: 0.05, max: 1, step: 0.01, unit: '°/px' },
    { key: 'camAuto', label: 'Retour derrière Brin (0 non, 1 oui)', group: CAM, min: 0, max: 1, step: 1, unit: '' },
    { key: 'camReturnDelay', label: 'Caméra libre pendant', group: CAM, min: 0.2, max: 5, step: 0.1, unit: 's' },
    { key: 'camReturnTime', label: 'Durée du retour derrière Brin', group: CAM, min: 0.1, max: 2, step: 0.05, unit: 's' },
    { key: 'camFollow', label: 'Temps de suivi', group: CAM, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
];

/** Vitesse verticale qui fait monter de `height` sous la gravité `gravity`. */
export function launchSpeed(gravity: number, height: number): number {
    return Math.sqrt(2 * gravity * Math.max(0, height));
}

/** Réglages lus depuis un objet partiel (stockage local, presse-papiers) : clés inconnues ignorées, bornes respectées. */
export function readTuning(source: unknown): Tuning {
    const tuning = { ...DEFAULT_TUNING };
    if (typeof source !== 'object' || source === null) return tuning;
    const record = source as Record<string, unknown>;
    for (const field of TUNING_FIELDS) {
        const value = record[field.key];
        if (typeof value === 'number' && Number.isFinite(value)) {
            tuning[field.key] = Math.min(field.max, Math.max(field.min, value));
        }
    }
    return tuning;
}
