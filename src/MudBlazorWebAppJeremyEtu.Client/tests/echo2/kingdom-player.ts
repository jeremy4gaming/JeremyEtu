// Le joueur-test du Royaume des Sources : il joue avec la vraie simulation et les vrais réglages (DEFAULT_TUNING, plané
// en gardant le bouton de saut). Il court vers un point (sur le relief, en sautant ce qui le bloque), saute de boîte
// en boîte (il se recale, court, saute au bord, garde le cap, se hisse s'il attrape un rebord), plane, et ramasse.
import { groundBelow } from '../../Scripts/echo2/Collide.ts';
import { terrainHeight } from '../../Scripts/echo2/Heightfield.ts';
import type { Room, Solid } from '../../Scripts/echo2/Room.ts';
import { createState, IDLE, step } from '../../Scripts/echo2/Sim.ts';
import { DEFAULT_TUNING } from '../../Scripts/echo2/Tuning.ts';
import type { State } from '../../Scripts/echo2/Types.ts';
import { intent } from './helpers.ts';

export const T = DEFAULT_TUNING;

export const top = (b: Solid) => b.y + b.h;
export const centre = (b: Solid) => ({ x: b.x + b.w / 2, z: b.z + b.d / 2 });

/** Brin posé en (x, y, z), un pas de simulation plus tard. */
export function placed(room: Room, x: number, y: number, z: number): State {
    const s = createState(room);
    Object.assign(s, { x, y, z });
    step(s, room, IDLE, T);
    return s;
}

export const fell = (s: State) => s.events.includes('respawn') || s.events.includes('splash');

/** Posé sur la boîte `b` (pieds sur son dessus, au-dessus de son emprise). */
export const on = (s: State, b: Solid) =>
    s.mode === 'ground' &&
    Math.abs(s.y - top(b)) < 0.02 &&
    s.x > b.x - 0.4 &&
    s.x < b.x + b.w + 0.4 &&
    s.z > b.z - 0.4 &&
    s.z < b.z + b.d + 0.4;

/** La boîte qui porte Brin, s'il y en a une. */
export function support(room: Room, s: State): Solid | undefined {
    return room.solids.find(
        (b) =>
            Math.abs(top(b) - s.y) < 0.02 &&
            s.x > b.x - 0.35 &&
            s.x < b.x + b.w + 0.35 &&
            s.z > b.z - 0.35 &&
            s.z < b.z + b.d + 0.35
    );
}

/** Au sol, faut-il sauter vers (dx, dz) ? Au bord d'un vide, devant un mur ou une marche (boîte ou relief). */
function mustJump(room: Room, s: State, dx: number, dz: number, len: number): boolean {
    const ux = dx / len;
    const uz = dz / len;
    const ahead = groundBelow(room, s.x + ux * 0.5, s.z + uz * 0.5, s.y + 0.05);
    const fx = s.x + ux * 0.6;
    const fz = s.z + uz * 0.6;
    const wall = room.solids.some(
        (b) => fx > b.x && fx < b.x + b.w && fz > b.z && fz < b.z + b.d && b.y < s.y + 3.9 && top(b) > s.y + 0.15
    );
    const relief = terrainHeight(room.terrain, fx, fz);
    return ahead < s.y - 0.2 || len < 0.6 || wall || relief > s.y + 0.6;
}

/** Direction (unitaire) et distance de Brin au point (x, z). */
function heading(s: State, x: number, z: number): { ux: number; uz: number; len: number } {
    const dx = x - s.x;
    const dz = z - s.z;
    const len = Math.hypot(dx, dz) || 1;
    return { ux: dx / len, uz: dz / len, len };
}

/** Un pas de simulation : stick (ux, uz) × k, saut pressé, bouton gardé. */
function push(room: Room, s: State, ux: number, uz: number, k: number, jump: boolean, held: boolean): void {
    step(s, room, intent({ moveX: ux * k, moveZ: uz * k, jumpPressed: jump, jumpHeld: jump || held }), T);
}

/** En marche : sauter maintenant (au sol, pas tout près du but, 0,25 s après le dernier saut, devant un obstacle) ? */
function wantsJump(room: Room, s: State, i: number, jumpedAt: number, len: number, ux: number, uz: number): boolean {
    if (s.mode !== 'ground' || len <= 1 || (jumpedAt >= 0 && i - jumpedAt <= 30)) return false;
    return mustJump(room, s, ux, uz, 1);
}

export interface WalkOptions {
    tol?: number;
    seconds?: number;
    glide?: boolean;
    jump?: boolean;
}

/**
 * Court vers (x, z) en ligne droite ; saute ce qui bloque (vide devant, mur, marche) ; renvoie vrai une fois à moins
 * de `tol` du point (et faux s'il tombe à l'eau ou dans le vide).
 */
export function walkTo(room: Room, s: State, x: number, z: number, o: WalkOptions = {}): boolean {
    const tol = o.tol ?? 0.6;
    let jumpedAt = -1;
    for (let i = 0; i < (o.seconds ?? 60) * 120; i += 1) {
        const { ux, uz, len } = heading(s, x, z);
        const grounded = s.mode === 'ground';
        if (len < tol && grounded) return true;
        const jump = o.jump !== false && wantsJump(room, s, i, jumpedAt, len, ux, uz);
        if (jump) jumpedAt = i;
        const held = jumpedAt >= 0 && !grounded && (!!o.glide || i - jumpedAt < 48);
        push(room, s, ux, uz, Math.min(1, len / 1.5), jump, held);
        if (fell(s)) return false;
    }
    return false;
}

