// Habitants du monde ouvert (pur, sans rendu) : des créatures qui parlent et donnent de petites quêtes. Frapper à
// côté d'un habitant ouvre le dialogue (Brin s'arrête, ils se font face) ; saut ou frappe : réplique suivante.
// Quêtes : rapporter des objets (`bring`), retrouver quelque chose puis revenir (`find`), accompagner l'habitant le
// long d'un chemin (`escort` : il n'avance que si Brin reste près de lui). Étapes : 0 rien demandé, 1 quête donnée,
// 2 prête à rendre, 3 finie (drapeau `quest:<id>`).

import { setMode } from './Ground.ts';
import { terrainHeight } from './Heightfield.ts';
import type { Dweller, DwellerState } from './MechanicTypes.ts';
import { raiseFlag } from './Puzzle.ts';
import type { Room } from './Room.ts';
import { RADIUS, type Intent, type State } from './Types.ts';

/** Portée de la parole (cases), rayon du corps d'un habitant, vitesse d'escorte (c/s), distance d'attente. */
export const TALK_REACH = 1.8;
const DWELLER_RADIUS = 0.45;
export const ESCORT_SPEED = 2.4;
export const ESCORT_LEASH = 7;
/** Retrouver : rayon autour de la cible. */
const FIND_REACH = 1.5;

export function createDwellers(room: Room): DwellerState[] {
    return (room.dwellers ?? []).map((d) => ({ x: d.x, y: d.y, z: d.z, yaw: d.yaw, stage: 0, leg: 0 }));
}

/** Les répliques que dit l'habitant n° k maintenant, selon l'étape de sa quête. */
export function linesOf(s: State, room: Room, k: number): string[] {
    const d = room.dwellers![k]!;
    const q = d.quest;
    const stage = s.realm.dwellers[k]!.stage;
    if (!q || stage === 3) return d.lines;
    if (stage === 0) return q.ask;
    if (stage === 2) return q.thanks;
    return q.wait ?? d.lines;
}

/** Le dialogue en cours, pour l'affichage (nom, réplique, rang), ou null. */
export function dialog(s: State, room: Room): { name: string; text: string; index: number; count: number } | null {
    const k = s.realm.talk;
    if (k < 0) return null;
    const lines = linesOf(s, room, k);
    return { name: room.dwellers![k]!.name, text: lines[s.realm.line] ?? '', index: s.realm.line, count: lines.length };
}

/** L'habitant le plus proche à portée de parole, ou -1. */
export function dwellerNear(s: State): number {
    const list = s.realm.dwellers;
    let best = -1;
    let dist = TALK_REACH;
    for (let k = 0; k < list.length; k += 1) {
        const d = list[k]!;
        const near = Math.hypot(d.x - s.x, d.z - s.z);
        if (near < dist && Math.abs(d.y - s.y) < 1.5) {
            dist = near;
            best = k;
        }
    }
    return best;
}

/** Une quête « rapporter » est-elle remplie ? */
function carried(s: State, d: Dweller): boolean {
    const q = d.quest;
    return q?.kind === 'bring' && (s.realm.carry[q.item ?? ''] ?? 0) >= (q.count ?? 1);
}

function openTalk(s: State, room: Room, k: number): void {
    const st = s.realm.dwellers[k]!;
    const d = room.dwellers![k]!;
    if (st.stage === 1 && carried(s, d)) st.stage = 2;
    s.realm.talk = k;
    s.realm.line = 0;
    s.attack = 0;
    // Le coup qui a ouvert le dialogue n'en est pas un.
    const swing = s.events.indexOf('attack');
    if (swing >= 0) s.events.splice(swing, 1);
    s.vx = s.vz = 0;
    s.yaw = Math.atan2(st.x - s.x, st.z - s.z);
    st.yaw = Math.atan2(s.x - st.x, s.z - st.z);
    setMode(s, 'ground');
    s.events.push('talk');
}

