// Réglages du mouvement et de la caméra d'Echo v2 (3D), tous modifiables en direct (?debug). Unités : la case
// (Brin mesure 1,4 case de haut), la seconde, le degré.
// Valeurs par défaut : celles de Super Mario Odyssey (constantes `PlayerConst` extraites du jeu par la communauté),
// ramenées à la taille de Brin : Mario mesure 160 unités et le jeu tourne à 60 images/s, donc
// 1 u/image = 0,525 case/s et 1 u/image² = 31,5 case/s². Détail et sources : docs/echo/mouvement.md.

const SPEED = 0.525; // case/s pour 1 u/image
const ACCEL = 31.5; // case/s² pour 1 u/image²

export interface Tuning {
    runSpeed: number;
    groundAccel: number;
    groundDecel: number;
    overSpeedDecel: number;
    turnRate: number;
    afterTurnSpeed: number;
    afterTurnTime: number;
    crouchSpeed: number;
    airAccel: number;
    airBrake: number;
    airSide: number;
    airSpeedMin: number;
    airSpeedMax: number;
    airDrag: number;
    airTurnRate: number;
    gravity: number;
    jumpHeight: number;
    minJumpHeight: number;
    runJumpScale: number;
    fallGravity: number;
    maxFall: number;
    coyoteTime: number;
    jumpBuffer: number;
    chainWindow: number;
    chainMinSpeed: number;
    jump2Height: number;
    jump3Height: number;
    jump3Gravity: number;
    longJumpSpeed: number;
    longJumpPower: number;
    longJumpGravity: number;
    flipPower: number;
    flipGravity: number;
    backflipBack: number;
    sideflipSpeed: number;
    poundHang: number;
    poundSpeed: number;
    poundLand: number;
    poundJumpPower: number;
    poundJumpWindow: number;
    diveSpeed: number;
    diveLift: number;
    slideTime: number;
    glideOnHold: number;
    glideFall: number;
    glideSpeed: number;
    wallSlideGravity: number;
    wallMinHeight: number;
    wallJumpPower: number;
    wallJumpGravity: number;
    wallJumpPush: number;
    wallJumpLock: number;
    ledgeLow: number;
    ledgeHigh: number;
    ledgeAngle: number;
    shimmySpeed: number;
    climbTime: number;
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

const r2 = (v: number) => Math.round(v * 100) / 100;

export const DEFAULT_TUNING: Tuning = {
    runSpeed: r2(14 * SPEED), // NormalMaxSpeed 14
    groundAccel: 11, // pleine vitesse en 40 images (NormalAccelFrame)
    groundDecel: 44, // arrêt en 10 images (NormalBrakeFrame)
    overSpeedDecel: r2((7 / 60) * ACCEL), // au-dessus du plafond : 7/60 u/image²
    turnRate: 390, // RoundLimitDegreeMin 6,5 °/image (8,5 au-delà de 16 u/image)
    afterTurnSpeed: r2(17 * SPEED), // RunAfterTurnSpeedMax 17
    afterTurnTime: 0.5, // RunAfterTurnFrame 30
    crouchSpeed: r2(3.5 * SPEED), // SquatWalkSpeed 3,5
    airAccel: r2(0.5 * ACCEL), // JumpAccelFront 0,5
    airBrake: r2(1 * ACCEL), // JumpAccelBack 1
    airSide: r2(0.3 * ACCEL), // JumpAccelTurn 0,3
    airSpeedMin: r2(11 * SPEED), // JumpMoveSpeedMin 11
    airSpeedMax: r2(30 * SPEED), // JumpMoveSpeedMax 30
    airDrag: 0.99, // FrictionAir, par image de 1/60 s, sans commande
    airTurnRate: 360, // JumpTurnAngleLimit 6 °/image
    gravity: r2(1.5 * ACCEL), // JumpGravity 1,5
    jumpHeight: 2.26, // 258 u à l'arrêt, bouton gardé
    minJumpHeight: 0.92, // 105 u, simple appui
    runJumpScale: 1.21, // 312 u en pleine course
    fallGravity: 1,
    maxFall: r2(35 * SPEED), // FallSpeedMax 35
    coyoteTime: 0.1, // 6 images
    jumpBuffer: 0.08, // 5 images
    chainWindow: r2(10 / 60), // ContinuousJumpTimer 10 images
    chainMinSpeed: 2.2, // il faut de l'élan pour enchaîner
    jump2Height: 3.12, // impulsion 21 u/image, gravité 1,5, maintien 10 images
    jump3Height: 4.92, // impulsion 25 u/image, gravité 1,0, maintien 10 images
    jump3Gravity: 0.67, // JumpGravity3rd 1,0 / 1,5
    longJumpSpeed: r2(23 * SPEED), // LongJumpSpeed 23
    longJumpPower: r2(12 * SPEED), // LongJumpJumpPow 12
    longJumpGravity: r2(0.48 * ACCEL), // LongJumpGravity 0,48
    flipPower: r2(32 * SPEED), // SquatJumpPower / TurnJumpPower 32
    flipGravity: r2(1 * ACCEL), // SquatJumpGravity / TurnJumpGravity 1,0
    backflipBack: r2(5 * SPEED), // SquatJumpBackPower 5
    sideflipSpeed: r2(9 * SPEED), // TurnJumpVelH 9
    poundHang: 0.25, // suspension avant la chute
    poundSpeed: r2(45 * SPEED), // HipDropSpeed 45
    poundLand: 0.4, // HipDropLandCancelFrame 24
    poundJumpPower: r2(40 * SPEED), // JumpHipDropPower 40
    poundJumpWindow: 0.5, // JumpHipDropPermitEndFrame 30
    diveSpeed: r2(26.5 * SPEED), // DiveStartSpeed 26,5
    diveLift: 4,
    slideTime: 0.75, // HeadSlidingBrakeFrame 45
    glideOnHold: 1,
    glideFall: 2.6,
    glideSpeed: 6,
    wallSlideGravity: r2(0.5 * ACCEL), // GravityWallSlide 0,5
    wallMinHeight: 1.05, // WallHeightLowLimit 120 u
    wallJumpPower: r2(23 * SPEED), // WallJumpPower 23
    wallJumpGravity: r2(0.95 * ACCEL), // WallJumpGravity 0,95
    wallJumpPush: r2(8.6 * SPEED), // WallJumpHSpeed 8,6
    wallJumpLock: 0.42, // WallJumpInvalidateInputFrame 25
    ledgeLow: 1.05, // WallCatchHeightEdgeTop 120 u
    ledgeHigh: 1.31, // WallCatchHeightBottom 150 u
    ledgeAngle: 43, // WallCatchDegree
    shimmySpeed: r2(7 * SPEED), // WallCatchMoveSpeed 70 u en 10 images
    climbTime: 0.33, // WallClimbStartFrame 20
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
const AIR = 'En l’air';
const JUMP = 'Saut';
const CHAIN = 'Sauts enchaînés';
const ACRO = 'Saut en longueur, saltos';
const POUND = 'Attaque plongeante, plongeon';
const GLIDE = 'Plané';
const WALL = 'Mur et rebord';
const HIT = 'Frappe';
const CAM = 'Caméra';

const field = (
    key: keyof Tuning,
    label: string,
    group: string,
    min: number,
    max: number,
    step: number,
    unit: string
): TuningField => ({
    key,
    label,
    group,
    min,
    max,
    step,
    unit,
});

export const TUNING_FIELDS: readonly TuningField[] = [
    field('runSpeed', 'Vitesse de course', RUN, 3, 16, 0.05, 'c/s'),
    field('groundAccel', 'Accélération', RUN, 3, 200, 0.5, 'c/s²'),
    field('groundDecel', 'Freinage', RUN, 5, 200, 0.5, 'c/s²'),
    field('overSpeedDecel', 'Retour à la vitesse de course', RUN, 0.5, 40, 0.05, 'c/s²'),
    field('turnRate', 'Rotation maximale', RUN, 90, 1500, 10, '°/s'),
    field('afterTurnSpeed', 'Vitesse après un demi-tour', RUN, 3, 16, 0.05, 'c/s'),
    field('afterTurnTime', 'Durée de ce bonus', RUN, 0, 2, 0.05, 's'),
    field('crouchSpeed', 'Marche accroupie', RUN, 0.5, 6, 0.05, 'c/s'),
    field('airAccel', 'Accélérer vers l’avant', AIR, 1, 100, 0.25, 'c/s²'),
    field('airBrake', 'Freiner, reculer', AIR, 1, 150, 0.25, 'c/s²'),
    field('airSide', 'Dévier sur le côté', AIR, 1, 100, 0.25, 'c/s²'),
    field('airSpeedMin', 'Vitesse en l’air (sans élan)', AIR, 1, 16, 0.05, 'c/s'),
    field('airSpeedMax', 'Vitesse en l’air maximale', AIR, 4, 25, 0.05, 'c/s'),
    field('airDrag', 'Frottement de l’air (par image)', AIR, 0.9, 1, 0.001, '×'),
    field('airTurnRate', 'Rotation en l’air', AIR, 30, 1500, 10, '°/s'),
    field('gravity', 'Gravité', JUMP, 10, 150, 0.25, 'c/s²'),
    field('jumpHeight', 'Saut à l’arrêt, bouton gardé', JUMP, 0.5, 7, 0.01, 'c'),
    field('minJumpHeight', 'Saut à l’arrêt, simple appui', JUMP, 0.3, 4, 0.01, 'c'),
    field('runJumpScale', 'Saut plus haut en pleine course', JUMP, 1, 1.6, 0.01, '×'),
    field('fallGravity', 'Gravité en chute', JUMP, 1, 4, 0.05, '×'),
    field('maxFall', 'Chute maximale', JUMP, 6, 40, 0.1, 'c/s'),
    field('coyoteTime', 'Saut après le bord', JUMP, 0, 0.3, 0.01, 's'),
    field('jumpBuffer', 'Saut mémorisé avant la réception', JUMP, 0, 0.3, 0.01, 's'),
    field('chainWindow', 'Délai pour enchaîner', CHAIN, 0.05, 0.5, 0.01, 's'),
    field('chainMinSpeed', 'Élan minimal', CHAIN, 0, 8, 0.1, 'c/s'),
    field('jump2Height', '2ᵉ saut (gardé)', CHAIN, 1, 8, 0.01, 'c'),
    field('jump3Height', '3ᵉ saut (gardé)', CHAIN, 1, 10, 0.01, 'c'),
    field('jump3Gravity', '3ᵉ saut : gravité', CHAIN, 0.3, 1.5, 0.01, '×'),
    field('longJumpSpeed', 'Saut en longueur : vitesse', ACRO, 4, 25, 0.05, 'c/s'),
    field('longJumpPower', 'Saut en longueur : impulsion', ACRO, 1, 15, 0.05, 'c/s'),
    field('longJumpGravity', 'Saut en longueur : gravité', ACRO, 3, 60, 0.25, 'c/s²'),
    field('flipPower', 'Saltos : impulsion', ACRO, 5, 30, 0.05, 'c/s'),
    field('flipGravity', 'Saltos : gravité', ACRO, 10, 80, 0.25, 'c/s²'),
    field('backflipBack', 'Salto arrière : recul', ACRO, 0, 8, 0.05, 'c/s'),
    field('sideflipSpeed', 'Salto latéral : élan', ACRO, 0, 12, 0.05, 'c/s'),
    field('poundHang', 'Suspension avant la chute', POUND, 0, 0.8, 0.01, 's'),
    field('poundSpeed', 'Vitesse de chute', POUND, 5, 40, 0.1, 'c/s'),
    field('poundLand', 'Immobile à la réception', POUND, 0, 1, 0.01, 's'),
    field('poundJumpPower', 'Saut rebondi : impulsion', POUND, 5, 35, 0.05, 'c/s'),
    field('poundJumpWindow', 'Saut rebondi : délai', POUND, 0.05, 1, 0.01, 's'),
    field('diveSpeed', 'Plongeon : vitesse', POUND, 4, 25, 0.05, 'c/s'),
    field('diveLift', 'Plongeon : élan vers le haut', POUND, 0, 10, 0.1, 'c/s'),
    field('slideTime', 'Glissade sur le ventre', POUND, 0.1, 2, 0.05, 's'),
    field('glideOnHold', 'Planer en gardant saut (0 non, 1 oui)', GLIDE, 0, 1, 1, ''),
    field('glideFall', 'Vitesse de descente', GLIDE, 0.5, 8, 0.1, 'c/s'),
    field('glideSpeed', 'Vitesse horizontale', GLIDE, 2, 14, 0.1, 'c/s'),
    field('wallSlideGravity', 'Glissade au mur : gravité', WALL, 2, 60, 0.25, 'c/s²'),
    field('wallMinHeight', 'Mur assez haut pour glisser', WALL, 0.3, 3, 0.05, 'c'),
    field('wallJumpPower', 'Saut au mur : impulsion', WALL, 4, 25, 0.05, 'c/s'),
    field('wallJumpGravity', 'Saut au mur : gravité', WALL, 10, 80, 0.25, 'c/s²'),
    field('wallJumpPush', 'Saut au mur : poussée', WALL, 1, 14, 0.05, 'c/s'),
    field('wallJumpLock', 'Saut au mur : commandes reprises après', WALL, 0, 0.8, 0.01, 's'),
    field('ledgeLow', 'Rebord attrapé : au plus bas', WALL, 0.5, 1.6, 0.01, 'c'),
    field('ledgeHigh', 'Rebord attrapé : au plus haut', WALL, 0.8, 2, 0.01, 'c'),
    field('ledgeAngle', 'Rebord : angle d’approche', WALL, 10, 90, 1, '°'),
    field('shimmySpeed', 'Le long du rebord', WALL, 0.5, 8, 0.05, 'c/s'),
    field('climbTime', 'Durée de la montée', WALL, 0, 1, 0.01, 's'),
    field('attackTime', 'Durée du coup', HIT, 0.05, 0.4, 0.01, 's'),
    field('attackCooldown', 'Délai entre deux coups', HIT, 0.05, 1, 0.01, 's'),
    field('attackReach', 'Portée du coup', HIT, 0.4, 2.5, 0.05, 'c'),
    field('camDistance', 'Distance', CAM, 4, 16, 0.1, 'c'),
    field('camPitch', 'Hauteur (angle de départ)', CAM, 0, 60, 1, '°'),
    field('camSpeed', 'Vitesse au stick / aux flèches', CAM, 30, 400, 5, '°/s'),
    field('camMouse', 'Sensibilité de la souris', CAM, 0.05, 1, 0.01, '°/px'),
    field('camAuto', 'Retour derrière Brin (0 non, 1 oui)', CAM, 0, 1, 1, ''),
    field('camReturnDelay', 'Caméra libre pendant', CAM, 0.2, 5, 0.1, 's'),
    field('camReturnTime', 'Durée du retour derrière Brin', CAM, 0.1, 2, 0.05, 's'),
    field('camFollow', 'Temps de suivi', CAM, 0.02, 0.6, 0.01, 's'),
];

/** Vitesse verticale qui fait monter de `height` sous la gravité `gravity`. */
export function launchSpeed(gravity: number, height: number): number {
    return Math.sqrt(2 * gravity * Math.max(0, height));
}

/** Impulsion d'un saut qui, maintenu `hold` secondes à vitesse constante, culmine à `height` sous `gravity`. */
export function heldLaunchSpeed(gravity: number, height: number, hold: number): number {
    return -gravity * hold + Math.sqrt(gravity * gravity * hold * hold + 2 * gravity * Math.max(0, height));
}

/** Réglages lus depuis un objet partiel (stockage local, presse-papiers) : clés inconnues ignorées, bornes respectées. */
export function readTuning(source: unknown): Tuning {
    const tuning = { ...DEFAULT_TUNING };
    if (typeof source !== 'object' || source === null) return tuning;
    const record = source as Record<string, unknown>;
    for (const f of TUNING_FIELDS) {
        const value = record[f.key];
        if (typeof value === 'number' && Number.isFinite(value))
            tuning[f.key] = Math.min(f.max, Math.max(f.min, value));
    }
    return tuning;
}
