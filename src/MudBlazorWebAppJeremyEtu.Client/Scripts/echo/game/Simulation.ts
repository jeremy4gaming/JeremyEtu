import { hubLevel, courseLevel, surfaceAt } from './Levels.ts';
import { makeFoe } from './Foes.ts';
import { decayCombo } from './simulation/Core.ts';
import {
    advanceClocks,
    holdForHitstop,
    steer,
    updateAttacks,
    updateCharge,
    updateGroundSpeed,
    updateJumpInput,
    updateSlide,
    updateVerticalMotion,
    updateWallRun,
} from './simulation/Control.ts';
import { tryGrabLedge, updateHang } from './simulation/Ledge.ts';
import { tryGrabRope, updateSwing } from './simulation/Swing.ts';
import { swimMove, updateSwimState } from './simulation/Water.ts';
import { moveAndCollide } from './simulation/Movement.ts';
import { roomAt, updateDoors } from './simulation/Rooms.ts';
import { syncControlledPlatforms, updateProps } from './simulation/Props.ts';
import { updateWorld } from './simulation/World.ts';
import { FIXED_STEP, PLAYER } from './simulation/Tuning.ts';
import type { Intent, Level, SimState } from './simulation/Types.ts';

export * from './simulation/Types.ts';
export * from './simulation/Tuning.ts';

export function createSimulation(level: Level = hubLevel()): SimState {
    const state: SimState = {
        level,
        time: 0,
        tick: 0,
        hitstop: 0,
        player: {
            x: level.spawn.x,
            y: level.spawn.y,
            vx: 0,
            vy: 0,
            facing: 1,
            grounded: true,
            wall: 0,
            wallRunnable: false,
            wallRun: false,
            wallDir: 0,
            wallRunTime: 0,
            coyote: PLAYER.coyote,
            jumpBuffer: 0,
            jumpArmed: false,
            jumpCut: false,
            jumpHeld: false,
            momentum: 0,
            gliding: false,
            pounding: false,
            attack: -1,
            attackKind: 'light',
            attackId: 0,
            attackBuffer: 0,
            charging: false,
            charge: 0,
            invulnerable: 0,
            hurt: 0,
            health: 3,
            landing: 0,
            sliding: 0,
            hang: null,
            ledgeTimer: 0,
            swimming: false,
            swing: null,
            ropeTimer: 0,
            height: PLAYER.height,
        },
        checkpoint: { ...(level.checkpoints.filter((item) => item.x <= level.spawn.x + 1.5).at(-1) ?? level.spawn) },
        room: null,
        roomReturn: null,
        doorTimer: 0,
        checkpointIndex: level.checkpoints.findLastIndex((item) => item.x <= level.spawn.x + 1.5),
        score: 0,
        shards: 0,
        memories: 0,
        letters: [],
        rescued: [],
        collectedSince: [],
        combo: 0,
        comboTime: 0,
        bestCombo: 0,
        deaths: 0,
        finished: false,
        entering: null,
        nearPortal: null,
        chapter: -1,
        events: [],
        previous: { x: level.spawn.x, y: level.spawn.y },
        chase: null,
        foes: level.enemies.map(makeFoe),
        shots: [],
        shotId: 0,
        boss: null,
        timing: { total: 0, perfect: 0 },
        lastHubX: 3,
        endReason: null,
    };
    syncControlledPlatforms(state);
    return state;
}

// Development helper behind ?debug&x=…: stand on the surface at x, with the last checkpoint behind it.
export function placePlayer(state: SimState, x: number) {
    const player = state.player;
    const support = state.level.platforms
        .filter((item) => !item.oneWay && x >= item.x && x <= item.x + item.w)
        .map((item) => surfaceAt(item, x, 0));
    player.x = x;
    player.y = support.length ? Math.max(...support) : 0;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    state.checkpoint = { ...(state.level.checkpoints.filter((item) => item.x <= x).at(-1) ?? state.level.spawn) };
    state.checkpointIndex = state.level.checkpoints.findLastIndex((item) => item.x <= x);
    // Posé dans une salle secrète (mise au point) : le joueur y est bien enfermé.
    state.room = roomAt(state, x)?.id ?? null;
    state.previous.x = player.x;
    state.previous.y = player.y;
    // In a musical level the position is the music time.
    if (state.level.autoRun) state.time = x / state.level.autoRun.speed;
    return state;
}

export function enterCourse(state: SimState, id: string) {
    const next = createSimulation(courseLevel(id));
    next.lastHubX = state.player.x;
    return next;
}

export function returnToHub(state: SimState) {
    return createSimulation(hubLevel((state.lastHubX ?? 3) - 2));
}

export function stepSimulation(state: SimState, intent: Intent = {}, dt = FIXED_STEP) {
    state.events.length = 0;
    if (state.finished || state.entering) return;
    if (state.hitstop > 0) {
        holdForHitstop(state, intent, dt);
        return;
    }
    advanceClocks(state, intent, dt);
    updateAttacks(state, dt);
    updateCharge(state, intent, dt);
    const axis = steer(state, intent);
    state.player.ledgeTimer = Math.max(0, state.player.ledgeTimer - dt);
    state.player.ropeTimer = Math.max(0, state.player.ropeTimer - dt);
    if (state.player.hang) updateHang(state, intent, axis);
    else if (state.player.swing) updateSwing(state, intent, axis, dt);
    else {
        const water = updateSwimState(state);
        if (water) {
            state.player.sliding = 0;
            state.player.height = PLAYER.height;
            swimMove(state, water, intent, axis, dt);
        } else {
            updateSlide(state, intent, dt);
            updateGroundSpeed(state, intent, dt, axis);
            updateWallRun(state, intent, axis);
            updateJumpInput(state, intent);
            updateVerticalMotion(state, intent, axis, dt);
        }
        moveAndCollide(state, dt);
        tryGrabLedge(state);
        tryGrabRope(state);
    }
    decayCombo(state, dt);
    updateProps(state, intent, dt);
    updateDoors(state, intent, dt);
    updateWorld(state, dt);
}
