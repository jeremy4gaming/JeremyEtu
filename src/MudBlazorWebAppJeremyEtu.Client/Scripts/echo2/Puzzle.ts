// Énigmes et courses du monde ouvert (pur, sans rendu) :
// - interrupteurs : plaques (attaque plongeante dessus, ou se tenir dessus pour une plaque « à tenir ») et boutons
//   (frappés) ; tous ceux d'un groupe enfoncés ensemble résolvent l'énigme (drapeau `group:<n>`) ; leurs portes
//   montent (et portent Brin s'il est dessus) ;
// - courses contre la montre : la borne de départ lance le chrono, l'arrivée à temps lève `race:<n>` et garde le
//   meilleur temps ; trop tard, ou relevé après une chute : raté.

import { body, overlaps } from './Collide.ts';
import type { Door } from './MechanicTypes.ts';
import type { Room, Solid } from './Room.ts';
import { RADIUS, type State } from './Types.ts';
import type { Sphere } from './Interactive.ts';

/** Portée d'une plaque (rayon, cases) et d'un bouton (rayon de sa tête). */
export const PLATE_RADIUS = 0.9;
const BUTTON_RADIUS = 0.45;
/** Une porte s'ouvre (ou se ferme) en ce temps (s). */
export const DOOR_TIME = 1.2;
/** Une course se relance au plus tôt ce temps après sa fin (s). */
const RACE_REST = 1.5;

export const hasFlag = (s: State, flag: string) => s.realm.flags.includes(flag);

/** Lève un drapeau de progression (une seule fois) ; renvoie vrai s'il est nouveau. */
export function raiseFlag(s: State, flag: string): boolean {
    if (hasFlag(s, flag)) return false;
    s.realm.flags.push(flag);
    return true;
}

/** Ajoute à `solids` la boîte d'une porte (marquée vivante) et rend son entrée pour `room.doors`. */
export function doorway(solids: Solid[], b: Solid, group: number, lift = b.h, stay = true): Door {
    b.live = true;
    solids.push(b);
    return { solid: solids.length - 1, group, lift, home: { x: b.x, y: b.y, z: b.z }, stay };
}

const grounded = (s: State) =>
    s.mode === 'ground' || s.mode === 'brake' || s.mode === 'crouch' || s.mode === 'slide' || s.mode === 'poundLand';

/** L'interrupteur n° k est-il actionné dans ce pas ? */
function pressed(s: State, room: Room, k: number, attack: Sphere | null): boolean {
    const w = room.switches![k]!;
    const near = Math.hypot(s.x - w.x, s.z - w.z);
    const level = Math.abs(s.y - w.y) < 0.6;
    if (w.kind === 'button') {
        const hit =
            attack && Math.hypot(attack.x - w.x, attack.y - (w.y + 0.5), attack.z - w.z) < attack.r + BUTTON_RADIUS;
        return !!hit || (s.events.includes('poundLand') && near < 1.2 && level);
    }
    if (w.hold) return grounded(s) && near < PLATE_RADIUS && level;
    return s.events.includes('poundLand') && near < PLATE_RADIUS + 0.3 && level;
}

/** Le groupe `g` a-t-il tous ses interrupteurs enfoncés ? */
export function groupDown(s: State, room: Room, g: number): boolean {
    const list = room.switches ?? [];
    let any = false;
    for (let k = 0; k < list.length; k += 1) {
        if (list[k]!.group !== g) continue;
        any = true;
        if (!(s.realm.switches[k]! > 0)) return false;
    }
    return any;
}

function switchStep(s: State, room: Room, attack: Sphere | null, dt: number): void {
    const list = room.switches ?? [];
    for (let k = 0; k < list.length; k += 1) {
        const w = list[k]!;
        const was = s.realm.switches[k]!;
        let now = Number.isFinite(was) ? Math.max(0, was - dt) : was;
        if (pressed(s, room, k, attack)) now = w.hold ? 0.15 : (w.time ?? 0) > 0 ? w.time! : Infinity;
        s.realm.switches[k] = now;
        if (was <= 0 && now > 0) s.events.push('switch');
        if (now > 0 && groupDown(s, room, w.group) && raiseFlag(s, `group:${w.group}`)) s.events.push('solved');
    }
}

/** Brin se tient-il sur la boîte ? */
function standsOn(s: State, b: Solid): boolean {
    if (s.vy > 0.01 || Math.abs(s.y - (b.y + b.h)) > 0.03) return false;
    return s.x + RADIUS > b.x && s.x - RADIUS < b.x + b.w && s.z + RADIUS > b.z && s.z - RADIUS < b.z + b.d;
}

const smooth = (u: number) => u * u * (3 - 2 * u);

function doorStep(s: State, room: Room, dt: number): void {
    const list = room.doors ?? [];
    for (let k = 0; k < list.length; k += 1) {
        const d = list[k]!;
        const b = room.solids[d.solid]!;
        const open = d.stay === false ? groupDown(s, room, d.group) : hasFlag(s, `group:${d.group}`);
        const was = s.realm.doors[k]!;
        const now = open ? Math.min(1, was + dt / DOOR_TIME) : Math.max(0, was - dt / DOOR_TIME);
        s.realm.doors[k] = now;
        if (now === was) continue;
        const riding = standsOn(s, b);
        const from = b.y;
        b.y = d.home.y + d.lift * smooth(now);
        if (riding) s.y += b.y - from;
        else if (overlaps(body(s), b) && s.y >= b.y + b.h - 0.5) s.y = b.y + b.h;
    }
}

/** Interrupteurs puis portes. `attack` : la zone de la frappe en cours. */
export function puzzleStep(s: State, room: Room, attack: Sphere | null, dt: number): void {
    if (room.switches) switchStep(s, room, attack, dt);
    if (room.doors) doorStep(s, room, dt);
}

function endRace(s: State, k: number, won: boolean): void {
    const r = s.realm;
    if (won) {
        const best = r.records[k]!;
        r.records[k] = best > 0 ? Math.min(best, r.raceTime) : r.raceTime;
        raiseFlag(s, `race:${k}`);
    }
    s.events.push(won ? 'raceWon' : 'raceFail');
    r.race = -1;
    r.raceRest = RACE_REST;
}

/** La borne de départ n° k que touche Brin, ou -1. */
function atStart(s: State, room: Room): number {
    const list = room.races ?? [];
    for (let k = 0; k < list.length; k += 1) {
        const p = list[k]!.start;
        if (Math.hypot(s.x - p.x, s.z - p.z) < 1.2 && Math.abs(s.y - p.y) < 2) return k;
    }
    return -1;
}

/** Courses : départ en entrant sur la borne, chrono, arrivée ou échec. */
export function raceStep(s: State, room: Room, dt: number): void {
    const list = room.races;
    if (!list) return;
    const r = s.realm;
    r.raceRest = Math.max(0, r.raceRest - dt);
    const start = atStart(s, room);
    const entered = start >= 0 && start !== r.raceInside;
    r.raceInside = start;
    if (r.race >= 0) {
        const race = list[r.race]!;
        r.raceTime += dt;
        const f = race.finish;
        if (Math.hypot(s.x - f.x, s.z - f.z) < f.radius && Math.abs(s.y - f.y) < 3) endRace(s, r.race, true);
        else if (r.raceTime > race.time || s.events.includes('respawn')) endRace(s, r.race, false);
        return;
    }
    if (!entered || r.raceRest > 0) return;
    r.race = start;
    r.raceTime = 0;
    s.events.push('raceStart');
}
