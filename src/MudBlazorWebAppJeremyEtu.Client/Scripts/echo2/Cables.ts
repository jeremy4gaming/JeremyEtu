// Câbles du monde ouvert (pur, sans rendu) : tyroliennes et lianes. Brin s'y accroche en l'air par les mains ; tenu,
// il est montré suspendu (mode `hang`, sans rebord : `wall` reste vide) et la simulation saute ses phases de contrôle
// et de déplacement (Sim.ts).
// - Tyrolienne : il glisse vers le bout le plus bas, de plus en plus vite selon la pente ; sauter le lâche avec son
//   élan (plus une impulsion), s'accroupir le laisse tomber, le bout du câble le lâche.
// - Liane : un pendule accroché en `a` ; on saisit son bout, le stick (dans l'axe du balancement) la relance ; sauter
//   lâche avec la vitesse du balancement, plus un bond.

import { setMode, stick } from './Ground.ts';
import { HANDS } from './Flows.ts';
import type { Cable, Point } from './MechanicTypes.ts';
import type { Room } from './Room.ts';
import type { Tuning } from './Tuning.ts';
import { type Intent, type State } from './Types.ts';

/** Distance des mains au câble pour s'y accrocher (cases). */
export const ZIP_REACH = 0.75;
export const VINE_REACH = 0.9;
/** Tyrolienne : vitesse de départ minimale, maximale (c/s), part de la gravité le long de la pente. */
const ZIP_MIN = 4;
export const ZIP_MAX = 15;
const ZIP_PULL = 0.4;
/** Liane : gravité du pendule (part de celle de Brin), relance au stick (c/s²), amortissement, angle maximal. */
const VINE_GRAVITY = 0.6;
const VINE_PUMP = 10;
const VINE_DAMP = 0.12;
export const VINE_MAX = 1.35;
/** Impulsions au lâcher (c/s) et repos avant de reprendre un câble (s). */
const ZIP_HOP = 8;
const VINE_HOP = 5;
const REST = 0.45;

/** Paramètre (0 à 1) du point du segment a–b le plus proche de p. */
export function closestOn(a: Point, b: Point, px: number, py: number, pz: number): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz;
    if (len2 < 1e-9) return 0;
    const u = ((px - a.x) * dx + (py - a.y) * dy + (pz - a.z) * dz) / len2;
    return u < 0 ? 0 : u > 1 ? 1 : u;
}

export const cableLength = (c: Cable) => Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z);

function hold(s: State, i: number, event: 'zip' | 'swing'): void {
    s.realm.ride = i;
    s.buffer = 0;
    s.wall = null;
    s.rising = false;
    s.jump = 'none';
    setMode(s, 'hang');
    s.events.push('grab', event);
}

/** Tyrolienne saisie : sens de la glisse (vers le bas, ou selon l'élan si le câble est à plat). */
function grabZip(s: State, c: Cable, i: number, u: number): void {
    const len = cableLength(c);
    const ux = (c.b.x - c.a.x) / len;
    const uz = (c.b.z - c.a.z) / len;
    const along = s.vx * ux + s.vz * uz;
    const flat = Math.abs(c.b.y - c.a.y) < 0.3;
    const sign = flat ? (along >= 0 ? 1 : -1) : c.a.y >= c.b.y ? 1 : -1;
    s.realm.rideAt = u;
    s.realm.rideYaw = sign;
    s.realm.rideSpeed = Math.max(ZIP_MIN, along * sign);
    hold(s, i, 'zip');
}

/** Liane saisie : le plan du balancement suit l'élan (ou le regard), l'angle et la vitesse viennent de Brin. */
function grabVine(s: State, c: Cable, i: number): void {
    const speed = Math.hypot(s.vx, s.vz);
    const yaw = speed > 1 ? Math.atan2(s.vx, s.vz) : s.yaw;
    const len = cableLength(c);
    const off = (s.x - c.a.x) * Math.sin(yaw) + (s.z - c.a.z) * Math.cos(yaw);
    s.realm.rideYaw = yaw;
    s.realm.rideAt = Math.max(-VINE_MAX, Math.min(VINE_MAX, Math.asin(Math.max(-1, Math.min(1, off / len)))));
    s.realm.rideSpeed = speed / len;
    hold(s, i, 'swing');
}

/** En l'air : s'accroche au premier câble à portée des mains. */
export function grabCables(s: State, room: Room): void {
    const list = room.cables;
    const r = s.realm;
    if (!list || r.ride >= 0 || r.rideRest > 0) return;
    if (s.mode !== 'air' && s.mode !== 'glide' && s.mode !== 'wall') return;
    const hy = s.y + HANDS;
    for (let i = 0; i < list.length; i += 1) {
        const c = list[i]!;
        if (c.kind === 'vine') {
            if (Math.hypot(s.x - c.b.x, hy - c.b.y, s.z - c.b.z) < VINE_REACH) return grabVine(s, c, i);
            continue;
        }
        const u = closestOn(c.a, c.b, s.x, hy, s.z);
        const px = c.a.x + (c.b.x - c.a.x) * u;
        const py = c.a.y + (c.b.y - c.a.y) * u;
        const pz = c.a.z + (c.b.z - c.a.z) * u;
        if (Math.hypot(s.x - px, hy - py, s.z - pz) < ZIP_REACH) return grabZip(s, c, i, u);
    }
}

