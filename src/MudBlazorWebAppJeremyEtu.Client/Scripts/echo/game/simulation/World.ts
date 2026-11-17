import type { FoeKind } from '../Foes.ts';
import { foeBox, makeFoe, thinkFoe } from '../Foes.ts';
import type { FoeSpec } from '../Foes.ts';
import { isActive } from '../FoeExtras.ts';
import { snapToGround } from '../levels/Builders.ts';
import { damageBoss, strike } from './Combat.ts';
import { box, damage, dismissSummons, emit, overlap, respawn, reward, specOf, stopTime } from './Core.ts';
import { MOVES, PLAYER } from './Tuning.ts';
import type {
    ChaseZone,
    Foe,
    Gate,
    Level,
    Hazard,
    Pickup,
    PlayerState,
    Rect,
    Shot,
    SimEvent,
    SimState,
} from './Types.ts';

function collectPickup(state: SimState, pickup: Pickup) {
    const player = state.player;
    switch (pickup.kind) {
        case 'memory':
            state.memories++;
            reward(state, 350);
            emit(state, 'memory', { count: state.memories });
            break;
        case 'heart':
            player.health = Math.min(3, player.health + 1);
            reward(state, 100);
            emit(state, 'heart');
            break;
        case 'letter': {
            const letter = pickup.letter as string;
            if (!state.letters.includes(letter)) state.letters.push(letter);
            reward(state, 150);
            emit(state, 'letter', { letter });
            break;
        }
        default:
            state.shards++;
            state.collectedSince.push(pickup);
            reward(state, 50);
            emit(state, 'pickup');
    }
}

function collectPickups(state: SimState) {
    const player = state.player;
    for (const pickup of state.level.pickups) {
        if (pickup.collected) continue;
        if (
            Math.abs(pickup.x - player.x) < 0.64 &&
            pickup.y >= player.y - 0.1 &&
            pickup.y <= player.y + PLAYER.height + 0.1
        ) {
            pickup.collected = true;
            collectPickup(state, pickup);
        }
    }
}

function touchWisp(state: SimState, foe: Foe, target: Rect, attackActive: boolean, fist: Rect) {
    if (overlap(box(state.player), target) || (attackActive && overlap(fist, target))) {
        foe.alive = false;
        foe.defeatedAt = state.time;
        reward(state, 150);
        emit(state, 'wisp', { x: foe.x, y: foe.y });
    }
}

function isPlunging(state: SimState, kind: Readonly<FoeKind>, target: Rect, dazed: boolean | undefined) {
    const player = state.player;
    return player.pounding && player.vy < -4 && (!kind.boss || dazed) && overlap(box(player), target);
}

function hitFoe(state: SimState, foe: Foe, attackActive: boolean, plunge: boolean | undefined) {
    const player = state.player;
    foe.hitBy = player.attackId;
    strike(state, foe, {
        heavy: attackActive && player.attackKind === 'heavy',
        source: plunge ? 'plunge' : 'punch',
    });
    if (plunge) {
        player.vy = 8.3;
        player.pounding = false;
    }
}

// Falling onto an enemy with the feet above its head is a stomp, never a hit taken.
function isStomping(state: SimState, kind: Readonly<FoeKind>, target: Rect) {
    const player = state.player;
    return (
        !kind.boss &&
        !kind.cage &&
        !player.grounded &&
        !player.pounding &&
        player.vy < -1 &&
        state.previous.y >= target.y + target.h - MOVES.stomp.grace &&
        overlap(box(player), target)
    );
}

