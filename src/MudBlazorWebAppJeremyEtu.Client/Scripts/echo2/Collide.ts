// Collisions d'Echo v2 : Brin (une boîte) contre des boîtes alignées sur les axes, résolues axe par axe.
// Aussi : le sol sous les pieds, les murs touchés et les rebords accrochables.

import type { Box, Room } from './Room.ts';
import type { Tuning } from './Tuning.ts';
import { HEIGHT, RADIUS, type Contact, type State } from './Types.ts';

const SKIN = 0.001;
const PROBE = 0.05;
/** Suspendu à un rebord, les pieds sont à cette distance sous son sommet (les mains juste au-dessus de la tête). */
export const HANG_DROP = HEIGHT - 0.1;

export function body(p: { x: number; y: number; z: number }, height = HEIGHT): Box {
    return { x: p.x - RADIUS, y: p.y, z: p.z - RADIUS, w: RADIUS * 2, h: height, d: RADIUS * 2 };
}

export function overlaps(a: Box, b: Box): boolean {
    return (
        a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y && a.z < b.z + b.d && a.z + a.d > b.z
    );
}

export function blocked(room: Room, b: Box): boolean {
    return room.solids.some((s) => overlaps(b, s));
}

export function moveAxis(s: State, room: Room, axis: 'x' | 'z', delta: number): void {
    if (delta === 0) return;
    s[axis] += delta;
    for (const solid of room.solids) {
        if (!overlaps(body(s), solid)) continue;
        const min = axis === 'x' ? solid.x : solid.z;
        const size = axis === 'x' ? solid.w : solid.d;
        s[axis] = delta > 0 ? min - RADIUS - SKIN : min + size + RADIUS + SKIN;
        if (axis === 'x') s.vx = 0;
        else s.vz = 0;
    }
}

/** Déplacement vertical ; renvoie vrai si Brin s'est posé. Un plafond arrête la montée. */
export function moveY(s: State, room: Room, delta: number): boolean {
    if (delta === 0) return false;
    s.y += delta;
    let landed = false;
    for (const solid of room.solids) {
        if (!overlaps(body(s), solid)) continue;
        if (delta < 0) {
            s.y = solid.y + solid.h;
            landed = true;
        } else {
            s.y = solid.y - HEIGHT - SKIN;
            s.rising = false;
            s.holdLeft = 0;
        }
        s.vy = 0;
    }
    return landed;
}

/** Le dessus du sol qui porte Brin (à moins de PROBE sous ses pieds), ou null. */
export function support(s: State, room: Room): number | null {
    const feet: Box = { x: s.x - RADIUS, y: s.y - PROBE, z: s.z - RADIUS, w: RADIUS * 2, h: PROBE, d: RADIUS * 2 };
    let top: number | null = null;
    for (const solid of room.solids) if (overlaps(feet, solid)) top = Math.max(top ?? -Infinity, solid.y + solid.h);
    return top;
}

/** Hauteur du sol sous (x, z), au plus haut à `fromY` : pour l'ombre portée. -Infinity s'il n'y a rien. */
export function groundBelow(room: Room, x: number, z: number, fromY: number): number {
    let best = -Infinity;
    for (const s of room.solids) {
        if (x < s.x || x > s.x + s.w || z < s.z || z > s.z + s.d) continue;
        const top = s.y + s.h;
        if (top <= fromY + 0.01 && top > best) best = top;
    }
    return best;
}

const SIDES: readonly [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

/** Faces touchées sur les côtés (bande du milieu du corps), la plus en face de la direction voulue d'abord. */
export function contacts(s: State, room: Room, preferX: number, preferZ: number): Contact[] {
    const found: Contact[] = [];
    for (const [dx, dz] of SIDES) {
        const probe: Box = {
            x: dx > 0 ? s.x + RADIUS : dx < 0 ? s.x - RADIUS - PROBE : s.x - RADIUS + 0.05,
            y: s.y + 0.25,
            z: dz > 0 ? s.z + RADIUS : dz < 0 ? s.z - RADIUS - PROBE : s.z - RADIUS + 0.05,
            w: dx !== 0 ? PROBE : RADIUS * 2 - 0.1,
            h: HEIGHT - 0.5,
            d: dz !== 0 ? PROBE : RADIUS * 2 - 0.1,
        };
        const solid = room.solids.find((w) => overlaps(probe, w));
        if (solid) found.push({ nx: -dx, nz: -dz, solid });
    }
    return found.sort((a, b) => a.nx * preferX + a.nz * preferZ - (b.nx * preferX + b.nz * preferZ));
}

/** Sommet de la boîte touchée. */
export const topOf = (c: Contact) => c.solid.y + c.solid.h;

/**
 * Rebord accrochable sur la face `c` (fenêtre d'Odyssey) : sommet entre `ledgeLow` et `ledgeHigh` au-dessus des
 * pieds, place pour monter dessus, et le corps libre une fois suspendu.
 */
export function ledgeOf(s: State, room: Room, t: Tuning, c: Contact): boolean {
    const top = topOf(c);
    const above = top - s.y;
    if (above < t.ledgeLow || above > t.ledgeHigh) return false;
    return hangFree(room, s.x, s.z, c);
}

/** Suspendu en (x, z) au rebord `c` : corps libre et place au-dessus du rebord pour s'y hisser. */
export function hangFree(room: Room, x: number, z: number, c: Contact): boolean {
    const top = topOf(c);
    const up = { x: x - c.nx * (RADIUS * 2 + 0.05), y: top + 0.01, z: z - c.nz * (RADIUS * 2 + 0.05) };
    if (blocked(room, body(up))) return false;
    return !blocked(room, body({ x, y: top - HANG_DROP, z }));
}
