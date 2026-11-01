// Chasms and obstacles: hazard rules, telegraphs and the clear / fall / hit outcomes.
// Split out of Simulation.ts (which re-exports HAZARD and calls these from step()).
import { ACT_LENGTH, actLayout, gapAt, travelProfile } from '../WorldSequence.ts';
import { loseCombo, STYLE } from '../Combo.ts';
import { flowBreak } from '../FlowMode.ts';
import { surgeStorm } from '../Storm.ts';
import { RIDER_FOOT } from '../Features.ts';
import { CHUNK_SIZE } from './State.ts';
import { course, terrainHeight } from './Track.ts';
import { resetInput } from './Input.ts';
import { updateChunks } from './World.ts';
import { announce, landingFeedback, noticeFree } from './Feedback.ts';
import { playSfx } from './Audio.ts';
import {
    CLOSE_GAP,
    CLOSE_GAP_LANDING,
    CLOSE_ROCK,
    clearAirTricks,
    closeWing,
    creditStyle,
    emit,
    flowScale,
    isZen,
    noticePoints,
    runStatsOf,
    startWipeout,
    stormSurge,
} from './Simulation.ts';
import type { Chasm, Obstacle } from '../WorldSequence.ts';
import type { SimState } from './Simulation.ts';

// Chasms (Libre) and obstacles (Libre full, Voyage gentle; Zen has none) come
// from the course layout (WorldSequence.actLayout, Terrain.js placement rules).
export const HAZARD = Object.freeze({
    respawnAfter: 2, // u past the far lip where a fallen rider reappears
    chasmKeep: 0.45, // speed × this after a fall (heavy), never under the floor
    lipCatch: 0.6, // u: feet this far under the far lip still land on it
    rockKeep: 0.6, // Libre: an obstacle is a wipeout at speed × this
    stumbleKeep: 0.8, // Voyage: a stumble (short, chain kept) at speed × this
    stumble: 0.35, // s of stumble (jump input refused like a wipeout)
    hitbox: 0.8, // share of the visual width that collides
    clearTolerance: 0.1, // feet above top − this pass over
    risingGrace: 0.3, // u: rising within this of the front face passes
    telegraphTime: 1.6, // s ahead (and at least telegraphMin u) for the notice
    telegraphMin: 24,
    rockCues: 3, // first obstacles of a run named by a notice
    // V6 (ISS-042): the first softUntil u of a Libre run forgive hazards. A rock
    // is a stumble (speed × softKeep, the chain is lost, no wipeout, the storm
    // surges like a hard landing) and a chasm fall keeps softChasmKeep. Hazards
    // only start at act 2 (480 u, Terrain.js), so this covers ~2 acts of them.
    softUntil: 1000,
    softKeep: 0.85,
    softChasmKeep: 0.7,
});

// V6: a Libre hazard in the forgiving opening (Voyage has its own gentle rules).
function softHazard(state: SimState) {
    return state.mode === 'libre' && state.x < HAZARD.softUntil;
}

// Crossing the far lip of the previous step's chasm from under it.
export function farWallHit(state: SimState, previousX: number) {
    const gap = gapAt(course(state), previousX);
    if (!gap || state.x < gap.x1) return null;
    return state.y - RIDER_FOOT < gap.lipY1 - HAZARD.lipCatch ? gap : null;
}

// Fall into a chasm: wipeout, then back on the far side (no game over).
export function fallIntoChasm(state: SimState, gap: Chasm) {
    const glide = state.wing ? closeWing(state) : null;
    if (glide) emit(state, 'glide:end', glide);
    const x = gap.x1 + HAZARD.respawnAfter;
    const chunk = Math.floor(state.x / CHUNK_SIZE);
    state.x = x;
    state.route = 'ground';
    state.lastLandingRoute = 'ground';
    state.y = terrainHeight(state, x) + RIDER_FOOT;
    state.vy = 0;
    state.grounded = true;
    state.charge = 0;
    state.rollOff = false;
    state.skipSkywayRamp = false;
    state.gapOver = null;
    state.chasmFalls++;
    startWipeout(state, state.y, softHazard(state) ? HAZARD.softChasmKeep : HAZARD.chasmKeep, 'chasm');
    state.airRotation = 0;
    clearAirTricks(state);
    if (Math.floor(x / CHUNK_SIZE) !== chunk) updateChunks(state);
}