// A stomp defeats a plain enemy and only dazes an armoured one; either way it bounces the
// player back up, higher with the jump held, so a line of enemies becomes a way across.
function stompFoe(state: SimState, foe: Foe) {
    const player = state.player;
    const kind = specOf(foe.kind);
    if (kind.shellTop) {
        // Le dos du Pinceur rebondit : on s'en sert de ressort, il ne se brise pas ainsi.
        emit(state, 'guard', { x: foe.x, y: foe.y + 0.8 });
    } else if (kind.armor && foe.exposed <= 0) {
        foe.exposed = 1.6;
        emit(state, 'stagger', { x: foe.x, y: foe.y + 0.8 });
    } else strike(state, foe, { heavy: false, source: 'stomp' });
    player.vy = player.jumpHeld ? MOVES.stomp.high : MOVES.stomp.low;
    player.jumpArmed = true;
    player.jumpCut = false;
    player.gliding = false;
    player.invulnerable = Math.max(player.invulnerable, MOVES.stomp.safe);
    emit(state, 'stomp', { x: foe.x, y: foe.y });
}

// Une glissade renverse un ennemi ordinaire ; un blindé est seulement étourdi et repousse le joueur.
function slideInto(state: SimState, foe: Foe) {
    const player = state.player;
    if (state.time - foe.hurtAt < 0.3) return;
    const kind = specOf(foe.kind);
    if (kind.armor && !kind.shellTop) {
        foe.exposed = 1.6;
        foe.hurtAt = state.time;
        emit(state, 'stagger', { x: foe.x, y: foe.y + 0.8 });
        player.vx = -Math.sign(player.vx || player.facing) * MOVES.slide.bump;
        player.sliding = 0;
        player.height = PLAYER.height;
        player.invulnerable = Math.max(player.invulnerable, MOVES.stomp.safe);
        return;
    }
    foe.hurtAt = state.time;
    strike(state, foe, { heavy: false, source: 'slide' });
}

function touchFoe(state: SimState, foe: Foe, target: Rect, attackActive: boolean, fist: Rect) {
    const player = state.player;
    const kind = specOf(foe.kind);
    const dazed = kind.boss && foe.phase === 'stun';
    const plunge = isPlunging(state, kind, target, dazed);
    if ((attackActive && foe.hitBy !== player.attackId && overlap(fist, target)) || plunge)
        hitFoe(state, foe, attackActive, plunge);
    else if (player.sliding > 0 && !kind.boss && !kind.cage && overlap(box(player), target)) slideInto(state, foe);
    else if (isStomping(state, kind, target)) stompFoe(state, foe);
    else if (!dazed && !kind.cage && overlap(box(player), target)) damage(state, player.x < foe.x ? -1 : 1);
}

function updateFoeContact(state: SimState, foe: Foe, attackActive: boolean, fist: Rect) {
    // Enterré ou sous l'eau : ni dangereux ni frappable.
    if (specOf(foe.kind).hides && !isActive(foe)) return;
    const target = foeBox(foe);
    if (specOf(foe.kind).wisp) touchWisp(state, foe, target, attackActive, fist);
    else touchFoe(state, foe, target, attackActive, fist);
}

function updateFoes(state: SimState, dt: number, attackActive: boolean, fist: Rect) {
    const hooks = {
        emit: (type: string, detail: Omit<SimEvent, 'type'>) => emit(state, type, detail),
        shoot: (spec: Omit<Shot, 'id' | 'alive'>) => state.shots.push({ id: ++state.shotId, alive: true, ...spec }),
        spawn: (spec: FoeSpec) => state.foes.push(makeFoe(spec)),
        dismiss: (bossId: string) => dismissSummons(state, bossId),
    };
    const sloped = state.level.platforms.some((item) => item.rise);
    for (const foe of state.foes) {
        if (!foe.alive) continue;
        thinkFoe(state, foe, dt, hooks);
        // Sur un sol en pente, un ennemi qui marche garde les pieds au sol.
        const kind = specOf(foe.kind);
        if (sloped && !kind.flying && !kind.wisp && !kind.boss)
            foe.y = snapToGround(state.level.platforms, foe.x, foe.y);
        updateFoeContact(state, foe, attackActive, fist);
    }
}

