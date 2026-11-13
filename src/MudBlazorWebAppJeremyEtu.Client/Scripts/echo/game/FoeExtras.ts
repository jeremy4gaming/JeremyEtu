// Comportements des ennemis ajoutés après les premiers : Semeur et Bourdon (Jardins), Sauteur (Marées),
// Nuée (Orage). Chacun prévient au moins 0,5 s avant de blesser. Ils partagent les champs génériques de `Foe`
// (phase, t, cooldown, clock) ; aucun accès au DOM ni à Three.js.
import type { Foe, FoeHooks, FoeState } from './Foes.ts';

export const SEMEUR = Object.freeze({ range: 3.5, warn: 0.6, up: 1.5, rest: 1.2, reach: 2.5 });
export const BOURDON = Object.freeze({ range: 11, height: 7, warn: 0.6, dive: 0.55, speed: 10, home: 6, rest: 1.2 });
export const SAUTEUR = Object.freeze({ period: 2.14, air: 1.1, height: 3.4, depth: 1.2 });
export const NUEE = Object.freeze({ range: 14, warn: 0.6, bolt: 0.25, rest: 3.75, reach: 12 });

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
// Sous terre ou sous l'eau, ces ennemis ne blessent ni ne se frappent : seule la phase `up` compte.
export const isActive = (foe: Foe) => foe.phase === 'up';

// Le Semeur est enterré : il frémit, jaillit, reste sorti 1,5 s puis se renterre.
export function thinkSemeur(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    foe.t += dt;
    const player = state.player;
    const near = Math.abs(player.x - foe.x) < SEMEUR.range && Math.abs(player.y - foe.y) < SEMEUR.reach;
    foe.facing = player.x < foe.x ? -1 : 1;
    if (foe.phase === 'up') {
        if (foe.t >= SEMEUR.up) {
            foe.phase = 'hidden';
            foe.t = 0;
        }
    } else if (foe.phase === 'warn') {
        if (foe.t >= SEMEUR.warn) {
            foe.phase = 'up';
            foe.t = 0;
            hooks.emit('burrow-up', { x: foe.x, y: foe.y });
        }
    } else if (foe.t >= SEMEUR.rest && near) {
        foe.phase = 'warn';
        foe.t = 0;
        hooks.emit('telegraph', { x: foe.x, y: foe.y + 1, kind: 'semeur' });
    }
}

function bourdonCruise(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    const player = state.player;
    foe.clock += dt;
    foe.x = foe.originX + Math.sin(foe.clock * 1.45 + foe.originX) * foe.patrol;
    foe.y = foe.baseY + Math.sin(foe.clock * 2.2 + foe.originX) * (foe.bob ?? 0.35);
    foe.cooldown -= dt;
    if (
        foe.cooldown <= 0 &&
        Math.abs(player.x - foe.x) < BOURDON.range &&
        Math.abs(player.y - foe.y) < BOURDON.height
    ) {
        foe.phase = 'warn';
        foe.t = 0;
        hooks.emit('telegraph', { x: foe.x, y: foe.y + 0.8, kind: 'bourdon' });
    }
}

// Le Bourdon vole en ligne, s'arrête et vrombit (télégraphe), pique vers l'endroit où se tenait le joueur, remonte.
export function thinkBourdon(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    foe.t += dt;
    const player = state.player;
    if (foe.phase === 'warn') {
        foe.facing = player.x < foe.x ? -1 : 1;
        if (foe.t >= BOURDON.warn) {
            foe.phase = 'dive';
            foe.t = 0;
            foe.vx = player.x;
            foe.vy = player.y + 0.8;
        }
    } else if (foe.phase === 'dive') {
        const dx = (foe.vx ?? foe.x) - foe.x;
        const dy = (foe.vy ?? foe.y) - foe.y;
        const length = Math.hypot(dx, dy) || 1;
        foe.x += (dx / length) * BOURDON.speed * dt;
        foe.y += (dy / length) * BOURDON.speed * dt;
        if (foe.t >= BOURDON.dive) {
            foe.phase = 'climb';
            foe.t = 0;
        }
    } else if (foe.phase === 'climb') {
        const dx = foe.originX - foe.x;
        const dy = foe.baseY - foe.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.2) {
            foe.phase = 'idle';
            foe.cooldown = BOURDON.rest;
        } else {
            foe.x += (dx / length) * BOURDON.home * dt;
            foe.y += (dy / length) * BOURDON.home * dt;
        }
    } else bourdonCruise(state, foe, dt, hooks);
}

// Le Sauteur jaillit de l'eau en arc, au rythme de la musique, puis replonge : seul l'arc blesse.
export function thinkSauteur(foe: Foe, dt: number) {
    foe.clock += dt;
    const t = (foe.clock + ((foe.originX * 0.37) % 1)) % SAUTEUR.period;
    if (t < SAUTEUR.air) {
        foe.phase = 'up';
        foe.y = foe.baseY + SAUTEUR.height * Math.sin((Math.PI * t) / SAUTEUR.air);
    } else {
        foe.phase = 'hidden';
        foe.y = foe.baseY - SAUTEUR.depth;
    }
}

// La Nuée dérive au-dessus de la route ; une lueur prévient, puis la foudre tombe à la verticale.
export function thinkNuee(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    foe.clock += dt;
    foe.x = foe.originX + Math.sin(foe.clock * 0.8 + foe.originX) * foe.patrol;
    foe.y = foe.baseY + Math.sin(foe.clock * 1.6 + foe.originX) * 0.3;
    foe.facing = state.player.x < foe.x ? -1 : 1;
    if (foe.phase === 'warn') {
        foe.t += dt;
        if (foe.t >= NUEE.warn) {
            foe.phase = 'idle';
            foe.cooldown = NUEE.rest;
            hooks.shoot({
                kind: 'bolt',
                x: foe.x,
                y: foe.y - NUEE.reach / 2,
                vx: 0,
                vy: 0,
                w: 0.9,
                h: NUEE.reach,
                life: NUEE.bolt,
                solid: true,
            });
        }
        return;
    }
    foe.cooldown -= dt;
    if (foe.cooldown <= 0 && Math.abs(state.player.x - foe.x) < NUEE.range) {
        foe.phase = 'warn';
        foe.t = 0;
        hooks.emit('telegraph', { x: foe.x, y: foe.y - 1, kind: 'nuee' });
    }
}

export const arcSpeed = (dx: number, vy: number, gravity: number) => clamp(dx / ((2 * vy) / gravity), -9, 9);
