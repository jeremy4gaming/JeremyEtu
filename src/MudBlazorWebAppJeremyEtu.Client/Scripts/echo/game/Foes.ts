import { arcSpeed, thinkBourdon, thinkNuee, thinkSauteur, thinkSemeur } from './FoeExtras.ts';

// Enemy data and behaviour, free of DOM and Three.js. Simulation owns damage and
// scoring; this module only decides where an enemy is, what it telegraphs and
// what it fires, through the two hooks it is given.

export type FoeKind = {
    w: number;
    h: number;
    hp: number;
    armor?: boolean;
    shooter?: boolean;
    flying?: boolean;
    boss?: boolean;
    cage?: boolean;
    wisp?: boolean;
    // Sous terre ou sous l'eau tant que `phase` n'est pas 'up' : ni blessure ni coup possibles.
    hides?: boolean;
    // Carapace dorsale : on rebondit dessus sans la blesser ; seul le dos ou une glissade la bat.
    shellTop?: boolean;
    // Le tir part en cloche (gravité), vers l'endroit où se tient le joueur.
    arc?: boolean;
    behavior?: 'semeur' | 'bourdon' | 'sauteur' | 'nuee';
};
/** Authored enemy, as found in a level. */
export interface FoeSpec {
    id: string;
    kind: string;
    x: number;
    y: number;
    patrol: number;
    bob?: number;
    charger?: boolean;
    haunt?: boolean;
    excited?: boolean;
    fromCage?: boolean;
    vx?: number;
    vy?: number;
    age?: number;
    arena?: { from: number; to: number };
    hp?: number;
}
export type Foe = FoeSpec & {
    originX: number;
    baseY: number;
    alive: boolean;
    hitBy: number;
    defeatedAt: number;
    hp: number;
    maxHp: number;
    clock: number;
    phase: string;
    t: number;
    exposed: number;
    telegraph: number;
    cooldown: number;
    dashT: number;
    dashDir: number;
    facing: number;
    guardAt: number;
    hurtAt: number;
};
type FoeShot = {
    kind: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    w: number;
    h: number;
    life: number;
    solid: boolean;
    gravity?: number;
};
export type FoeHooks = {
    emit: (name: string, payload: Record<string, unknown>) => void;
    shoot: (shot: FoeShot) => void;
};
export type FoeState = { player: { x: number; y: number } };

const DEFAULT_FOE_KIND: Readonly<FoeKind> = Object.freeze({ w: 0.88, h: 1.35, hp: 1 });
export const FOES: Readonly<Record<string, Readonly<FoeKind>>> = Object.freeze({
    ronceur: DEFAULT_FOE_KIND,
    carapace: Object.freeze({ w: 1.0, h: 1.4, hp: 1, armor: true }),
    tireur: Object.freeze({ w: 0.9, h: 1.35, hp: 1, shooter: true }),
    luciole: Object.freeze({ w: 0.8, h: 0.9, hp: 1, flying: true }),
    gardien: Object.freeze({ w: 2.4, h: 3.1, hp: 5, boss: true }),
    // A bramble cage with light-motes inside: harmless to touch, struck open for a bonus.
    cage: Object.freeze({ w: 1.2, h: 1.7, hp: 1, cage: true }),
    // A freed wisp: harmless, flees slowly, fades after a while. Touch or strike to catch (+150).
    wisp: Object.freeze({ w: 0.5, h: 0.6, hp: 1, flying: true, wisp: true }),
    // Jardins : enterré, jaillit quand on approche. Vole, vrombit, pique.
    semeur: Object.freeze({ w: 0.9, h: 1.2, hp: 1, hides: true, behavior: 'semeur' }),
    bourdon: Object.freeze({ w: 0.9, h: 0.8, hp: 1, flying: true, behavior: 'bourdon' }),
    // Marées : crabe dont le dos rebondit ; bondit hors de l'eau.
    pinceur: Object.freeze({ w: 1.1, h: 0.9, hp: 1, armor: true, shellTop: true }),
    sauteur: Object.freeze({ w: 0.8, h: 0.9, hp: 1, flying: true, hides: true, behavior: 'sauteur' }),
    // Orage : nuage qui foudroie à la verticale ; lance des blocs de glace en cloche.
    nuee: Object.freeze({ w: 1.6, h: 0.9, hp: 1, flying: true, behavior: 'nuee' }),
    givreur: Object.freeze({ w: 0.9, h: 1.35, hp: 1, shooter: true, arc: true }),
});
export const SHOOTER = Object.freeze({
    cooldown: 2.2,
    telegraph: 0.6,
    speed: 7.5,
    minRange: 2.5,
    maxRange: 15,
    life: 3.5,
});
// A charger paws the ground (telegraph), dashes at the player, then rests. Same species as
// the Ronceur (same art), only the behaviour flag differs: { charger: true } on the foe.
export const CHARGER = Object.freeze({
    telegraph: 0.6,
    dash: 0.45,
    speed: 9,
    rest: 2.2,
    minRange: 2,
    maxRange: 9,
    leash: 6,
});
export const BOSS = Object.freeze({
    speed: 2.2,
    walk: 2.2,
    telegraph: 0.8,
    slam: 0.25,
    stun: 1.9,
    wake: 17,
    wave: Object.freeze({ speed: 9, w: 1.0, h: 0.7, life: 2.6 }),
});

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const kindOf = (foe: { kind: string }): Readonly<FoeKind> => FOES[foe.kind] ?? DEFAULT_FOE_KIND;