// La parade d'un projectile est plus généreuse que le coup : elle couvre aussi la hauteur de la tête et porte
// un peu plus loin, pour qu'un tir qui arrive d'en haut se renvoie au lieu de toucher Sile au-dessus du poing.
function parry(fist: Rect, player: PlayerState): Rect {
    const reach = MOVES.parry.reach;
    return {
        x: player.facing > 0 || fist.w > MOVES.air.reach * 1.5 ? fist.x : fist.x - reach,
        y: fist.y,
        w: fist.w + reach,
        h: Math.max(fist.h, player.y + (player.height ?? PLAYER.height) + MOVES.parry.above - fist.y),
    };
}

// Une graine renvoyée blesse le premier ennemi qu'elle touche ; un boss prend 1 point, étourdi ou non.
function shotHitsFoe(state: SimState, shot: Shot, body: Rect) {
    for (const foe of state.foes) {
        if (!foe.alive || !overlap(body, foeBox(foe))) continue;
        const kind = specOf(foe.kind);
        if (kind.cage || kind.wisp || (kind.hides && !isActive(foe))) continue;
        // Un boss ne prend qu'un tir renvoyé par moment : une salve renvoyée vaut un point, pas toute sa vie.
        if (kind.boss && foe.hurtAt >= 0 && state.time - foe.hurtAt < MOVES.reflect.bossMercy)
            emit(state, 'guard', { x: foe.x, y: foe.y + 1.5 });
        else if (kind.boss) damageBoss(state, foe, 1, Math.sign(shot.vx) || 1);
        else strike(state, foe, { heavy: false, source: 'seed' });
        emit(state, 'shot-hit', { x: shot.x, y: shot.y });
        return true;
    }
    return false;
}

function updateShots(state: SimState, dt: number, attackActive: boolean, fist: Rect) {
    const player = state.player;
    let removed = false;
    for (const shot of state.shots) {
        shot.x += shot.vx * dt;
        shot.y += shot.vy * dt;
        shot.life -= dt;
        if (shot.life <= 0) {
            shot.alive = false;
            removed = true;
            continue;
        }
        shot.vy -= (shot.gravity ?? 0) * dt;
        const body = { x: shot.x - shot.w / 2, y: shot.y - shot.h / 2, w: shot.w, h: shot.h };
        if (shot.friendly) {
            if (shotHitsFoe(state, shot, body)) {
                shot.alive = false;
                removed = true;
            }
        } else if (!shot.solid && attackActive && overlap(parry(fist, player), body)) {
            // Frappée, la graine repart en sens inverse et devient un tir du joueur.
            shot.friendly = true;
            shot.vx = (Math.sign(player.facing) || 1) * Math.max(Math.abs(shot.vx), 4) * MOVES.reflect.gain;
            // Un tir qui tombait remonte vers celui qui l'a lancé (un boss perché en l'air).
            shot.vy = -shot.vy * MOVES.reflect.gain;
            shot.life = MOVES.reflect.life;
            reward(state, 30);
            stopTime(state, 0.03);
            emit(state, 'shot-hit', { x: shot.x, y: shot.y });
        } else if (overlap(box(player), body)) {
            if (!shot.solid) {
                shot.alive = false;
                removed = true;
            }
            damage(state, Math.sign(shot.vx) || 1);
        }
    }
    if (removed) state.shots = state.shots.filter((shot) => shot.alive);
}

// Interrupteur : une frappe qui le touche l'allume, une seule fois.
function updateSwitches(state: SimState, attackActive: boolean, fist: Rect) {
    if (!attackActive) return;
    for (const sw of state.level.switches ?? []) {
        if (!sw.on && overlap(fist, sw)) {
            sw.on = true;
            emit(state, 'switch', { id: sw.id, x: sw.x, y: sw.y });
        }
    }
}

function updateBossArena(state: SimState) {
    const player = state.player;
    state.boss = state.foes.find((foe) => foe.alive && specOf(foe.kind).boss) ?? null;
    if (state.boss && state.level.gateX !== undefined && player.x > state.level.gateX - PLAYER.width / 2) {
        player.x = state.level.gateX - PLAYER.width / 2;
        player.vx = Math.min(0, player.vx);
    }
}