/** Lâche le câble avec la vitesse actuelle (déjà dans s.v*) ; `hop` : impulsion vers le haut d'un saut. */
function release(s: State, t: Tuning, hop: number): void {
    s.realm.ride = -1;
    s.realm.rideRest = REST;
    if (hop > 0) {
        s.vy = Math.max(s.vy, 0) + hop;
        s.events.push('jump');
    }
    s.gravity = t.gravity;
    s.airCap = Math.max(t.airSpeedMin, Math.min(t.airSpeedMax * 1.4, Math.hypot(s.vx, s.vz)));
    s.jump = hop > 0 ? 'single' : 'none';
    s.buffer = 0;
    s.coyote = 0;
    setMode(s, 'air');
    s.events.push('release');
}

function zipStep(s: State, c: Cable, intent: Intent, t: Tuning, dt: number): boolean {
    const r = s.realm;
    const len = cableLength(c);
    const sign = r.rideYaw;
    const dx = ((c.b.x - c.a.x) / len) * sign;
    const dy = ((c.b.y - c.a.y) / len) * sign;
    const dz = ((c.b.z - c.a.z) / len) * sign;
    r.rideSpeed = Math.max(ZIP_MIN * 0.5, Math.min(ZIP_MAX, r.rideSpeed - t.gravity * ZIP_PULL * dy * dt));
    r.rideAt += (sign * r.rideSpeed * dt) / len;
    const end = r.rideAt <= 0 || r.rideAt >= 1;
    r.rideAt = Math.max(0, Math.min(1, r.rideAt));
    s.x = c.a.x + (c.b.x - c.a.x) * r.rideAt;
    s.y = c.a.y + (c.b.y - c.a.y) * r.rideAt - HANDS;
    s.z = c.a.z + (c.b.z - c.a.z) * r.rideAt;
    s.vx = dx * r.rideSpeed;
    s.vy = dy * r.rideSpeed;
    s.vz = dz * r.rideSpeed;
    if (Math.abs(dx) + Math.abs(dz) > 1e-3) s.yaw = Math.atan2(dx, dz);
    if (s.buffer > 0 || intent.jumpPressed) release(s, t, ZIP_HOP);
    else if (intent.crouchPressed || end) release(s, t, 0);
    return s.realm.ride >= 0;
}

function vineStep(s: State, c: Cable, intent: Intent, t: Tuning, dt: number): boolean {
    const r = s.realm;
    const len = cableLength(c);
    const hx = Math.sin(r.rideYaw);
    const hz = Math.cos(r.rideYaw);
    const { r: push } = stick(intent);
    const along = push > 0.2 ? intent.moveX * hx + intent.moveZ * hz : 0;
    const accel =
        (-(t.gravity * VINE_GRAVITY) / len) * Math.sin(r.rideAt) +
        (along * VINE_PUMP * Math.cos(r.rideAt)) / len -
        VINE_DAMP * r.rideSpeed;
    r.rideSpeed += accel * dt;
    r.rideAt += r.rideSpeed * dt;
    if (Math.abs(r.rideAt) > VINE_MAX) {
        r.rideAt = Math.sign(r.rideAt) * VINE_MAX;
        r.rideSpeed = 0;
    }
    const sin = Math.sin(r.rideAt);
    const cos = Math.cos(r.rideAt);
    s.x = c.a.x + hx * len * sin;
    s.y = c.a.y - len * cos - HANDS;
    s.z = c.a.z + hz * len * sin;
    const v = len * r.rideSpeed;
    s.vx = hx * v * cos;
    s.vy = v * sin;
    s.vz = hz * v * cos;
    s.yaw = r.rideSpeed >= 0 ? r.rideYaw : r.rideYaw + Math.PI;
    if (s.buffer > 0 || intent.jumpPressed) release(s, t, VINE_HOP);
    else if (intent.crouchPressed) release(s, t, 0);
    return s.realm.ride >= 0;
}

/** Brin tenu par un câble : un pas ; renvoie vrai s'il y est encore (la simulation saute alors contrôle et déplacement). */
export function rideStep(s: State, room: Room, intent: Intent, t: Tuning, dt: number): boolean {
    const r = s.realm;
    r.rideRest = Math.max(0, r.rideRest - dt);
    if (r.ride < 0) return false;
    const c = room.cables?.[r.ride];
    if (!c) {
        r.ride = -1;
        return false;
    }
    return c.kind === 'zip' ? zipStep(s, c, intent, t, dt) : vineStep(s, c, intent, t, dt);
}

/** Bout d'une liane au repos ou tenue (rendu) : écrit dans `out`. */
export function vineEnd(s: State, room: Room, i: number, out: Point): Point {
    const c = room.cables![i]!;
    if (s.realm.ride !== i) {
        out.x = c.b.x;
        out.y = c.b.y;
        out.z = c.b.z;
        return out;
    }
    out.x = s.x;
    out.y = s.y + HANDS;
    out.z = s.z;
    return out;
}
