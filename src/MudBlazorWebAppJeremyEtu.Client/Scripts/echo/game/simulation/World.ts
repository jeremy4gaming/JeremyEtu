import type { FoeKind } from '../Foes.ts';
import { foeBox, makeFoe, thinkFoe } from '../Foes.ts';
import { appendInfinite } from '../Levels.ts';
import { strike } from './Combat.ts';
import { box, damage, emit, overlap, reward, respawn, specOf, stopTime } from './Core.ts';
import { MOVES, PLAYER } from './Tuning.ts';
import type { Foe, Gate, Hazard, Pickup, PlayerState, Rect, Shot, SimEvent, SimState } from './Types.ts';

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
    if (specOf(foe.kind).armor && foe.exposed <= 0) {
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

function touchFoe(state: SimState, foe: Foe, target: Rect, attackActive: boolean, fist: Rect) {
    const player = state.player;
    const kind = specOf(foe.kind);
    const dazed = kind.boss && foe.phase === 'stun';
    const plunge = isPlunging(state, kind, target, dazed);
    if ((attackActive && foe.hitBy !== player.attackId && overlap(fist, target)) || plunge)
        hitFoe(state, foe, attackActive, plunge);
    else if (isStomping(state, kind, target)) stompFoe(state, foe);
    else if (!dazed && !kind.cage && overlap(box(player), target)) damage(state, player.x < foe.x ? -1 : 1);
}

function updateFoeContact(state: SimState, foe: Foe, attackActive: boolean, fist: Rect) {
    const target = foeBox(foe);
    if (specOf(foe.kind).wisp) touchWisp(state, foe, target, attackActive, fist);
    else touchFoe(state, foe, target, attackActive, fist);
}

function updateFoes(state: SimState, dt: number, attackActive: boolean, fist: Rect) {
    const hooks = {
        emit: (type: string, detail: Omit<SimEvent, 'type'>) => emit(state, type, detail),
        shoot: (spec: Omit<Shot, 'id' | 'alive'>) => state.shots.push({ id: ++state.shotId, alive: true, ...spec }),
    };
    for (const foe of state.foes) {
        if (!foe.alive) continue;
        thinkFoe(state, foe, dt, hooks);
        updateFoeContact(state, foe, attackActive, fist);
    }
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
        const body = { x: shot.x - shot.w / 2, y: shot.y - shot.h / 2, w: shot.w, h: shot.h };
        if (!shot.solid && attackActive && overlap(fist, body)) {
            shot.alive = false;
            removed = true;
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

// Poursuite : un mur de ronces part derrière le joueur à l'entrée du tronçon et avance à vitesse constante,
// plus vite que la marche, moins vite que la course. Le toucher renvoie au dernier point de contrôle.
// Returns true when the chase has just sent the player back to the checkpoint.
function updateChase(state: SimState, dt: number) {
    const player = state.player;
    const run = (state.level.chases ?? []).find((item) => player.x >= item.from && player.x < item.to);
    if (!run) {
        state.chase = null;
        return false;
    }
    if (!state.chase || state.chase.id !== run.id) {
        state.chase = { id: run.id, x: player.x - run.lead, speed: run.speed, from: run.from, to: run.to };
        emit(state, 'chase-start', { id: run.id });
    }
    state.chase.x += run.speed * dt;
    if (player.x - PLAYER.width / 2 < state.chase.x) {
        respawn(state, 'chase');
        return true;
    }
    return false;
}

function updateCheckpoints(state: SimState) {
    const player = state.player;
    for (const checkpoint of state.level.checkpoints) {
        if (player.x >= checkpoint.x && checkpoint.x > state.checkpoint.x && player.grounded) {
            state.checkpoint = { ...checkpoint };
            emit(state, 'checkpoint');
        }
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

function finish(state: SimState) {
    state.finished = true;
    state.endReason = 'arrival';
    state.score += 1000;
    emit(state, 'finish');
}

function extendInfinite(state: SimState, nextChunk: number) {
    appendInfinite(state.level, (state.level.lastChunk ?? -1) + 1, nextChunk + 4);
    const existing = new Set(state.foes.map((foe) => foe.id));
    state.foes.push(...state.level.enemies.filter((foe) => !existing.has(foe.id)).map(makeFoe));
}

function pruneInfinite(state: SimState, nextChunk: number) {
    const before = (nextChunk - 2) * 40;
    const kept = (item: { x: number; w?: number }) => item.x + (item.w ?? 0) >= before;
    state.level.platforms = state.level.platforms.filter(kept);
    state.level.pickups = state.level.pickups.filter(kept);
    state.level.enemies = state.level.enemies.filter(kept);
    state.level.hazards = state.level.hazards.filter(kept);
    state.foes = state.foes.filter((foe) => foe.x > before);
    state.level.firstChunk = nextChunk - 2;
    state.level.revision++;
}

function updateInfiniteTerrain(state: SimState) {
    const player = state.player;
    const nextChunk = Math.floor(player.x / 40);
    // Generated terrain behind the rider is released, so the respawn point
    // must move forward with it instead of returning to the discarded start.
    const anchor = nextChunk * 40 + 1;
    if (player.grounded && player.x >= anchor && anchor > state.checkpoint.x) state.checkpoint = { x: anchor, y: 0 };
    if ((state.level.lastChunk ?? -1) < nextChunk + 4) extendInfinite(state, nextChunk);
    if (nextChunk - (state.level.firstChunk ?? 0) > 2) pruneInfinite(state, nextChunk);
    // A generated run has no backtracking into discarded rewards.
    player.x = Math.max(player.x, (state.level.firstChunk ?? 0) * 40 + 0.5);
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
    updateCheckpoints(state);
    updateChapter(state);
    if (player.x >= state.level.length && !state.boss) finish(state);
    if (state.level.kind === 'infini') updateInfiniteTerrain(state);
}