export function makeFoe(foe: FoeSpec): Foe {
    const kind = kindOf(foe);
    return {
        ...foe,
        originX: foe.x,
        baseY: foe.y,
        alive: true,
        hitBy: -1,
        defeatedAt: -1,
        hp: foe.hp ?? kind.hp,
        maxHp: foe.hp ?? kind.hp,
        clock: 0,
        phase: 'idle',
        t: 0,
        exposed: 0,
        telegraph: 0,
        cooldown: 1 + (Math.abs(foe.x * 7) % 1.5),
        dashT: 0,
        dashDir: 1,
        facing: -1,
        guardAt: -1,
        hurtAt: -1,
    };
}

export function foeBox(foe: { kind: string; x: number; y: number }): { x: number; y: number; w: number; h: number } {
    const kind = kindOf(foe);
    return { x: foe.x - kind.w / 2, y: foe.y, w: kind.w, h: kind.h };
}

export function resetBoss(foe: Foe) {
    foe.hp = foe.maxHp;
    foe.phase = 'idle';
    foe.t = 0;
    foe.x = foe.originX;
    foe.exposed = 0;
}

function bossIdle(foe: Foe, dx: number, hooks: FoeHooks) {
    if (Math.abs(dx) < BOSS.wake) {
        foe.phase = 'walk';
        foe.t = 0;
        hooks.emit('boss-start', { x: foe.x });
    }
}

function bossWalk(foe: Foe, dx: number, dt: number, enraged: boolean, hooks: FoeHooks) {
    foe.facing = dx < 0 ? -1 : 1;
    const arena = foe.arena ?? { from: foe.originX - 8, to: foe.originX + 8 };
    foe.x = clamp(foe.x + foe.facing * BOSS.speed * (enraged ? 1.35 : 1) * dt, arena.from, arena.to);
    if (foe.t >= (enraged ? BOSS.walk * 0.7 : BOSS.walk)) {
        foe.phase = 'telegraph';
        foe.t = 0;
        hooks.emit('telegraph', { x: foe.x, y: foe.y + 2.2, kind: 'gardien' });
    }
}

function bossTelegraph(foe: Foe, enraged: boolean, hooks: FoeHooks) {
    if (foe.t < BOSS.telegraph) return;
    foe.phase = 'slam';
    foe.t = 0;
    for (const direction of [-1, 1])
        hooks.shoot({
            kind: 'wave',
            x: foe.x + direction * 1.5,
            y: foe.y + BOSS.wave.h / 2,
            vx: direction * BOSS.wave.speed * (enraged ? 1.2 : 1),
            vy: 0,
            w: BOSS.wave.w,
            h: BOSS.wave.h,
            life: BOSS.wave.life,
            solid: true,
        });
    hooks.emit('boss-slam', { x: foe.x, y: foe.y });
}

function bossSlam(foe: Foe) {
    if (foe.t >= BOSS.slam) {
        foe.phase = 'stun';
        foe.t = 0;
    }
}

function bossStun(foe: Foe) {
    if (foe.t >= BOSS.stun) {
        foe.phase = 'walk';
        foe.t = 0;
    }
}

function thinkBoss(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    const dx = state.player.x - foe.x;
    const enraged = foe.hp <= 2;
    foe.t += dt;
    if (foe.phase === 'idle') bossIdle(foe, dx, hooks);
    else if (foe.phase === 'walk') bossWalk(foe, dx, dt, enraged, hooks);
    else if (foe.phase === 'telegraph') bossTelegraph(foe, enraged, hooks);
    else if (foe.phase === 'slam') bossSlam(foe);
    else if (foe.phase === 'stun') bossStun(foe);
}

// A freed or wild wisp bobs until the player comes close, then flees slowly (always
// catchable at a run). Cage-burst ones fade after a while: catch them quickly.
function thinkWisp(state: FoeState, foe: Foe, dt: number) {
    foe.clock += dt;
    foe.age = (foe.age ?? 0) + dt;
    if (foe.fromCage && foe.age > 8) {
        foe.alive = false;
        return;
    }
    const dx = state.player.x - foe.x;
    if (!foe.excited) {
        foe.y = foe.baseY + Math.sin(foe.clock * 2.2 + foe.originX) * 0.2;
        if (Math.abs(dx) < 6) foe.excited = true;
        else return;
    }
    foe.vx = (foe.vx ?? 0) * Math.exp(-2 * dt);
    foe.vy = (foe.vy ?? 0) * Math.exp(-2 * dt);
    foe.x += (dx === 0 ? 0 : -Math.sign(dx) * 2.5 + foe.vx) * dt;
    foe.y = Math.min(foe.baseY + 2.5, foe.y + (0.6 + foe.vy) * dt);
}