// Obstacles of the act under the rider: hit (feet under the top inside the
// 80 % hitbox, not rising at the front face) or cleared once passed.
export function obstacleContact(state: SimState) {
    const rocks = actLayout(course(state), Math.floor(state.x / ACT_LENGTH))?.rocks;
    if (!rocks?.length) return;
    for (let i = 0; i < rocks.length; i++) {
        const rock = rocks[i];
        if (rock.id <= state.obstacleCursor) continue;
        if (state.x < rock.x0) break;
        if (state.x > rock.x1) passObstacle(state, rock);
        else if (rockInPlay(state, rock)) contactRock(state, rock);
    }
}

function rockHalfWidth(rock: Obstacle) {
    return (rock.width * HAZARD.hitbox) / 2;
}

// Le rider est dans l'empan de la hitbox du rocher, et ni déjà touché ni en récupération.
function rockInPlay(state: SimState, rock: Obstacle) {
    if (state.obstacleHit === rock.id || state.wipeout > 0 || state.route === 'skyway') return false;
    const half = rockHalfWidth(rock);
    const front = rock.x - half;
    return !(state.x < front || state.x > rock.x + half);
}

function passObstacle(state: SimState, rock: Obstacle) {
    state.obstacleCursor = rock.id;
    if (state.obstacleOver === rock.id && state.obstacleHit !== rock.id) {
        state.obstacleClears++;
        const close = state.obstacleMargin < CLOSE_ROCK;
        emit(state, 'obstacle:clear', {
            kind: rock.kind,
            method: state.wing ? 'glide' : 'jump',
            close,
            margin: Math.round(state.obstacleMargin * 100) / 100,
        });
        clearedHazard(state, close, rock.kind === 'pillar' ? 'COLONNE' : 'ROCHER');
    }
    state.obstacleMargin = Infinity;
}

function contactRock(state: SimState, rock: Obstacle) {
    const front = rock.x - rockHalfWidth(rock);
    const feet = state.y - RIDER_FOOT;
    if (feet >= rock.top - HAZARD.clearTolerance || (state.vy > 0 && state.x < front + HAZARD.risingGrace)) {
        state.obstacleOver = rock.id;
        // Flow V3: smallest clearance over the top (« au ras » below CLOSE_ROCK).
        state.obstacleMargin = Math.min(state.obstacleMargin ?? Infinity, Math.max(0, feet - rock.top));
        return;
    }
    hitObstacle(state, rock);
}

export function hitObstacle(state: SimState, rock: Obstacle) {
    state.obstacleHit = rock.id;
    state.obstacleHits++;
    state.rotation = 0;
    state.airRotation = 0;
    clearAirTricks(state);
    if (state.mode === 'voyage' || softHazard(state)) {
        // Gentle: a stumble; Voyage keeps the chain and the line. V6: an early
        // Libre rock (softHazard) also stumbles, but the chain is lost and the
        // storm surges like a hard landing.
        const soft = state.mode !== 'voyage';
        const lost = soft ? loseCombo(state.combo) : null;
        state.speed = Math.max(
            travelProfile(state.mode).floor,
            state.speed * (soft ? HAZARD.softKeep : HAZARD.stumbleKeep)
        );
        state.wipeout = HAZARD.stumble;
        state.wipeoutAngle = 0;
        state.wipeoutSpan = 0;
        resetInput(state);
        state.holdTime = 0;
        state.diving = false;
        landingFeedback(state, 'difficult', terrainHeight(state, state.x) + RIDER_FOOT);
        announce(state, lost?.links ? 'TRÉBUCHÉ · COMBO PERDU' : 'TRÉBUCHÉ · ON REPART', 2);
        if (state.flow) flowBreak(state.flow, 'difficult'); // Flow V3
        if (soft && state.storm) surgeStorm(state.storm, stormSurge(state).difficult, state.x);
        playSfx(state, 'rockHit', { kind: rock.kind }); // Flow V4 audio
        if (lost?.links)
            emit(state, 'combo:lost', {
                points: lost.points,
                multiplier: lost.multiplier,
                links: lost.links,
                cause: 'obstacle',
            });
    } else {
        startWipeout(state, terrainHeight(state, state.x) + RIDER_FOOT, HAZARD.rockKeep, rock.kind);
    }
    emit(state, 'obstacle:hit', { kind: rock.kind });
}