// Arena gates: a bramble wall that holds until every listed guardian is defeated.
// Too tall to jump over, open forever once opened (even through a respawn), rebuilt on retry.
function updateGate(state: SimState, gate: Gate) {
    const player = state.player;
    if (gate.open) return;
    const guarded = state.foes.some((foe) => foe.alive && gate.foes.includes(foe.id));
    const locked = gate.switch !== undefined && !state.level.switches?.some((sw) => sw.id === gate.switch && sw.on);
    if (!guarded && !locked && (gate.foes.length > 0 || gate.switch !== undefined)) {
        gate.open = true;
        emit(state, 'gate-open', { x: gate.x, y: gate.y });
        return;
    }
    if (player.x > gate.x - PLAYER.width / 2 && player.x < gate.x && player.y < gate.y + gate.h) {
        player.x = gate.x - PLAYER.width / 2;
        player.vx = Math.min(0, player.vx);
    }
}

function isHazardLive(state: SimState, hazard: Hazard) {
    if (hazard.when && !state.level.switches?.some((sw) => sw.id === hazard.when && sw.on)) return false;
    if (hazard.jet) {
        const period = hazard.jet.on + hazard.jet.off;
        if ((state.time + (hazard.jet.phase ?? 0)) % period >= hazard.jet.on) return false;
    }
    return true;
}

function updateHazards(state: SimState) {
    const player = state.player;
    for (const hazard of state.level.hazards) {
        if (!isHazardLive(state, hazard)) continue;
        if (overlap(box(player), hazard)) damage(state, player.facing * -1);
    }
}

// Poursuite : un danger part derrière le joueur à l'entrée du tronçon et avance à vitesse constante,
// plus vite que la marche, moins vite que la course. Le toucher renvoie au dernier point de contrôle.
// Options : vitesse élastique (`rubber`), danger qui monte (`axis: 'y'`), décor qui cède derrière lui (`breaks`).
// Returns true when the chase has just sent the player back to the checkpoint.
function chaseSpeed(run: ChaseZone, gap: number) {
    if (!run.rubber) return run.speed;
    if (gap > MOVES.chase.farGap) return run.speed * MOVES.chase.farBoost;
    if (gap < MOVES.chase.nearGap) return run.speed * MOVES.chase.nearSlow;
    return run.speed;
}

// Derrière le danger, planches et rebords cèdent ; la réapparition les restaure (Core.respawn).
function breakBehind(state: SimState, edge: number) {
    for (const platform of state.level.platforms) {
        if (platform.kind === 'ground' || platform.broken || platform.chased) continue;
        if (platform.x + platform.w > edge) continue;
        platform.broken = true;
        platform.chased = true;
        emit(state, 'chase-break', { id: platform.id, x: platform.x + platform.w / 2, y: platform.y + platform.h });
    }
}

function updateChase(state: SimState, dt: number) {
    const player = state.player;
    const run = (state.level.chases ?? []).find((item) => player.x >= item.from && player.x < item.to);
    if (!run) {
        state.chase = null;
        return false;
    }
    const vertical = run.axis === 'y';
    if (!state.chase || state.chase.id !== run.id) {
        state.chase = {
            id: run.id,
            x: (vertical ? player.y : player.x) - run.lead,
            speed: run.speed,
            from: run.from,
            to: run.to,
            ...(vertical ? { axis: 'y' as const } : {}),
        };
        emit(state, 'chase-start', { id: run.id });
    }
    const gap = (vertical ? player.y : player.x) - state.chase.x;
    state.chase.speed = chaseSpeed(run, gap);
    state.chase.x += state.chase.speed * dt;
    if (run.breaks && !vertical) breakBehind(state, state.chase.x);
    const caught = vertical ? player.y < state.chase.x : player.x - PLAYER.width / 2 < state.chase.x;
    if (!caught) return false;
    respawn(state, 'chase');
    return true;
}