// A charger holds its ground, paws (telegraph), dashes at the player, then rests.
function thinkCharger(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    const player = state.player;
    const distance = Math.abs(player.x - foe.x);
    foe.facing = player.x < foe.x ? -1 : 1;
    if (foe.dashT > 0) {
        foe.dashT -= dt;
        foe.x = clamp(
            foe.x + foe.dashDir * CHARGER.speed * dt,
            foe.originX - CHARGER.leash,
            foe.originX + CHARGER.leash
        );
        if (foe.dashT <= 0) foe.cooldown = CHARGER.rest;
        return;
    }
    if (foe.telegraph > 0) {
        foe.telegraph -= dt;
        if (foe.telegraph <= 0) {
            foe.dashT = CHARGER.dash;
            foe.dashDir = player.x < foe.x ? -1 : 1;
            hooks.emit('dash', { x: foe.x, y: foe.y, direction: foe.dashDir });
        }
        return;
    }
    foe.cooldown -= dt;
    if (
        foe.cooldown <= 0 &&
        distance > CHARGER.minRange &&
        distance < CHARGER.maxRange &&
        Math.abs(player.y - foe.y) < 2.5
    ) {
        foe.telegraph = CHARGER.telegraph;
        hooks.emit('telegraph', { x: foe.x, y: foe.y + 1.2, kind: 'chargeur' });
    }
}

// A haunter drifts toward the player, slowly: outrun it or punch it. Never leaves its beat.
function thinkHaunt(state: FoeState, foe: Foe, dt: number) {
    const dx = state.player.x - foe.x;
    foe.facing = dx < 0 ? -1 : 1;
    if (Math.abs(dx) < 12 && Math.abs(dx) > 0.5)
        foe.x = clamp(foe.x + Math.sign(dx) * 1.8 * dt, foe.originX - 8, foe.originX + 8);
}

function thinkShooter(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    const player = state.player;
    const distance = Math.abs(player.x - foe.x);
    foe.facing = player.x < foe.x ? -1 : 1;
    if (foe.telegraph > 0) {
        foe.telegraph -= dt;
        if (foe.telegraph <= 0) {
            foe.cooldown = SHOOTER.cooldown;
            const arc = kindOf(foe).arc;
            hooks.shoot({
                kind: arc ? 'ice' : 'seed',
                x: foe.x + foe.facing * 0.6,
                y: foe.y + 0.85,
                vx: arc ? arcSpeed(player.x - foe.x, 9, 22) : foe.facing * SHOOTER.speed,
                vy: arc ? 9 : 0,
                w: 0.42,
                h: 0.42,
                life: SHOOTER.life,
                solid: false,
                ...(arc ? { gravity: 22 } : {}),
            });
        }
        return;
    }
    foe.cooldown -= dt;
    // It only fires at a player it can plausibly see: on screen and near its own height.
    if (
        foe.cooldown <= 0 &&
        distance > SHOOTER.minRange &&
        distance < SHOOTER.maxRange &&
        Math.abs(player.y - foe.y) < 3
    ) {
        foe.telegraph = SHOOTER.telegraph;
        hooks.emit('telegraph', { x: foe.x, y: foe.y + 1.2, kind: foe.kind });
    }
}

function thinkSpecial(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks): boolean {
    switch (kindOf(foe).behavior) {
        case 'semeur':
            thinkSemeur(state, foe, dt, hooks);
            return true;
        case 'bourdon':
            thinkBourdon(state, foe, dt, hooks);
            return true;
        case 'sauteur':
            thinkSauteur(foe, dt);
            return true;
        case 'nuee':
            thinkNuee(state, foe, dt, hooks);
            return true;
        default:
            return false;
    }
}

export function thinkFoe(state: FoeState, foe: Foe, dt: number, hooks: FoeHooks) {
    const kind = kindOf(foe);
    foe.exposed = Math.max(0, foe.exposed - dt);
    if (thinkSpecial(state, foe, dt, hooks)) return;
    if (kind.boss) {
        thinkBoss(state, foe, dt, hooks);
        return;
    }
    if (kind.cage) return;
    if (kind.wisp) {
        thinkWisp(state, foe, dt);
        return;
    }
    if (foe.charger) {
        thinkCharger(state, foe, dt, hooks);
        return;
    }
    // A dazed enemy stands still instead of sliding on its patrol curve.
    if (foe.exposed > 0) return;
    foe.clock += dt;
    foe.x = foe.originX + Math.sin(foe.clock * 1.45 + foe.originX) * foe.patrol;
    // Un marcheur latéral regarde dans le sens où il va : c'est ce qui donne un « dos » au Pinceur.
    if (kind.shellTop && foe.patrol > 0) foe.facing = Math.cos(foe.clock * 1.45 + foe.originX) >= 0 ? 1 : -1;
    if (kind.flying) foe.y = foe.baseY + Math.sin(foe.clock * 2.2 + foe.originX) * (foe.bob ?? 0.45);
    if (foe.haunt) thinkHaunt(state, foe, dt);
    if (kind.shooter) thinkShooter(state, foe, dt, hooks);
}
