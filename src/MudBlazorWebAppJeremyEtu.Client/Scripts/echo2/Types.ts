// Types partagés de la simulation d'Echo v2 (3D). Repère : y vers le haut ; le regard (yaw) vaut 0 vers +z,
// π/2 vers +x. Brin est une boîte de 0,7 × 1,4 × 0,7 case posée par le milieu de ses pieds.

import type { Solid } from './Room.ts';

export const STEP = 1 / 120;
export const RADIUS = 0.35;
export const HEIGHT = 1.4;

export interface Intent {
    /** Direction voulue dans le repère du monde, longueur 0 à 1 (le jeu tourne le stick selon la caméra). */
    moveX: number;
    moveZ: number;
    jumpPressed: boolean;
    jumpHeld: boolean;
    attackPressed: boolean;
    crouchPressed: boolean;
    crouchHeld: boolean;
}

export const IDLE: Intent = {
    moveX: 0,
    moveZ: 0,
    jumpPressed: false,
    jumpHeld: false,
    attackPressed: false,
    crouchPressed: false,
    crouchHeld: false,
};

/**
 * États de Brin. Au sol : course, freinage (demi-tour), accroupi, glissade sur le ventre (après un plongeon),
 * réception d'attaque plongeante. En l'air : saut ou chute, plané, attaque plongeante, plongeon.
 * Au mur : glissade, suspendu au rebord, montée sur le rebord.
 */
export type Mode =
    | 'ground'
    | 'brake'
    | 'crouch'
    | 'slide'
    | 'poundLand'
    | 'air'
    | 'glide'
    | 'pound'
    | 'dive'
    | 'wall'
    | 'hang'
    | 'climb';

/** Sorte du saut en cours : pour la caméra, le rendu et (étape 3) les animations. */
export type JumpKind = 'none' | 'single' | 'double' | 'triple' | 'long' | 'back' | 'side' | 'pound' | 'wall' | 'ledge';

export type SimEvent =
    | 'jump'
    | 'wallJump'
    | 'land'
    | 'glide'
    | 'grab'
    | 'climb'
    | 'attack'
    | 'hit'
    | 'respawn'
    | 'skid'
    | 'pivot'
    | 'crouch'
    | 'pound'
    | 'poundLand'
    | 'dive';

export interface TargetState {
    x: number;
    y: number;
    z: number;
    radius: number;
    height: number;
    /** Plaque : seule une attaque plongeante l'enfonce. */
    plate: boolean;
    down: number;
    flash: number;
}

/** Une face de boîte touchée : la normale pointe vers Brin (axe x ou z). */
export interface Contact {
    nx: number;
    nz: number;
    solid: Solid;
}

export interface State {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    yaw: number;
    /** Vitesse de rotation du regard (rad/s), qui monte progressivement dans les virages. */
    spin: number;
    mode: Mode;
    jump: JumpKind;
    /** Gravité du saut en cours (c/s²) : chaque saut a la sienne, comme dans Odyssey. */
    gravity: number;
    /** Plafond de vitesse horizontale en l'air pour ce saut. */
    airCap: number;
    wall: Contact | null;
    coyote: number;
    buffer: number;
    rising: boolean;
    holdLeft: number;
    /** Sauts enchaînés : rang du dernier saut (1 à 3) et temps depuis la dernière réception. */
    chain: number;
    sinceLand: number;
    /** Bonus de vitesse après un demi-tour (temps restant). */
    afterTurn: number;
    wallLock: number;
    grabCooldown: number;
    attack: number;
    attackCooldown: number;
    modeTime: number;
    landSpeed: number;
    targets: TargetState[];
    hits: number;
    time: number;
    events: SimEvent[];
}
