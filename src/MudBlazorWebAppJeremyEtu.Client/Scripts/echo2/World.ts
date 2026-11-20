// Le jeu d'un niveau, au-delà du mouvement (étape 5, version courte) : eau, jalons, champignons-tremplins, Ronceurs,
// coups reçus et arrivée. Repères d'Odyssey ramenés à Brin (1 u/image = 0,525 c/s) : petit bond de recul (6 c/s vers
// l'arrière, 6 c/s vers le haut), invincibilité après un coup (2 s ici, plus court que les 4 s d'Odyssey pour un
// niveau court) ; rebond sur un ennemi 20 u/image ≈ 10,5 c/s.

import { setMode } from './Ground.ts';
import { cornerAt, type Room, type Solid } from './Room.ts';
import type { Tuning } from './Tuning.ts';
import { HEIGHT, MAX_HEALTH, RADIUS, type FoeState, type State } from './Types.ts';

const KNOCKBACK = 6;
const INVULNERABLE = 2;
const STOMP_BOUNCE = 10.5;
const FOE_SPEED = 1.6;
const FOE_RADIUS = 0.5;
const FOE_HEIGHT = 0.95;
/** Le Ronceur fané reste visible ce temps (s), puis disparaît. */
export const FOE_FADE = 0.6;

export function createFoes(room: Room): FoeState[] {
    return (room.foes ?? []).map((f) => ({
        x: f.x,
        y: f.y,
        z: f.z,
        dir: 1,
        yaw: f.axis === 'x' ? Math.PI / 2 : 0,
        defeated: 0,
        flash: 0,
    }));
}

/** Où Brin se relève : son dernier jalon, sinon le départ du niveau (ou, en salle d'essai, le début du coin). */
export function respawnPoint(s: State, room: Room): { x: number; y: number; z: number; yaw: number } {
    const cp = room.checkpoints?.[s.checkpoint];
    if (cp) return cp;
    if (room.checkpoints) return { ...room.spawn, yaw: Math.PI / 2 };
    const c = cornerAt(room, s.x);
    return { x: c.x, y: c.y, z: c.z, yaw: Math.PI / 2 };
}

/** Ramène Brin à son point de relève, immobile. */
export function relocate(s: State, room: Room): void {
    const p = respawnPoint(s, room);
    Object.assign(s, { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, yaw: p.yaw, wall: null, jump: 'none' });
    setMode(s, 'ground');
    s.events.push('respawn');
}

/** Perd une feuille ; à zéro, se relève au jalon vie pleine. Renvoie vrai si Brin a dû se relever. */
function loseLeaf(s: State, room: Room): boolean {
    s.health -= 1;
    s.events.push('hurt');
    if (s.health > 0) return false;
    s.health = MAX_HEALTH;
    s.events.push('revive');
    relocate(s, room);
    return true;
}

/** Touché par un ennemi : une feuille, un petit bond de recul (loin de `fromX, fromZ`), invincible un moment. */
export function hurt(s: State, room: Room, fromX: number, fromZ: number): void {
    if (s.invulnerable > 0 || s.finished) return;
    s.invulnerable = INVULNERABLE;
    if (loseLeaf(s, room)) return;
    const dx = s.x - fromX;
    const dz = s.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    s.vx = (dx / len) * KNOCKBACK;
    s.vz = (dz / len) * KNOCKBACK;
    s.vy = KNOCKBACK;
    s.jump = 'none';
    s.rising = false;
    setMode(s, 'air');
}

/** Sous la surface d'une eau, ou tombé dans le vide : une feuille, et retour au jalon. */
function drown(s: State, room: Room): void {
    const inWater = (room.water ?? []).some(
        (w) => s.x > w.x && s.x < w.x + w.w && s.z > w.z && s.z < w.z + w.d && s.y < w.y + w.h - 0.45
    );
    if (!inWater && s.y >= room.killY) return;
    s.events.push(inWater ? 'splash' : 'respawn');
    if (!loseLeaf(s, room)) relocate(s, room);
    s.invulnerable = INVULNERABLE;
}

/** La boîte sur laquelle Brin vient de se poser (pieds à son sommet, au-dessus d'elle). */
function under(s: State, room: Room): Solid | null {
    for (const b of room.solids) {
        const onTop = Math.abs(b.y + b.h - s.y) < 0.02;
        const over = s.x + RADIUS > b.x && s.x - RADIUS < b.x + b.w && s.z + RADIUS > b.z && s.z - RADIUS < b.z + b.d;
        if (onTop && over) return b;
    }
    return null;
}

