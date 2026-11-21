// Types partagés de la simulation d'Echo v2 (3D). Repère : y vers le haut ; le regard (yaw) vaut 0 vers +z,
// π/2 vers +x. Brin est une boîte de 0,7 × 1,4 × 0,7 case posée par le milieu de ses pieds.

import type { RealmState } from './MechanicTypes.ts';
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
/** Un seul saut depuis le sol, le saut classique (ni triple saut, ni salto, ni saut en longueur, ni rebond). */
export type JumpKind = 'none' | 'single' | 'wall' | 'ledge';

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
    | 'dive'
    | 'shard'
    | 'memory'
    | 'hurt'
    | 'revive'
    | 'splash'
    | 'spring'
    | 'stomp'
    | 'defeat'
    | 'checkpoint'
    | 'goal'
    // Le monde qui réagit (Interactive.ts) : cosse cassée, buisson frappé, éclat de rosée, défi lancé, réussi ou
    // raté, feuille de vie rendue au palier d'éclats.
    | 'break'
    | 'rustle'
    | 'dew'
    | 'trialStart'
    | 'trialWon'
    | 'trialFail'
    | 'leaf'
    // Monde ouvert (Realm.ts et ses modules) : courant d'air, câbles, fleurs, énigmes, courses, habitants, gardien,
    // Gouttes de Source, lanternes.
    | 'updraft'
    | 'zip'
    | 'swing'
    | 'release'
    | 'bloom'
    | 'switch'
    | 'solved'
    | 'raceStart'
    | 'raceWon'
    | 'raceFail'
    | 'talk'
    | 'line'
    | 'questGiven'
    | 'questDone'
    | 'found'
    | 'item'
    | 'drop'
    | 'lantern'
    | 'travel'
    | 'district'
    | 'bossWake'
    | 'bossWindup'
    | 'bossSlam'
    | 'bossHit'
    | 'bossDown';

/** Une cachette en jeu : temps depuis son ouverture (0 : fermée) et frisson d'un coup reçu (buisson). */
export interface CacheState {
    open: number;
    shake: number;
}

/**
 * Un défi en jeu : temps restant (0 : au repos), réussi ou non, temps depuis son dernier changement (lancé, réussi,
 * raté : pour les animations), et repos de la fleur après un échec.
 */
export interface TrialState {
    left: number;
    won: boolean;
    since: number;
    rest: number;
}

/** Un Ronceur en jeu : il patrouille entre deux bornes ; vaincu, il se fane puis disparaît. */
export interface FoeState {
    x: number;
    y: number;
    z: number;
    /** Sens de la patrouille (+1 ou -1) et regard (rad). */
    dir: number;
    yaw: number;
    /** Temps depuis sa défaite (0 : debout), et clignotement d'un coup reçu. */
    defeated: number;
    flash: number;
}

/** Vie de Brin : trois feuilles (comme les trois parts de vie d'Odyssey). */
export const MAX_HEALTH = 3;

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
    /** Vie (0 à MAX_HEALTH), éclats et souvenirs ramassés ; `taken[i]` : l'objet i de la salle est ramassé. */
    health: number;
    shards: number;
    memories: number;
    taken: boolean[];
    /** Niveau : ennemis, dernier jalon atteint (-1 : départ), invincibilité après un coup, arrivée. */
    foes: FoeState[];
    /** Cachettes, défis, et enfoncement de chaque plateforme vivante (nénuphars ; 0 pour les autres). */
    caches: CacheState[];
    trials: TrialState[];
    lives: number[];
    checkpoint: number;
    invulnerable: number;
    finished: boolean;
    time: number;
    /** Monde ouvert : câbles, énigmes, courses, habitants, gardien, lanternes, progression (MechanicTypes.ts). */
    realm: RealmState;
    events: SimEvent[];
}
