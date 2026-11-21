// Le monde qui réagit à Brin (logique pure, sans rendu, testée sous Node) :
// - cachettes : cosses fragiles (frappe, retombée dessus, attaque plongeante, plongeon), coques dures (on monte
//   dessus ; seules la frappe, l'attaque plongeante et le plongeon les cassent) et buissons qu'on frappe ; ce qu'elles
//   cachent (éclats, parfois un souvenir) jaillit puis se ramasse ; cassées, elles n'ont plus de collision ;
// - défis : une fleur-interrupteur touchée ou frappée fait éclore pour quelques secondes un parcours d'éclats de
//   rosée ; tous ramassés à temps, un souvenir apparaît ; ratés, ils s'évanouissent et on peut recommencer ;
// - ramassage, et palier : tous les 50 éclats, une feuille de vie rendue.

import { nearPickups } from './Broad.ts';
import { body, overlaps } from './Collide.ts';
import { setMode } from './Ground.ts';
import type { Box, Pickup, Room } from './Room.ts';
import { HEIGHT, MAX_HEALTH, RADIUS, type CacheState, type State, type TrialState } from './Types.ts';

/** Ce qui jaillit d'une cachette se ramasse après ce temps (s) : le temps de son vol. */
export const POP_TIME = 0.45;
/** Un prix apparaît en montant de la fleur pendant ce temps (s). */
export const PRIZE_TIME = 0.6;
/** Tous les SHARDS_PER_LEAF éclats, une feuille de vie revient. */
export const SHARDS_PER_LEAF = 50;
/** Rebond en cassant une cosse par-dessus (c/s). */
const HUSK_BOUNCE = 8;
/** La fleur se referme ce temps (s) après un échec, avant qu'on puisse relancer le défi. */
const TRIAL_REST = 1.2;
/** Buisson : rayon et hauteur de la zone qu'une frappe atteint. */
export const BUSH_RADIUS = 0.75;
const BUSH_HEIGHT = 1.1;
/** Une cassée part sous le monde (plus aucune collision). */
const GONE_Y = -1000;

export type Sphere = { x: number; y: number; z: number; r: number };

export function createCaches(room: Room): CacheState[] {
    return (room.caches ?? []).map(() => ({ open: 0, shake: 0 }));
}

export function createTrials(room: Room): TrialState[] {
    return (room.trials ?? []).map(() => ({ left: 0, won: false, since: 99, rest: 0 }));
}

/** Les cosses cassées de cette partie disparaissent (leur boîte part sous le monde), les autres sont en place. */
export function placeCaches(s: State, room: Room): void {
    const list = room.caches ?? [];
    for (let i = 0; i < list.length; i += 1) {
        const c = list[i]!;
        if (c.solid !== undefined) room.solids[c.solid]!.y = s.caches[i]!.open > 0 ? GONE_Y : c.y;
    }
}

/** La sphère touche-t-elle la boîte ? */
function sphereBox(h: Sphere, b: Box): boolean {
    const dx = Math.max(b.x - h.x, 0, h.x - (b.x + b.w));
    const dy = Math.max(b.y - h.y, 0, h.y - (b.y + b.h));
    const dz = Math.max(b.z - h.z, 0, h.z - (b.z + b.d));
    return Math.hypot(dx, dy, dz) < h.r;
}

/** La sphère touche-t-elle le cylindre posé en (x, y, z) ? */
function sphereColumn(h: Sphere, c: { x: number; y: number; z: number }, radius: number, height: number): boolean {
    const dy = Math.max(c.y - h.y, 0, h.y - (c.y + height));
    return Math.hypot(h.x - c.x, h.z - c.z) < h.r + radius && dy < h.r;
}

/** Ouvre la cachette n° i (une seule fois) ; un buisson frissonne à chaque coup. */
function open(s: State, room: Room, i: number): void {
    const st = s.caches[i]!;
    if (room.caches![i]!.kind === 'bush') {
        st.shake = 0.6;
        s.events.push('rustle');
    } else if (st.open === 0) s.events.push('break');
    if (st.open === 0) st.open = 1e-3;
}