// One notice per chasm (and for the first few obstacles of a run), 1.6 s /
// 24 u ahead, only when the notice line is free. Words only (all modes).
export function telegraphHazards(state: SimState) {
    const reach = Math.max(HAZARD.telegraphMin, HAZARD.telegraphTime * state.speed);
    const act = Math.floor(state.x / ACT_LENGTH);
    for (let a = act; a <= act + 1; a++) {
        const layout = actLayout(course(state), a);
        if (!layout) continue;
        const gaps = layout.gaps;
        for (let i = 0; i < gaps.length; i++) {
            const ahead = gaps[i].x0 - state.x;
            if (ahead > 0 && ahead <= reach && gaps[i].id > state.gapCue && noticeFree(state, 1)) {
                state.gapCue = gaps[i].id;
                announce(state, 'RAVIN · SAUTEZ AU BORD', 1);
                return;
            }
        }
        if (state.rockCues >= HAZARD.rockCues) continue;
        const rocks = layout.rocks;
        for (let i = 0; i < rocks.length; i++) {
            const ahead = rocks[i].x0 - state.x;
            if (ahead > 0 && ahead <= reach && rocks[i].id > state.rockCue && noticeFree(state, 1)) {
                state.rockCue = rocks[i].id;
                state.rockCues++;
                announce(state, rocks[i].kind === 'pillar' ? 'COLONNE · SAUTEZ' : 'ROCHER · SAUTEZ', 1);
                return;
            }
        }
    }
}

// --- Flow V3: hazards cleared, Flow and the storm ----------------------------
// A chasm flown over and landed past: gap:clear, a style link (« au ras » when
// the far lip was crossed low or the touchdown was just past it).
export function clearGap(state: SimState) {
    const gap = state.gapCleared;
    if (!gap) return;
    state.gapCleared = null;
    const margin = Number.isFinite(state.gapMargin) ? state.gapMargin : 0;
    const close = margin < CLOSE_GAP || state.x - gap.x1 < CLOSE_GAP_LANDING;
    state.gapMargin = Infinity;
    emit(state, 'gap:clear', {
        gapId: gap.id,
        width: Math.round((gap.x1 - gap.x0) * 10) / 10,
        close,
        margin: Math.round(margin * 100) / 100,
    });
    clearedHazard(state, close, 'RAVIN');
}

function clearedHazard(state: SimState, close: boolean, what: string) {
    const runStats = runStatsOf(state);
    if (runStats) {
        runStats.hazardClears++;
        if (close) runStats.closeCalls++;
    }
    const multiplier = creditStyle(state, close ? 'close' : 'hazard');
    if (!close) return;
    // Words only in Voyage / Zen (the points ride on the chain or score directly).
    const points = Math.round(STYLE.close.points * flowScale(state));
    announce(
        state,
        isZen(state) ? `AU RAS ! · ${what}` : `AU RAS ! · ${what}${noticePoints(state.mode, points, multiplier)}`,
        1
    );
}

// Flow gauge / mode, once per step: triggers, time, effects, events.