/** Fin d'un dialogue : la quête avance. */
function closeTalk(s: State, room: Room, k: number): void {
    const st = s.realm.dwellers[k]!;
    const d = room.dwellers![k]!;
    s.realm.talk = -1;
    if (!d.quest) return;
    if (st.stage === 0) {
        st.stage = carried(s, d) ? 2 : 1;
        s.events.push('questGiven');
    } else if (st.stage === 2) {
        st.stage = 3;
        if (d.quest.kind === 'bring') s.realm.carry[d.quest.item ?? ''] = 0;
        raiseFlag(s, `quest:${d.id}`);
        s.events.push('questDone');
    }
}

/**
 * Dialogue : avant le contrôle de Brin. Ouvre (frappe au sol près d'un habitant), avance ou ferme. Renvoie vrai si
 * Brin parle (la simulation l'immobilise).
 */
export function talkStep(s: State, room: Room, intent: Intent): boolean {
    if (!room.dwellers) return false;
    const r = s.realm;
    if (r.talk < 0) {
        if (!intent.attackPressed || s.mode !== 'ground' || r.ride >= 0) return false;
        const k = dwellerNear(s);
        if (k < 0) return false;
        openTalk(s, room, k);
        return true;
    }
    s.attack = 0;
    s.vx = s.vz = 0;
    // Brin emporté loin (voyage, relève) : le dialogue s'interrompt, sans suite.
    const st = r.dwellers[r.talk]!;
    if (Math.hypot(st.x - s.x, st.z - s.z) > TALK_REACH * 2) {
        r.talk = -1;
        return false;
    }
    if (intent.jumpPressed || intent.attackPressed) {
        r.line += 1;
        s.buffer = 0;
        if (r.line >= linesOf(s, room, r.talk).length) closeTalk(s, room, r.talk);
        else s.events.push('line');
    }
    return true;
}

/** Escorte : l'habitant suit son chemin tant que Brin reste près ; au bout, la quête est prête à rendre. */
function escort(s: State, room: Room, d: Dweller, st: DwellerState, dt: number): void {
    const path = d.quest!.path ?? [];
    if (Math.hypot(st.x - s.x, st.z - s.z) > ESCORT_LEASH) return;
    const p = path[st.leg];
    if (!p) {
        st.stage = 2;
        s.events.push('found');
        return;
    }
    const dx = p.x - st.x;
    const dz = p.z - st.z;
    const left = Math.hypot(dx, dz);
    const stepLen = ESCORT_SPEED * dt;
    if (left <= stepLen) {
        st.x = p.x;
        st.z = p.z;
        st.leg += 1;
    } else {
        st.x += (dx / left) * stepLen;
        st.z += (dz / left) * stepLen;
        st.yaw = Math.atan2(dx, dz);
    }
    const ground = terrainHeight(room.terrain, st.x, st.z);
    st.y = Number.isFinite(ground) ? Math.max(ground, Math.min(st.y, p.y)) : p.y;
}

/** Brin ne traverse pas un habitant : il est écarté de son corps. */
function push(s: State, st: DwellerState): void {
    const dx = s.x - st.x;
    const dz = s.z - st.z;
    const d = Math.hypot(dx, dz);
    const min = DWELLER_RADIUS + RADIUS;
    if (d >= min || d < 1e-6 || s.y > st.y + 1.1 || s.y + 1.4 < st.y) return;
    s.x = st.x + (dx / d) * min;
    s.z = st.z + (dz / d) * min;
}

/** Quêtes en cours (retrouver, escorter) et corps des habitants. */
export function dwellerStep(s: State, room: Room, dt: number): void {
    const list = room.dwellers;
    if (!list) return;
    for (let k = 0; k < list.length; k += 1) {
        const d = list[k]!;
        const st = s.realm.dwellers[k]!;
        push(s, st);
        if (st.stage !== 1 || !d.quest) continue;
        if (d.quest.kind === 'escort') escort(s, room, d, st, dt);
        else if (d.quest.kind === 'find' && d.quest.target) {
            const t = d.quest.target;
            if (Math.hypot(s.x - t.x, s.z - t.z) < FIND_REACH && Math.abs(s.y - t.y) < 2) {
                st.stage = 2;
                s.events.push('found');
            }
        }
    }
}
