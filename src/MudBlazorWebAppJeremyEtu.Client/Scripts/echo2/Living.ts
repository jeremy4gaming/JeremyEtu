// Plateformes vivantes d'Echo v2 : nénuphars qui s'enfoncent doucement sous le poids de Brin puis remontent, troncs
// flottants qui font la navette d'une rive à l'autre, radeau que le courant de la cascade soulève. Leur place se
// calcule à partir du temps de la partie (et de l'enfoncement de chaque nénuphar, gardé dans l'état) : la simulation
// reste déterministe, et plusieurs parties peuvent partager le même niveau (chaque pas replace d'abord ses boîtes).
// Ce qui porte Brin le déplace avec lui (par les collisions : il ne traverse rien) ; ce qui le pousse le déplace hors
// de son chemin. Pur, sans rendu : testé sous Node.

import { body, moveAxis, overlaps } from './Collide.ts';
import type { Live, Room, Solid } from './Room.ts';
import { RADIUS, type State } from './Types.ts';

/** Vitesse à laquelle un nénuphar s'enfonce sous Brin, puis remonte quand il le quitte (c/s). */
const SINK_SPEED = 0.42;
const RISE_SPEED = 0.55;
/** Enfoncement maximal d'un nénuphar, s'il n'en précise pas. */
export const SINK_DEPTH = 0.3;

const smooth = (u: number) => u * u * (3 - 2 * u);

/** Avancement d'une navette (0 : à sa place, 1 : au bout) : attente, aller adouci, attente, retour. */
export function ferryPhase(l: Live, time: number): number {
    const travel = l.travel ?? 6;
    const wait = l.wait ?? 2;
    const cycle = 2 * (travel + wait);
    let t = ((((time + (l.offset ?? 0)) % cycle) + cycle) % cycle) - wait;
    if (t < 0) return 0;
    if (t < travel) return smooth(t / travel);
    t -= travel + wait;
    if (t < 0) return 1;
    return 1 - smooth(t / travel);
}

/** Écrit dans `out` le coin minimal de la boîte d'une plateforme vivante au temps `time`, enfoncée de `sink`. */
export function livePlace<T extends { x: number; y: number; z: number }>(
    l: Live,
    time: number,
    sink: number,
    out: T
): T {
    if (l.kind === 'sink') {
        out.x = l.home.x;
        out.y = l.home.y - sink;
        out.z = l.home.z;
        return out;
    }
    const k = ferryPhase(l, time);
    out.x = l.home.x + (l.dx ?? 0) * k;
    out.y = l.home.y + (l.dy ?? 0) * k;
    out.z = l.home.z + (l.dz ?? 0) * k;
    return out;
}

/** Brin repose sur la boîte `b` (pieds sur son dessus), ou s'y tient suspendu. */
function carries(s: State, b: Solid): boolean {
    if ((s.mode === 'hang' || s.mode === 'climb') && s.wall?.solid === b) return true;
    if (s.vy > 0.01 || Math.abs(s.y - (b.y + b.h)) > 0.03) return false;
    return s.x + RADIUS > b.x && s.x - RADIUS < b.x + b.w && s.z + RADIUS > b.z && s.z - RADIUS < b.z + b.d;
}

/** Une plateforme qui n'emporte pas Brin mais lui rentre dedans : il passe dessus, ou il est poussé de côté. */
function shove(s: State, b: Solid, dx: number, dz: number): void {
    if (!overlaps(body(s), b)) return;
    if (s.y >= b.y + b.h - 0.5) {
        s.y = b.y + b.h;
        return;
    }
    if (Math.abs(dx) >= Math.abs(dz)) s.x = dx > 0 ? b.x + b.w + RADIUS + 0.002 : b.x - RADIUS - 0.002;
    else s.z = dz > 0 ? b.z + b.d + RADIUS + 0.002 : b.z - RADIUS - 0.002;
}

/** Remet chaque plateforme vivante à sa place pour cette partie, au temps `time`. */
export function placeLives(s: State, room: Room, time: number): void {
    const lives = room.lives ?? [];
    for (let i = 0; i < lives.length; i += 1) {
        const l = lives[i]!;
        livePlace(l, time, s.lives[i] ?? 0, room.solids[l.solid]!);
    }
}

/**
 * Un pas des plateformes vivantes (au début du pas de Brin, `s.time` déjà avancé de `dt`) : les nénuphars
 * s'enfoncent ou remontent, les navettes avancent ; celle qui porte Brin l'emporte avec elle.
 */
export function livesStep(s: State, room: Room, dt: number): void {
    const lives = room.lives ?? [];
    if (!lives.length) return;
    placeLives(s, room, s.time - dt);
    let ride = -1;
    for (let i = 0; i < lives.length && ride < 0; i += 1) if (carries(s, room.solids[lives[i]!.solid]!)) ride = i;
    for (let i = 0; i < lives.length; i += 1) {
        const l = lives[i]!;
        const b = room.solids[l.solid]!;
        if (l.kind === 'sink') {
            const depth = l.depth ?? SINK_DEPTH;
            const sink = s.lives[i] ?? 0;
            s.lives[i] = i === ride ? Math.min(depth, sink + SINK_SPEED * dt) : Math.max(0, sink - RISE_SPEED * dt);
        }
        const fromX = b.x;
        const fromY = b.y;
        const fromZ = b.z;
        livePlace(l, s.time, s.lives[i] ?? 0, b);
        const dx = b.x - fromX;
        const dz = b.z - fromZ;
        if (i !== ride) {
            shove(s, b, dx, dz);
            continue;
        }
        // Posé : exactement sur le dessus (sans erreur d'arrondi qui le ferait « entrer » dans la boîte).
        s.y = s.mode === 'hang' || s.mode === 'climb' ? s.y + (b.y - fromY) : b.y + b.h;
        moveAxis(s, room, 'x', dx);
        moveAxis(s, room, 'z', dz);
    }
}

/** Une plateforme vivante, prête à poser dans un niveau : sa boîte (marquée vivante) et sa description. */
export function living(solids: Solid[], b: Solid, l: Omit<Live, 'solid' | 'home'>): Live {
    b.live = true;
    solids.push(b);
    return { ...l, solid: solids.length - 1, home: { x: b.x, y: b.y, z: b.z } };
}
