// Plateformes rythmées du monde ouvert (pur, sans rendu) : plateaux tournants qui emportent Brin, dalles qui basculent
// à intervalles réguliers, plateformes qui apparaissent et disparaissent en rythme. Leur état se calcule à partir du
// temps de la partie (déterministe) ; absente, la boîte part sous le monde (plus de collision). Une plateforme qui
// réapparaît sur Brin le pose dessus, ou l'écarte.

import { body, moveAxis, overlaps } from './Collide.ts';
import { wrap } from './Ground.ts';
import type { Rhythm } from './MechanicTypes.ts';
import type { Room, Solid } from './Room.ts';
import { RADIUS, type State } from './Types.ts';

/** Une absente part ici (plus aucune collision). */
const GONE_Y = -1000;
/** Bascule : tremble ce temps avant (s), reste vide ce temps (s). */
export const FLIP_WARN = 0.6;
export const FLIP_GONE = 0.9;
/** Apparition : prévient ce temps avant de partir (s). */
export const BLINK_WARN = 0.5;

/** État affiché d'une plateforme rythmée (réutilisé). */
export interface RhythmLook {
    present: boolean;
    /** Tremblement d'avertissement (0 à 1). */
    warn: number;
    /** Angle du plateau tournant (rad) ; avancement de la bascule (0 à 1) ; apparition (0 à 1). */
    angle: number;
    flip: number;
    grow: number;
}

/** Ajoute à `solids` la boîte d'une plateforme rythmée (marquée vivante) et rend son entrée pour `room.rhythms`. */
export function rhythmic(solids: Solid[], b: Solid, o: Omit<Rhythm, 'solid' | 'home'>): Rhythm {
    b.live = true;
    solids.push(b);
    return { ...o, solid: solids.length - 1, home: { x: b.x, y: b.y, z: b.z } };
}

const cycle = (time: number, period: number) => ((time % period) + period) % period;

/** État de la plateforme rythmée `r` au temps `time` (écrit dans `out`). */
export function rhythmLook(r: Rhythm, time: number, out: RhythmLook): RhythmLook {
    const t = time + (r.offset ?? 0);
    out.present = true;
    out.warn = 0;
    out.angle = 0;
    out.flip = 0;
    out.grow = 1;
    if (r.kind === 'turn') {
        out.angle = t * (r.speed ?? 0.25) * Math.PI * 2;
        return out;
    }
    if (r.kind === 'flip') {
        const p = Math.max(FLIP_WARN + FLIP_GONE + 0.5, r.period ?? 4);
        const c = cycle(t, p);
        const gone = p - FLIP_GONE;
        out.present = c < gone;
        out.warn = c >= gone - FLIP_WARN && c < gone ? (c - (gone - FLIP_WARN)) / FLIP_WARN : 0;
        out.flip = c >= gone ? (c - gone) / FLIP_GONE : 0;
        return out;
    }
    const p = Math.max(1, r.period ?? 3);
    const on = p * Math.max(0.1, Math.min(0.95, r.on ?? 0.5));
    const c = cycle(t, p);
    out.present = c < on;
    out.warn = out.present && c > on - BLINK_WARN ? (c - (on - BLINK_WARN)) / BLINK_WARN : 0;
    out.grow = out.present ? Math.min(1, c / 0.25) : 0;
    return out;
}

/** Brin se tient-il sur la boîte (pieds sur son dessus) ? */
function standsOn(s: State, b: Solid): boolean {
    if (s.vy > 0.01 || Math.abs(s.y - (b.y + b.h)) > 0.03) return false;
    return s.x + RADIUS > b.x && s.x - RADIUS < b.x + b.w && s.z + RADIUS > b.z && s.z - RADIUS < b.z + b.d;
}

/** Une plateforme réapparue dans Brin : posé dessus s'il était au-dessus de son milieu, sinon écarté par le côté. */
function clear(s: State, b: Solid): void {
    if (!overlaps(body(s), b)) return;
    if (s.y >= b.y + b.h * 0.5) {
        s.y = b.y + b.h;
        s.vy = Math.max(0, s.vy);
        return;
    }
    const cx = b.x + b.w / 2;
    const cz = b.z + b.d / 2;
    const ex = (b.w / 2 + RADIUS - Math.abs(s.x - cx)) / b.w;
    const ez = (b.d / 2 + RADIUS - Math.abs(s.z - cz)) / b.d;
    if (ex < ez) s.x = s.x < cx ? b.x - RADIUS - 0.002 : b.x + b.w + RADIUS + 0.002;
    else s.z = s.z < cz ? b.z - RADIUS - 0.002 : b.z + b.d + RADIUS + 0.002;
}

/** Plateau tournant : Brin posé dessus tourne avec lui autour de son centre (par les collisions). */
function carryTurn(s: State, room: Room, b: Solid, r: Rhythm, dt: number): void {
    if (!standsOn(s, b) || s.realm.ride >= 0) return;
    const a = (r.speed ?? 0.25) * Math.PI * 2 * dt;
    const cx = b.x + b.w / 2;
    const cz = b.z + b.d / 2;
    const dx = s.x - cx;
    const dz = s.z - cz;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    moveAxis(s, room, 'x', cx + dx * cos + dz * sin - s.x);
    moveAxis(s, room, 'z', cz - dx * sin + dz * cos - s.z);
    s.yaw = wrap(s.yaw + a);
}

const look: RhythmLook = { present: true, warn: 0, angle: 0, flip: 0, grow: 1 };

/** Un pas des plateformes rythmées (au début du pas de Brin). */
export function rhythmStep(s: State, room: Room, dt: number): void {
    const list = room.rhythms;
    if (!list) return;
    for (let i = 0; i < list.length; i += 1) {
        const r = list[i]!;
        const b = room.solids[r.solid]!;
        rhythmLook(r, s.time, look);
        if (r.kind === 'turn') {
            carryTurn(s, room, b, r, dt);
            continue;
        }
        b.y = look.present ? r.home.y : GONE_Y;
        if (look.present) clear(s, b);
    }
}