/** Brin vient de se poser sur la boîte `b`. */
function landedOn(s: State, b: Box): boolean {
    if (!s.events.includes('land') || Math.abs(b.y + b.h - s.y) > 0.02) return false;
    return s.x + RADIUS > b.x && s.x - RADIUS < b.x + b.w && s.z + RADIUS > b.z && s.z - RADIUS < b.z + b.d;
}

function bounceOff(s: State): void {
    s.vy = HUSK_BOUNCE;
    s.jump = 'single';
    s.rising = false;
    setMode(s, 'air');
}

/** Brin en plongeon ou en glissade heurte-t-il la boîte (un peu devant lui) ? */
function lunges(s: State, b: Box): boolean {
    if (s.mode !== 'dive' && s.mode !== 'slide') return false;
    const reach = body(s);
    reach.x -= 0.12;
    reach.z -= 0.12;
    reach.w += 0.24;
    reach.d += 0.24;
    return overlaps(reach, b);
}

/**
 * Une cosse ou une coque : frappée, enfoncée d'une attaque plongeante (dessus ou tout près), heurtée en plongeon ;
 * la cosse, fragile, cède aussi quand on retombe dessus (et Brin rebondit : « top »).
 */
function shellHit(s: State, b: Box, fragile: boolean, attack: Sphere | null): 'hit' | 'top' | null {
    if (attack && sphereBox(attack, b)) return 'hit';
    const pounded = s.events.includes('poundLand');
    if (landedOn(s, b)) return pounded ? 'hit' : fragile ? 'top' : null;
    const near = Math.hypot(s.x - (b.x + b.w / 2), s.z - (b.z + b.d / 2));
    if (pounded && near < 1.4 + b.w / 2 && Math.abs(s.y - b.y) < 0.8) return 'hit';
    return lunges(s, b) ? 'hit' : null;
}

/** Cosse ou coque n° i encore intacte : cassée si elle est touchée. */
function podStep(s: State, room: Room, i: number, attack: Sphere | null): void {
    const c = room.caches![i]!;
    if (s.caches[i]!.open > 0) return;
    const how = shellHit(s, room.solids[c.solid!]!, c.kind === 'husk', attack);
    if (!how) return;
    open(s, room, i);
    if (how === 'top') bounceOff(s);
}

/** Buisson : frappé ou secoué par une attaque plongeante ; on le traverse en le faisant bruisser. */
function bushStep(s: State, room: Room, i: number, attack: Sphere | null): void {
    const c = room.caches![i]!;
    const near = Math.hypot(s.x - c.x, s.z - c.z);
    const pound = s.events.includes('poundLand') && near < 1.6 && Math.abs(s.y - c.y) < 0.8;
    if ((attack && sphereColumn(attack, c, BUSH_RADIUS, BUSH_HEIGHT)) || pound) open(s, room, i);
    else if (near < BUSH_RADIUS + RADIUS && Math.abs(s.y - c.y) < 0.6 && Math.hypot(s.vx, s.vz) > 2)
        s.caches[i]!.shake = Math.max(s.caches[i]!.shake, 0.3);
}

function caches(s: State, room: Room, attack: Sphere | null, dt: number): void {
    const list = room.caches ?? [];
    for (let i = 0; i < list.length; i += 1) {
        const st = s.caches[i]!;
        if (st.open > 0) st.open += dt;
        st.shake = Math.max(0, st.shake - dt);
        if (list[i]!.solid !== undefined) podStep(s, room, i, attack);
        else bushStep(s, room, i, attack);
    }
}

/** L'objet peut-il être ramassé maintenant ? (sorti de sa cachette, défi en cours, prix gagné) */
export function available(s: State, p: Pickup): boolean {
    if (p.after !== undefined && !s.realm.flags.includes(p.after)) return false;
    if (p.inside !== undefined && (s.caches[p.inside]?.open ?? 0) < POP_TIME) return false;
    if (p.trial !== undefined && !((s.trials[p.trial]?.left ?? 0) > 0)) return false;
    if (p.prize !== undefined) {
        const t = s.trials[p.prize];
        if (!t?.won || t.since < PRIZE_TIME) return false;
    }
    return true;
}

/** Un éclat de plus : au palier, une feuille de vie revient (si elle manque). */
function gainShard(s: State): void {
    s.shards += 1;
    s.events.push('shard');
    if (s.shards % SHARDS_PER_LEAF === 0 && s.health < MAX_HEALTH) {
        s.health += 1;
        s.events.push('leaf');
    }
}

