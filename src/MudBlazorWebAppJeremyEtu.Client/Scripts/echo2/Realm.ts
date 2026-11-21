// Le monde ouvert d'Echo v2, côté simulation (pur, sans rendu) : enchaîne les mécaniques (Flows, Cables, Rhythm,
// Puzzle, Dwellers, Guardian) autour du pas de Brin, allume les lanternes, suit les quartiers, lève les drapeaux, et
// offre le voyage rapide. API pour les niveaux : docs/echo/mecaniques.md.

import { grabCables, rideStep } from './Cables.ts';
import { createDwellers, dwellerStep, talkStep } from './Dwellers.ts';
import { bloomStep, currentStep, updraftStep } from './Flows.ts';
import { createGuardians, guardianStep } from './Guardian.ts';
import type { Sphere } from './Interactive.ts';
import type { RealmState } from './MechanicTypes.ts';
import { puzzleStep, raceStep, raiseFlag } from './Puzzle.ts';
import { rhythmStep } from './Rhythm.ts';
import type { Room } from './Room.ts';
import type { Tuning } from './Tuning.ts';
import type { Intent, State } from './Types.ts';
import { relocate } from './World.ts';

export { doorway, hasFlag, raiseFlag } from './Puzzle.ts';

/** Ce que Brin fait aux choses dans ce pas : la zone de sa frappe (ou null), et s'il arrivait en attaque plongeante. */
export interface Interaction {
    attack: Sphere | null;
    pounded: boolean;
}
export { rhythmic } from './Rhythm.ts';

export function createRealm(room: Room): RealmState {
    return {
        ride: -1,
        rideAt: 0,
        rideSpeed: 0,
        rideYaw: 0,
        rideRest: 0,
        chain: 0,
        sinceBloom: 99,
        bloom: -1,
        draft: -1,
        slip: 0,
        lit: (room.checkpoints ?? []).map(() => false),
        flags: [],
        switches: (room.switches ?? []).map(() => 0),
        doors: (room.doors ?? []).map(() => 0),
        race: -1,
        raceTime: 0,
        records: (room.races ?? []).map(() => 0),
        raceRest: 0,
        raceInside: -1,
        talk: -1,
        line: 0,
        dwellers: createDwellers(room),
        carry: {},
        guardians: createGuardians(room),
        drops: 0,
        district: -1,
    };
}

/** Le quartier qui contient (x, z), ou -1. */
export function districtAt(room: Room, x: number, z: number): number {
    const list = room.districts ?? [];
    for (let i = 0; i < list.length; i += 1) {
        const d = list[i]!;
        if (x >= d.x && x <= d.x + d.w && z >= d.z && z <= d.z + d.d) return i;
    }
    return -1;
}

/**
 * Avant le contrôle de Brin : plateformes rythmées, dialogue, câble tenu. Renvoie vrai si Brin est pris (il parle,
 * ou il est suspendu à un câble) : la simulation saute alors son contrôle et son déplacement.
 */
export function realmBefore(s: State, room: Room, intent: Intent, t: Tuning, dt: number): boolean {
    rhythmStep(s, room, dt);
    if (talkStep(s, room, intent)) return true;
    return rideStep(s, room, intent, t, dt);
}

/** Lanternes : celle du jalon atteint s'allume (voyage rapide). */
function lanterns(s: State): void {
    if (!s.events.includes('checkpoint') || s.checkpoint < 0) return;
    if (s.realm.lit[s.checkpoint]) return;
    s.realm.lit[s.checkpoint] = true;
    s.events.push('lantern');
}

/** Défis réussis : drapeau `trial:<n>` ; quartier où se trouve Brin. */
function bookkeeping(s: State, room: Room): void {
    for (let k = 0; k < s.trials.length; k += 1) if (s.trials[k]!.won) raiseFlag(s, `trial:${k}`);
    const d = districtAt(room, s.x, s.z);
    if (d !== s.realm.district) {
        s.realm.district = d;
        if (d >= 0) s.events.push('district');
    }
}

/** Brin relevé après avoir perdu toutes ses feuilles : les gardiens éveillés se rendorment, vie pleine. */
function resetGuardians(s: State, room: Room): void {
    if (!s.events.includes('revive')) return;
    s.realm.guardians.forEach((g, k) => {
        if (g.phase === 'down') return;
        const home = room.guardians![k]!;
        Object.assign(g, { phase: 'sleep', time: 0, x: home.x, z: home.z, hp: home.hp ?? 3, wave: 0 });
    });
}

/** Après le déplacement de Brin : air, fleurs, eau, câbles, énigmes, courses, habitants, gardien, lanternes. */
export function realmAfter(s: State, room: Room, t: Tuning, hit: Interaction, dt: number): void {
    updraftStep(s, room, dt);
    bloomStep(s, room, t, hit.pounded, dt);
    currentStep(s, room, dt);
    grabCables(s, room);
    puzzleStep(s, room, hit.attack, dt);
    raceStep(s, room, dt);
    dwellerStep(s, room, dt);
    guardianStep(s, room, hit.attack, dt);
    resetGuardians(s, room);
    lanterns(s);
    bookkeeping(s, room);
}

/** Voyage rapide vers la lanterne n° i (allumée seulement) ; renvoie vrai si Brin y est allé. */
export function travelTo(s: State, room: Room, i: number): boolean {
    if (!s.realm.lit[i] || !room.checkpoints?.[i]) return false;
    const r = s.realm;
    r.ride = -1;
    r.talk = -1;
    if (r.race >= 0) {
        r.race = -1;
        s.events.push('raceFail');
    }
    s.checkpoint = i;
    relocate(s, room);
    s.events.push('travel');
    return true;
}
