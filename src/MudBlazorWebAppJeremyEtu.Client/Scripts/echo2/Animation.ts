// Quelle animation du modèle de Brin montrer pour chaque état de la simulation (étape 3). Fonction pure, sans
// Three.js : testable. Les animations viennent du pack KayKit (76 clips) ; les poses manquantes (accroupi, plané,
// rebord, saltos…) sont des images figées de clips voisins, choisies sur la planche docs/echo/personnage/brin/poses.png,
// complétées par la rotation du corps dans View.ts (saltos, plongeon, toupie de l'attaque plongeante).

import type { State } from './Types.ts';
import type { Tuning } from './Tuning.ts';

export type Play = 'loop' | 'once' | 'hold';

export interface Pose {
    /** Nom du clip dans brin.glb. */
    clip: string;
    play: Play;
    /** Pour `hold` : instant figé (0 à 1 de la durée du clip). */
    at: number;
    /** Vitesse de lecture (1 = vitesse d'origine). */
    speed: number;
    /** Durée du fondu vers cette pose (s). */
    fade: number;
}

const pose = (clip: string, play: Play, at = 0, speed = 1, fade = 0.15): Pose => ({ clip, play, at, speed, fade });

export const CLIPS = {
    idle: 'Unarmed_Idle',
    walk: 'Walking_A',
    run: 'Running_A',
    brake: 'Dodge_Backward',
    crouch: 'PickUp',
    jumpStart: 'Jump_Start',
    air: 'Jump_Idle',
    land: 'Jump_Land',
    armsUp: 'Cheer',
    wall: 'Blocking',
    lunge: 'Dodge_Forward',
    punch: 'Unarmed_Melee_Attack_Punch_A',
    kick: 'Unarmed_Melee_Attack_Kick',
} as const;

/** Durée d'un coup à l'écran : le clip est accéléré pour tenir dans ce temps. */
export const STRIKE_TIME = 0.35;
/** Durée de la réception à l'écran. */
export const LAND_TIME = 0.22;

function groundPose(s: State, t: Tuning): Pose {
    const speed = Math.hypot(s.vx, s.vz);
    if (speed < 0.3) return pose(CLIPS.idle, 'loop', 0, 1, 0.2);
    // Marche jusqu'au tiers de la vitesse de course, puis course ; la cadence suit la vitesse.
    if (speed < t.runSpeed * 0.38) return pose(CLIPS.walk, 'loop', 0, Math.max(0.6, speed / (t.runSpeed * 0.25)), 0.2);
    return pose(CLIPS.run, 'loop', 0, Math.max(0.8, speed / t.runSpeed) * 1.1, 0.15);
}

function airPose(s: State): Pose {
    switch (s.jump) {
        case 'long':
            return pose(CLIPS.lunge, 'hold', 0.5, 1, 0.08);
        case 'back':
        case 'side':
            return pose(CLIPS.crouch, 'hold', 0.35, 1, 0.08); // en boule pendant le salto
        default:
            // Montée : départ du saut (joué une fois), puis attitude en l'air.
            return s.vy > 0 && s.modeTime < 0.25
                ? pose(CLIPS.jumpStart, 'once', 0.3, 2.2, 0.06)
                : pose(CLIPS.air, 'loop', 0, 1, 0.15);
    }
}

export function poseFor(s: State, t: Tuning): Pose {
    switch (s.mode) {
        case 'ground':
            return groundPose(s, t);
        case 'brake':
            return pose(CLIPS.brake, 'hold', 0.5, 1, 0.08);
        case 'crouch':
            return pose(CLIPS.crouch, 'hold', 0.35, 1, 0.1);
        case 'slide':
        case 'dive':
            return pose(CLIPS.lunge, 'hold', 0.5, 1, 0.08);
        case 'poundLand':
            return pose(CLIPS.land, 'hold', 0.3, 1, 0.04);
        case 'pound':
            return s.modeTime < t.poundHang
                ? pose(CLIPS.air, 'loop', 0, 1, 0.05)
                : pose(CLIPS.crouch, 'hold', 0.35, 1, 0.06);
        case 'glide':
            // Pose de chute du pack, symétrique (épaules et tête dans l'axe) : la feuille tenue et les deux bras, posés
            // par-dessus, restent en miroir. (`Cheer`, penché d'un côté, faisait tout pencher.)
            return pose(CLIPS.air, 'loop', 0, 1, 0.12);
        case 'hang':
            return pose(CLIPS.armsUp, 'hold', 0.25, 1, 0.12);
        case 'climb':
            return pose(CLIPS.crouch, 'hold', 0.35, 1, 0.08);
        case 'wall':
            return pose(CLIPS.wall, 'loop', 0, 1, 0.1);
        case 'air':
            return airPose(s);
        default:
            return pose(CLIPS.idle, 'loop');
    }
}

/** Coup porté : poing au sol, pied en l'air. */
export function strikeClip(s: State): string {
    return s.mode === 'ground' || s.mode === 'crouch' || s.mode === 'brake' ? CLIPS.punch : CLIPS.kick;
}

/** Même pose (inutile de refaire un fondu) : même clip et même façon de le jouer. */
export function samePose(a: Pose | null, b: Pose): boolean {
    return a !== null && a.clip === b.clip && a.play === b.play && a.at === b.at;
}