/** Va au milieu de ce qui le porte (une petite plate-forme), pour partir d'un appui sûr. */
function settle(room: Room, s: State, target: Solid): void {
    const base = support(room, s);
    if (!base || base === target || base.w >= 7 || base.d >= 7) return;
    const c = centre(base);
    for (let i = 0; i < 600; i += 1) {
        const dx = c.x - s.x;
        const dz = c.z - s.z;
        const len = Math.hypot(dx, dz) || 1;
        if (len < 0.3 && Math.hypot(s.vx, s.vz) < 0.5) return;
        const k = Math.min(1, len);
        step(s, room, intent({ moveX: (dx / len) * k, moveZ: (dz / len) * k }), T);
    }
}

/**
 * Saute sur la boîte `target` (vers `to`, son milieu par défaut) : bouton gardé `hold` secondes ; renvoie vrai s'il
 * s'y pose.
 */
export function hop(
    room: Room,
    s: State,
    target: Solid,
    o: { to?: { x: number; z: number }; hold?: number; seconds?: number } = {}
): boolean {
    settle(room, s, target);
    const to = o.to ?? centre(target);
    const hold = (o.hold ?? 0.4) * 120;
    let jumpedAt = -1;
    for (let i = 0; i < (o.seconds ?? 6) * 120; i += 1) {
        const { ux, uz, len } = heading(s, to.x, to.z);
        const landed = on(s, target);
        const jump = jumpedAt < 0 && s.mode === 'ground' && !landed && mustJump(room, s, ux, uz, 1);
        if (jump) jumpedAt = i;
        push(room, s, ux, uz, landed ? Math.min(1, len) : 1, jump, jumpedAt >= 0 && i - jumpedAt < hold);
        if (jumpedAt >= 0 && on(s, target)) return true;
        if (fell(s)) return false;
    }
    return on(s, target);
}

/** Gravit une suite de boîtes, dans l'ordre ; renvoie le nombre de boîtes atteintes. */
export function climb(room: Room, s: State, boxes: Solid[], hold = 0.45): number {
    for (let i = 0; i < boxes.length; i += 1) if (!hop(room, s, boxes[i]!, { hold })) return i;
    return boxes.length;
}

/** Les boîtes dont le dessus est dans [y0, y1] et le milieu à moins de `r` de (x, z), triées par hauteur. */
export function slabsAround(
    room: Room,
    x: number,
    z: number,
    r: number,
    y0: number,
    y1: number,
    kind?: string
): Solid[] {
    return room.solids
        .filter((b) => {
            const c = centre(b);
            return (
                !b.live &&
                Math.hypot(c.x - x, c.z - z) < r &&
                top(b) >= y0 &&
                top(b) <= y1 &&
                (!kind || b.kind === kind) &&
                b.w <= 5 &&
                b.d <= 5
            );
        })
        .sort((a, b) => top(a) - top(b));
}

/** Petits pas vers (x, z) sans sauter, jusqu'à ramasser l'objet n° `pickup` (ou abandonner). */
export function grab(room: Room, s: State, pickup: number, seconds = 4): boolean {
    const p = room.pickups![pickup]!;
    for (let i = 0; i < seconds * 120 && !s.taken[pickup]; i += 1) {
        const dx = p.x - s.x;
        const dz = p.z - s.z;
        const len = Math.hypot(dx, dz) || 1;
        const k = Math.min(1, len);
        const jump = s.mode === 'ground' && len < 0.5 && p.y - s.y > 1.4 && i % 60 === 0;
        step(s, room, intent({ moveX: (dx / len) * k, moveZ: (dz / len) * k, jumpPressed: jump, jumpHeld: jump }), T);
    }
    return !!s.taken[pickup];
}

/** Au bord d'un vide, vers (ux, uz) ? */
function atEdge(room: Room, s: State, ux: number, uz: number): boolean {
    const ahead = (d: number) => groundBelow(room, s.x + ux * d, s.z + uz * d, s.y + 0.05);
    return s.mode === 'ground' && (ahead(0.6) < s.y - 0.3 || ahead(1.1) < s.y - 0.6);
}

/**
 * Plane jusqu'à la boîte `target` : court vers elle, saute au bord du vide, garde le bouton (plané) en visant son
 * milieu, et le lâche une fois au-dessus d'elle pour s'y poser. Renvoie vrai s'il s'y pose.
 */
export function glideTo(room: Room, s: State, target: Solid, seconds = 40): boolean {
    const c = centre(target);
    let jumped = false;
    for (let i = 0; i < seconds * 120; i += 1) {
        const { ux, uz } = heading(s, c.x, c.z);
        const over = Math.abs(c.x - s.x) < target.w / 2 - 0.2 && Math.abs(c.z - s.z) < target.d / 2 - 0.2;
        const jump: boolean = !jumped && atEdge(room, s, ux, uz);
        jumped ||= jump;
        push(room, s, ux, uz, over ? 0 : 1, jump, jumped && !over);
        if (jumped && on(s, target)) return true;
        if (fell(s) || (jumped && s.mode === 'ground')) return false;
    }
    return false;
}
