// Réglages du mouvement d'Echo v2, tous modifiables en direct (?debug) et chiffrés en unités de la salle :
// une unité vaut une case ; Brin mesure 1,4 case de haut. Les temps sont en secondes.

export interface Tuning {
    runSpeed: number;
    groundAccel: number;
    groundDecel: number;
    turnAccel: number;
    airAccel: number;
    airDecel: number;
    gravity: number;
    jumpHeight: number;
    minJumpHeight: number;
    fallGravity: number;
    apexBand: number;
    apexGravity: number;
    maxFall: number;
    coyoteTime: number;
    jumpBuffer: number;
    glideFall: number;
    /** 1 : garder saut appuyé fait planer dès la descente (comme le vol plané des grands jeux de plateforme 3D). */
    glideOnHold: number;
    glideSpeed: number;
    wallSlide: number;
    wallJumpPush: number;
    wallJumpHeight: number;
    wallJumpLock: number;
    ledgeReach: number;
    attackTime: number;
    attackCooldown: number;
    attackReach: number;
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
    runSpeed: 8.5,
    groundAccel: 70,
    groundDecel: 85,
    turnAccel: 140,
    airAccel: 45,
    airDecel: 18,
    gravity: 55,
    jumpHeight: 3.4,
    minJumpHeight: 1.1,
    fallGravity: 1.6,
    apexBand: 2.5,
    apexGravity: 0.55,
    maxFall: 22,
    coyoteTime: 0.1,
    jumpBuffer: 0.12,
    glideFall: 2.8,
    glideOnHold: 1,
    glideSpeed: 6.5,
    wallSlide: 4,
    wallJumpPush: 8,
    wallJumpHeight: 2.8,
    wallJumpLock: 0.16,
    ledgeReach: 0.45,
    attackTime: 0.14,
    attackCooldown: 0.3,
    attackReach: 1.1,
};

const RUN = 'Course';
const JUMP = 'Saut';
const HELP = 'Aides au saut';
const GLIDE = 'Plané';
const WALL = 'Mur et rebord';
const HIT = 'Frappe';

export const TUNING_FIELDS: readonly TuningField[] = [
    { key: 'runSpeed', label: 'Vitesse de course', group: RUN, min: 3, max: 16, step: 0.1, unit: 'c/s' },
    { key: 'groundAccel', label: 'Accélération au sol', group: RUN, min: 10, max: 300, step: 1, unit: 'c/s²' },
    { key: 'groundDecel', label: 'Freinage au sol', group: RUN, min: 10, max: 300, step: 1, unit: 'c/s²' },
    { key: 'turnAccel', label: 'Demi-tour au sol', group: RUN, min: 10, max: 400, step: 1, unit: 'c/s²' },
    { key: 'airAccel', label: 'Contrôle en l’air', group: RUN, min: 5, max: 200, step: 1, unit: 'c/s²' },
    { key: 'airDecel', label: 'Freinage en l’air', group: RUN, min: 0, max: 200, step: 1, unit: 'c/s²' },
    { key: 'gravity', label: 'Gravité (montée)', group: JUMP, min: 15, max: 150, step: 1, unit: 'c/s²' },
    { key: 'jumpHeight', label: 'Hauteur de saut maximale', group: JUMP, min: 1, max: 7, step: 0.05, unit: 'c' },
    { key: 'minJumpHeight', label: 'Hauteur de saut minimale', group: JUMP, min: 0.3, max: 4, step: 0.05, unit: 'c' },
    { key: 'fallGravity', label: 'Gravité en chute', group: JUMP, min: 1, max: 4, step: 0.05, unit: '×' },
    { key: 'apexBand', label: 'Zone de sommet', group: JUMP, min: 0, max: 8, step: 0.1, unit: 'c/s' },
    { key: 'apexGravity', label: 'Gravité au sommet', group: JUMP, min: 0.2, max: 1, step: 0.05, unit: '×' },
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
];

/** Vitesse verticale qui fait monter de `height` sous la gravité `gravity` (sommet sans bonus d'apex). */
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
