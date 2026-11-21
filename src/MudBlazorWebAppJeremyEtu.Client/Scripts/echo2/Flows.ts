// Ce qui porte et pousse Brin dans le monde ouvert (pur, sans rendu) :
// - courants d'air ascendants : en plané, Brin monte jusqu'en haut de la colonne et y flotte ; sans planer, sa chute
//   est freinée ;
// - fleurs-rebonds : il rebondit sur leur corolle, plus haut à chaque fleur enchaînée (et après une attaque
//   plongeante), et peut planer ensuite ;
// - courants d'eau : la boîte d'eau entraîne Brin dont les pieds y sont (jets verticaux : ils le soulèvent).

import { moveAxis } from './Collide.ts';
import { setMode } from './Ground.ts';
import type { Room } from './Room.ts';
import { reliefAxis } from './Slope.ts';
import type { Tuning } from './Tuning.ts';
import { HEIGHT, type State } from './Types.ts';

/** Vitesse de montée par défaut dans un courant d'air (c/s), et accélération vers elle (plus forte que la gravité). */
export const UPDRAFT_LIFT = 7;
const UPDRAFT_ACCEL = 80;
/** Sans planer, la chute est bornée à cette vitesse dans la colonne (c/s). */
const UPDRAFT_FALL = 4;
/** Fleurs : rayon et hauteur de rebond par défaut, fenêtre d'enchaînement (s), multiplicateurs. */
export const BLOOM_RADIUS = 0.9;
export const BLOOM_HEIGHT = 3.5;
export const BLOOM_CHAIN_TIME = 1.4;
export const BLOOM_CHAIN = [1, 1.3, 1.6] as const;
/** Épaisseur de la corolle : Brin qui tombe dans cette tranche sous son dessus rebondit. */
const BLOOM_DEPTH = 0.6;

const inColumn = (s: State, u: { x: number; y: number; z: number; radius: number; height: number }) =>
    Math.hypot(s.x - u.x, s.z - u.z) < u.radius && s.y >= u.y - 0.5 && s.y <= u.y + u.height;

/** Colonnes d'air : la première où se trouve Brin le porte. */
export function updraftStep(s: State, room: Room, dt: number): void {
    const list = room.updrafts;
    if (!list) return;
    let inside = -1;
    for (let i = 0; i < list.length && inside < 0; i += 1) if (inColumn(s, list[i]!)) inside = i;
    if (inside >= 0 && s.realm.draft !== inside && (s.mode === 'glide' || s.mode === 'air')) s.events.push('updraft');
    s.realm.draft = inside;
    if (inside < 0) return;
    const u = list[inside]!;
    if (s.mode === 'glide') {
        // La poussée s'éteint dans les 3 dernières cases : Brin flotte en haut de la colonne.
        const fade = Math.max(0, Math.min(1, (u.y + u.height - s.y) / 3));
        const target = (u.lift ?? UPDRAFT_LIFT) * fade;
        if (s.vy < target) s.vy = Math.min(target, s.vy + UPDRAFT_ACCEL * dt);
        s.rising = false;
    } else if (s.mode === 'air' && s.vy < -UPDRAFT_FALL) s.vy = -UPDRAFT_FALL;
}

/** Brin vient-il de tomber sur la corolle de la fleur `b` ? */
function onCorolla(s: State, b: { x: number; y: number; z: number; radius?: number }): boolean {
    if (s.vy > 0 || s.mode === 'hang' || s.mode === 'climb') return false;
    if (Math.hypot(s.x - b.x, s.z - b.z) > (b.radius ?? BLOOM_RADIUS)) return false;
    return s.y <= b.y + 0.02 && s.y >= b.y - BLOOM_DEPTH;
}

/** Fleurs-rebonds. `pounded` : Brin arrivait en attaque plongeante. */
export function bloomStep(s: State, room: Room, t: Tuning, pounded: boolean, dt: number): void {
    const r = s.realm;
    r.sinceBloom += dt;
    const list = room.blooms;
    if (!list) return;
    for (let i = 0; i < list.length; i += 1) {
        const b = list[i]!;
        if (!onCorolla(s, b)) continue;
        r.chain = r.sinceBloom < BLOOM_CHAIN_TIME && r.bloom !== i ? Math.min(BLOOM_CHAIN.length - 1, r.chain + 1) : 0;
        r.sinceBloom = 0;
        r.bloom = i;
        const height = (b.height ?? BLOOM_HEIGHT) * BLOOM_CHAIN[r.chain]! * (pounded ? 1.4 : 1);
        s.y = b.y;
        s.vy = Math.sqrt(2 * t.gravity * height);
        s.gravity = t.gravity;
        s.airCap = Math.max(t.airSpeedMin, Math.hypot(s.vx, s.vz));
        s.jump = 'single';
        s.rising = false;
        s.holdLeft = 0;
        s.buffer = 0;
        s.wall = null;
        setMode(s, 'air');
        s.events.push('spring', 'bloom');
        return;
    }
}

/** Les pieds de Brin sont-ils dans la boîte ? */
const feetIn = (s: State, c: { x: number; y: number; z: number; w: number; h: number; d: number }) =>
    s.x >= c.x && s.x <= c.x + c.w && s.z >= c.z && s.z <= c.z + c.d && s.y + 0.1 >= c.y && s.y + 0.1 <= c.y + c.h;

/** Courants d'eau et jets : entraînent Brin dont les pieds sont dans la boîte (sans traverser les murs). */
export function currentStep(s: State, room: Room, dt: number): void {
    const list = room.currents;
    if (!list || s.mode === 'hang' || s.mode === 'climb') return;
    for (const c of list) {
        if (!feetIn(s, c)) continue;
        const dx = c.flowX * dt;
        const dz = c.flowZ * dt;
        moveAxis(s, room, 'x', dx);
        reliefAxis(s, room, 'x', dx);
        moveAxis(s, room, 'z', dz);
        reliefAxis(s, room, 'z', dz);
        if ((c.flowY ?? 0) > 0 && s.vy < c.flowY!) {
            s.vy = c.flowY!;
            if (s.mode !== 'air' && s.mode !== 'glide') {
                s.jump = 'none';
                setMode(s, 'air');
            }
        }
        return;
    }
}

/** Hauteur des mains de Brin (câbles). */
export const HANDS = HEIGHT + 0.05;