/** Champignon-tremplin : Brin rebondit à sa hauteur (×1,4 après une attaque plongeante) ; il peut planer ensuite. */
function springs(s: State, room: Room, t: Tuning, pounded: boolean): void {
    if (!s.events.includes('land')) return;
    const b = under(s, room);
    if (!b?.bounce) return;
    const height = b.bounce * (pounded ? 1.4 : 1);
    s.vy = Math.sqrt(2 * t.gravity * height);
    s.gravity = t.gravity;
    s.airCap = Math.max(t.airSpeedMin, Math.hypot(s.vx, s.vz));
    s.jump = 'single';
    s.rising = false;
    s.holdLeft = 0;
    s.buffer = 0;
    setMode(s, 'air');
    s.events.push('spring');
}

/** Patrouille d'un Ronceur entre ses deux bornes ; il se retourne au bout. */
function patrol(f: FoeState, home: { x: number; z: number; axis: 'x' | 'z'; range: number }, dt: number): void {
    const key = home.axis;
    const centre = home[key];
    f[key] += f.dir * FOE_SPEED * dt;
    if (f[key] > centre + home.range) f.dir = -1;
    if (f[key] < centre - home.range) f.dir = 1;
    f.yaw = key === 'x' ? (f.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : f.dir > 0 ? 0 : Math.PI;
}

/** Un Ronceur vaincu : il se fane, Brin compte un coup porté. */
function defeat(s: State, f: FoeState): void {
    f.defeated = 1e-3;
    f.flash = 0.25;
    s.hits += 1;
    s.events.push('defeat');
}

function touchFoe(s: State, room: Room, f: FoeState, attack: { x: number; y: number; z: number; r: number } | null) {
    const near = Math.hypot(f.x - s.x, f.z - s.z);
    // Frappe, ou attaque plongeante qui tombe tout près.
    if (attack && Math.hypot(attack.x - f.x, attack.z - f.z) < attack.r + FOE_RADIUS) {
        if (Math.abs(attack.y - (f.y + FOE_HEIGHT / 2)) < attack.r + FOE_HEIGHT / 2) return defeat(s, f);
    }
    if (s.events.includes('poundLand') && near < FOE_RADIUS + 1.2 && Math.abs(s.y - f.y) < 0.8) return defeat(s, f);
    const overlapY = s.y < f.y + FOE_HEIGHT && s.y + HEIGHT > f.y;
    if (near > FOE_RADIUS + RADIUS || !overlapY) return;
    // Sur sa tête en tombant : il est écrasé, Brin rebondit.
    if (s.vy <= 0 && s.y > f.y + FOE_HEIGHT * 0.45) {
        defeat(s, f);
        s.vy = STOMP_BOUNCE;
        s.jump = 'single';
        s.rising = false;
        setMode(s, 'air');
        s.events.push('stomp');
        return;
    }
    hurt(s, room, f.x, f.z);
}

function foes(s: State, room: Room, attack: { x: number; y: number; z: number; r: number } | null, dt: number) {
    const homes = room.foes ?? [];
    s.foes.forEach((f, i) => {
        f.flash = Math.max(0, f.flash - dt);
        if (f.defeated > 0) {
            f.defeated += dt;
            return;
        }
        patrol(f, homes[i]!, dt);
        touchFoe(s, room, f, attack);
    });
}

function checkpoints(s: State, room: Room): void {
    (room.checkpoints ?? []).forEach((c, i) => {
        if (i === s.checkpoint || Math.hypot(c.x - s.x, c.z - s.z) > 1.6 || Math.abs(c.y - s.y) > 2) return;
        s.checkpoint = i;
        s.events.push('checkpoint');
    });
}

function goal(s: State, room: Room): void {
    const g = room.goal;
    if (!g || s.finished) return;
    if (Math.hypot(g.x - s.x, g.z - s.z) < g.radius && Math.abs(g.y - s.y) < 2.5) {
        s.finished = true;
        s.events.push('goal');
    }
}

/**
 * Un pas du niveau, après le mouvement : rebonds, ennemis, jalons, arrivée, puis eau et vide. `attack` : la zone de
 * la frappe en cours (ou null), `pounded` : vrai si Brin venait d'une attaque plongeante.
 */
export function worldStep(
    s: State,
    room: Room,
    t: Tuning,
    dt: number,
    attack: { x: number; y: number; z: number; r: number } | null,
    pounded: boolean
): void {
    s.invulnerable = Math.max(0, s.invulnerable - dt);
    springs(s, room, t, pounded);
    foes(s, room, attack, dt);
    checkpoints(s, room);
    goal(s, room);
    drown(s, room);
}