// Un jalon s'active quand le joueur est au sol dans sa zone (ou, sans zone, au-delà de son x) ; l'ordre du tableau fait foi,
// ce qui permet les niveaux qui montent, redescendent ou reviennent en arrière.
function inCheckpointZone(state: SimState, checkpoint: Level['checkpoints'][number]) {
    const player = state.player;
    if (!checkpoint.zone) return player.x >= checkpoint.x;
    return (
        Math.abs(player.x - checkpoint.x) <= checkpoint.zone.w / 2 &&
        player.y >= checkpoint.y - 0.5 &&
        player.y <= checkpoint.y + checkpoint.zone.h
    );
}

function updateCheckpoints(state: SimState) {
    if (!state.player.grounded) return;
    const list = state.level.checkpoints;
    for (let index = state.checkpointIndex + 1; index < list.length; index++) {
        const checkpoint = list[index];
        if (!checkpoint || !inCheckpointZone(state, checkpoint)) continue;
        state.checkpoint = { ...checkpoint };
        state.checkpointIndex = index;
        state.collectedSince.length = 0;
        emit(state, 'checkpoint');
    }
}

function updateChapter(state: SimState) {
    const player = state.player;
    const chapter = state.level.events.findLastIndex((event) => player.x >= event.x);
    if (chapter !== state.chapter && chapter >= 0) {
        state.chapter = chapter;
        emit(state, 'chapter', state.level.events[chapter]);
    }
}

function reachedFinish(state: SimState) {
    const zone = state.level.finish;
    return zone ? overlap(box(state.player), zone) : state.player.x >= state.level.length;
}

function finish(state: SimState) {
    state.finished = true;
    state.endReason = 'arrival';
    state.score += 1000;
    emit(state, 'finish');
}

function updateHub(state: SimState) {
    const player = state.player;
    state.nearPortal = state.level.portals.find((portal) => Math.abs(player.x - portal.x) < 4.2)?.id ?? null;
    if (player.jumpArmed && !player.grounded && player.y > 0.28) {
        const portal = state.level.portals.find((item) =>
            overlap(box(player), {
                x: item.x - item.w / 2 + 0.32,
                y: item.y + 0.2,
                w: item.w - 0.64,
                h: item.h - 0.4,
            })
        );
        if (portal) {
            state.entering = portal.id;
            emit(state, 'portal', { id: portal.id });
        }
    }
}

function fistAt(player: PlayerState, move: { reach: number; base: number; height: number }): Rect {
    // En l'air, le poing tourne : il touche des deux côtés. En pleine course, il porte plus loin.
    if (!player.grounded && player.attackKind === 'light') {
        const reach = MOVES.air.reach;
        return { x: player.x - reach, y: player.y + move.base, w: reach * 2, h: move.height };
    }
    if (player.grounded && Math.abs(player.vx) > MOVES.runStrike.minSpeed)
        move = { ...move, reach: move.reach + MOVES.runStrike.reach };
    return {
        x: player.facing > 0 ? player.x + 0.1 : player.x - 0.1 - move.reach,
        y: player.y + move.base,
        w: move.reach,
        h: move.height,
    };
}

export function updateWorld(state: SimState, dt: number) {
    if (state.level.kind === 'hub') {
        updateHub(state);
        return;
    }
    const player = state.player;
    collectPickups(state);
    const move = MOVES[player.attackKind];
    const attackActive = player.attack >= move.from && player.attack <= move.to;
    const fist = fistAt(player, move);
    updateFoes(state, dt, attackActive, fist);
    updateShots(state, dt, attackActive, fist);
    updateSwitches(state, attackActive, fist);
    updateBossArena(state);
    for (const gate of state.level.gates ?? []) updateGate(state, gate);
    updateHazards(state);
    if (updateChase(state, dt)) return;
    // Dans une salle secrète, x est loin du niveau : ni jalons, ni chapitres, ni arrivée.
    if (!state.room) {
        updateCheckpoints(state);
        updateChapter(state);
        if (reachedFinish(state) && !state.boss) finish(state);
    }
}