/** Goutte de Source, objet de quête, souvenir, rosée ou éclat : ce que compte la partie. */
function gain(s: State, p: Pickup): void {
    if (p.kind === 'memory') {
        s.memories += 1;
        s.events.push('memory');
    } else if (p.kind === 'drop') {
        s.realm.drops += 1;
        s.events.push('drop');
    } else if (p.kind === 'item') {
        const name = p.item ?? '';
        s.realm.carry[name] = (s.realm.carry[name] ?? 0) + 1;
        s.events.push('item');
    } else if (p.kind === 'dew') s.events.push('dew');
    else gainShard(s);
}

/** Ramasse ce que Brin touche (distance au milieu de son corps). */
function collect(s: State, room: Room): void {
    const pickups = room.pickups ?? [];
    const near = nearPickups(room, s.x, s.z, 1);
    for (let k = 0; k < near.length; k += 1) {
        const i = near[k]!;
        const p = pickups[i]!;
        if (s.taken[i] || !available(s, p)) continue;
        const reach = p.kind === 'memory' || p.kind === 'drop' ? 0.95 : 0.75;
        if (Math.hypot(p.x - s.x, p.y - (s.y + HEIGHT / 2), p.z - s.z) > reach) continue;
        s.taken[i] = true;
        gain(s, p);
    }
}

/** Tous les éclats de rosée du défi n° k sont-ils ramassés ? */
function allDew(s: State, room: Room, k: number): boolean {
    const pickups = room.pickups ?? [];
    for (let i = 0; i < pickups.length; i += 1) if (pickups[i]!.trial === k && !s.taken[i]) return false;
    return true;
}

/** Remet en place (non ramassés) les éclats de rosée du défi n° k. */
function resetDew(s: State, room: Room, k: number): void {
    const pickups = room.pickups ?? [];
    for (let i = 0; i < pickups.length; i += 1) if (pickups[i]!.trial === k) s.taken[i] = false;
}

/** La fleur du défi est-elle touchée (contact, frappe, attaque plongeante tout près) ? */
function touchesFlower(s: State, f: { x: number; y: number; z: number }, attack: Sphere | null): boolean {
    const near = Math.hypot(s.x - f.x, s.z - f.z);
    if (near < 0.9 && s.y > f.y - 0.5 && s.y < f.y + 1.6) return true;
    if (s.events.includes('poundLand') && near < 1.8 && Math.abs(s.y - f.y) < 0.8) return true;
    return !!attack && sphereColumn(attack, f, 0.5, 1.3);
}

function trials(s: State, room: Room, attack: Sphere | null, dt: number): void {
    const list = room.trials ?? [];
    for (let k = 0; k < list.length; k += 1) {
        const tr = list[k]!;
        const st = s.trials[k]!;
        st.since += dt;
        st.rest = Math.max(0, st.rest - dt);
        if (st.won) continue;
        if (st.left > 0) {
            st.left = Math.max(0, st.left - dt);
            if (allDew(s, room, k)) {
                st.won = true;
                st.left = 0;
                st.since = 0;
                s.events.push('trialWon');
            } else if (st.left === 0) {
                resetDew(s, room, k);
                st.since = 0;
                st.rest = TRIAL_REST;
                s.events.push('trialFail');
            }
            continue;
        }
        if (st.rest > 0 || !touchesFlower(s, tr, attack)) continue;
        resetDew(s, room, k);
        st.left = tr.time;
        st.since = 0;
        s.events.push('trialStart');
    }
}

/** Le numéro du défi en cours, ou -1 : pour le minuteur du HUD. */
export function runningTrial(s: State): number {
    for (let k = 0; k < s.trials.length; k += 1) if (s.trials[k]!.left > 0) return k;
    return -1;
}

/** Un pas du monde qui réagit : cachettes, ramassage, défis. `attack` : la zone de la frappe en cours (ou null). */
export function playStep(s: State, room: Room, attack: Sphere | null, dt: number): void {
    caches(s, room, attack, dt);
    collect(s, room);
    trials(s, room, attack, dt);
}
