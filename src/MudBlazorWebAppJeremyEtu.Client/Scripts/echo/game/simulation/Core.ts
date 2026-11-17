import { FOES, resetBoss } from '../Foes.ts';
import type { FoeKind } from '../Foes.ts';
import { surfaceAt } from '../Levels.ts';
import { DOOR_COOLDOWN, MOVES, PLAYER } from './Tuning.ts';
import type { Platform, PlayerState, Rect, SimEvent, SimState } from './Types.ts';
import { required } from '../../../shared/required.ts';

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const approach = (value: number, target: number, amount: number) =>
    value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);
export const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const specOf = (kind: string): Readonly<FoeKind> => FOES[kind] ?? required(FOES['ronceur'], 'FOES.ronceur');
export const box = (player: { x: number; y: number; height?: number }): Rect => ({
    x: player.x - PLAYER.width / 2,
    y: player.y,
    w: PLAYER.width,
    h: player.height ?? PLAYER.height,
});

// Une plateforme compte pour les collisions si elle n'est ni brisée ni éteinte (interrupteur, clignotement).
export const isSolid = (platform: Platform) => !platform.broken && !platform.off;

// Un cycle on/off est-il dans sa phase active à cet instant ?
export function cycleOn(cycle: { on: number; off: number; phase?: number }, time: number) {
    return (time + (cycle.phase ?? 0)) % (cycle.on + cycle.off) < cycle.on;
}

// Les créatures invoquées par un boss (identifiants `<boss>-s<n>`) disparaissent dans une bouffée : à sa chute,
// ou quand l'eau qui les portait se retire.
export function dismissSummons(state: SimState, bossId: string) {
    for (const foe of state.foes) {
        if (!foe.alive || !foe.id.startsWith(`${bossId}-s`)) continue;
        foe.alive = false;
        foe.defeatedAt = state.time;
        emit(state, 'enemy-hit', { x: foe.x, y: foe.y, direction: 1, heavy: false, source: 'dismiss', kind: foe.kind });
    }
}

export function emit(state: SimState, type: string, detail: Omit<SimEvent, 'type'> = {}) {
    state.events.push({ type, ...detail });
}

// A freeze would pull the simulation off the music, so musical levels never use one.
export function stopTime(state: SimState, seconds: number) {
    if (!state.level.autoRun) state.hitstop = Math.max(state.hitstop, seconds);
}

// In a musical level, report how close an action fell to the nearest beat. It only ever scores.
export function timing(state: SimState, kind: string) {
    const auto = state.level.autoRun;
    if (!auto) return;
    const beats = (state.time * auto.bpm) / 60;
    const error = (Math.abs(beats - Math.round(beats)) * 60) / auto.bpm;
    const perfect = error <= MOVES.beatWindow;
    state.timing.total++;
    if (perfect) {
        state.timing.perfect++;
        state.score += 25;
    }
    emit(state, 'timing', { kind, perfect, error });
}

export function endWallRun(player: PlayerState) {
    player.wallRun = false;
    player.wallDir = 0;
}

// Où l'on réapparaît : le dernier jalon, ou la porte d'entrée si l'on est mort dans une salle secrète.
function respawnSpot(state: SimState) {
    const home = state.room ? state.roomReturn : null;
    if (home) state.room = null;
    state.roomReturn = null;
    // Revenu sur une porte, on ne doit pas être aussitôt renvoyé dans la salle.
    state.doorTimer = DOOR_COOLDOWN;
    return home ?? state.checkpoint;
}

export function respawn(state: SimState, reason: string) {
    const player = state.player;
    const spot = respawnSpot(state);
    player.x = spot.x;
    player.y = spot.y + 0.04;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.pounding = false;
    player.gliding = false;
    player.sliding = 0;
    player.height = PLAYER.height;
    player.hang = null;
    player.ledgeTimer = 0;
    player.swing = null;
    player.ropeTimer = 0;
    player.swimming = false;
    player.jumpBuffer = 0;
    player.jumpArmed = false;
    player.health = 3;
    player.invulnerable = 1.4;
    player.hurt = 0;
    player.attack = -1;
    player.charging = false;
    player.charge = 0;
    endWallRun(player);
    state.hitstop = 0;
    for (const platform of state.level.platforms) {
        if (platform.chased) {
            platform.broken = false;
            platform.chased = false;
        }
        if (platform.crumble && platform.broken && (platform.crumble.regrow ?? 0) <= 0) {
            platform.broken = false;
            platform.armed = false;
            platform.timer = 0;
        }
    }
    // A musical level rewinds to the checkpoint's beat so the music can follow.
    if (state.checkpoint.time !== undefined) state.time = state.checkpoint.time;
    state.shots.length = 0;
    state.chase = null;
    for (const water of state.level.waters ?? []) if (water.rest !== undefined) water.h = water.rest;
    for (const foe of state.foes) {
        if (!foe.alive || !specOf(foe.kind).boss) continue;
        resetBoss(foe);
        // Le combat recommence au complet : plus de créatures invoquées.
        dismissSummons(state, foe.id);
    }
    state.combo = 0;
    state.comboTime = 0;
    state.deaths++;
    // La mort coûte le combo et les éclats ramassés depuis le dernier jalon : ils reviennent en place.
    for (const pickup of state.collectedSince) {
        pickup.collected = false;
        state.shards = Math.max(0, state.shards - 1);
        state.score = Math.max(0, state.score - 50);
    }
    state.collectedSince.length = 0;
    emit(state, 'respawn', { reason });
}

export function damage(state: SimState, direction: number) {
    const player = state.player;
    if (player.invulnerable > 0 || state.level.kind === 'hub') return;
    player.health--;
    player.invulnerable = 1.15;
    player.hurt = 0.23;
    if (!state.level.autoRun) player.vx = direction * 7;
    player.vy = 6;
    player.grounded = false;
    player.jumpArmed = false;
    player.charging = false;
    player.charge = 0;
    player.sliding = 0;
    player.height = PLAYER.height;
    player.hang = null;
    player.ledgeTimer = MOVES.ledge.regrab;
    player.swing = null;
    player.ropeTimer = MOVES.rope.regrab;
    endWallRun(player);
    state.combo = 0;
    state.comboTime = 0;
    emit(state, 'hurt');
    if (player.health <= 0) respawn(state, 'enemy');
}

export function reward(state: SimState, points: number) {
    state.combo++;
    state.comboTime = 2.4;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.score += points;
}

export function decayCombo(state: SimState, dt: number) {
    state.comboTime = Math.max(0, state.comboTime - dt);
    if (!state.comboTime) state.combo = 0;
}

// The platform the player stands on (or would stand on) under the current x.
export function findFooting(state: SimState): Platform | undefined {
    const player = state.player;
    const supports = (item: Platform) =>
        isSolid(item) &&
        player.x + PLAYER.width / 2 > item.x &&
        player.x - PLAYER.width / 2 < item.x + item.w &&
        Math.abs(surfaceAt(item, player.x, state.time) - player.y) < 0.14;
    // Le sol sous le centre du joueur prime sur un bord voisin qui dépasse encore sous ses pieds (raccord d'une pente).
    const under = (item: Platform) => player.x >= item.x && player.x <= item.x + item.w;
    return state.level.platforms.find((item) => under(item) && supports(item)) ?? state.level.platforms.find(supports);
}
