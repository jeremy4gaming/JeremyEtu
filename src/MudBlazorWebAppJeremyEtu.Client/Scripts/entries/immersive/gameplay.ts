import { applyCollisions, applyTriggers, checkCompletion as checkLevelCompletion } from '../../immersive/gameplay.ts';
import type { ObjectData } from '../../immersive/gameplay.ts';
import { API_BASE, BIG_COIN_COUNT_PER_LEVEL, WORLD } from '../../immersive/config.ts';
import { levelPlayLength } from '../../immersive/level-builder.ts';
import { buildScorePayload } from '../../immersive/api.ts';
import { hasStarted, isAlive } from '../../immersive/race-phase.ts';
import { crashRace } from '../../immersive/race-transitions.ts';
import { isOutOfBounds, progressPercent } from '../../immersive/progress.ts';
import { getBigCoinIndex, parsePayload, reportIgnoredError } from '../../immersive/util.ts';
import type { ColorRepresentation, Vector3 } from 'three/webgpu';
import { createAuthHeaders } from './account.ts';
import { playSound, stopMusic } from './audio.ts';
import { state } from './context.ts';
import { getCollectedBigCoinSet, saveEconomy } from './economy-store.ts';
import { loadLeaderboard } from './level.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { syncPlayerTransform } from './run.ts';
import { sendState } from './sync.ts';

const gameplayEffects = {
    killPlayer,
    triggerHeldJumpIfReady,
    collectBigCoin,
    applyPortal,
    playSound,
    sendState,
    spawnPulse,
    broadcastLocalPresence,
    stopMusic,
    spawnFinishCelebration,
    submitScore,
    setMessage: (text: string) => {
        state.hud.message = text;
    },
};

function getLevelPlayLength() {
    return state.level.current ? levelPlayLength(state.level.current) : 0;
}

export function updateGameplay(delta: number) {
    const { race, level } = state;
    const physics = race.physics;
    if (!isAlive(race)) {
        return;
    }

    const previousX = physics.x;
    const previousBottom = physics.y - physics.height / 2;
    const previousTop = physics.y + physics.height / 2;

    physics.velocityY += WORLD.gravity * physics.gravityDirection * delta;
    physics.x += physics.speed * delta;
    physics.y += physics.velocityY * delta;
    physics.grounded = false;

    applyCollisions(race, level.objects, gameplayEffects, previousBottom, previousTop);
    applyTriggers(race, level.objects, gameplayEffects, previousX);
    checkOutOfBounds();
    syncPlayerTransform(delta);
    updateProgress();
    broadcastLocalPresence();
    maybeSyncHud();
    checkCompletion();
}

function triggerHeldJumpIfReady() {
    const input = state.race.input;
    if ((input.keyboardPressed || input.pointerPressed) && hasStarted(state.race) && isAlive(state.race)) {
        performJump();
    }
}

function collectBigCoin(object: ObjectData) {
    if (!state.level.id) {
        return;
    }

    const index = getBigCoinIndex(object);
    const collected = getCollectedBigCoinSet(state.level.id);
    if (collected.has(index)) {
        return;
    }

    collected.add(index);
    state.economy.bigCoinsByLevel[state.level.id] = [...collected].sort();
    state.hud.message = `Grosse piece ${collected.size}/${BIG_COIN_COUNT_PER_LEVEL} récupérée`;
    saveEconomy();
}

function applyPortal(object: ObjectData, position: Vector3) {
    const payload = parsePayload(object.payload);
    const portalType = payload['portalType'] || 'GravityFlip';
    const physics = state.race.physics;

    if (portalType === 'GravityFlip') {
        physics.gravityDirection *= -1;
        physics.velocityY = 0;
        playSound('portal');
        spawnPulse(position, object.color || '#38bdf8');
        state.hud.message = 'Gravité inversée';
        return;
    }

    if (portalType === 'Speed') {
        physics.speed = Number(payload['speed']) || WORLD.runSpeed * 1.35;
        playSound('portal');
        spawnPulse(position, object.color || '#a78bfa');
        state.hud.message = 'Accélération';
        return;
    }

    if (portalType === 'Size') {
        const size = Number(payload['size']) || 0.8;
        physics.width = size;
        physics.height = size;
        state.view.player?.group.scale.setScalar(size / WORLD.playerSize);
        playSound('portal');
        spawnPulse(position, object.color || '#f472b6');
        state.hud.message = 'Taille modifiée';
    }
}

function checkOutOfBounds() {
    if (isOutOfBounds(state.race.physics.y)) {
        killPlayer('Chute hors limite');
    }
}

function updateProgress() {
    state.race.progress = progressPercent(state.race.physics.x, getLevelPlayLength());
}

function maybeSyncHud() {
    const { race } = state;
    const now = performance.now();
    if (race.progress !== race.sync.lastProgress || now - race.sync.lastSyncAt > 600) {
        race.sync.lastProgress = race.progress;
        race.sync.lastSyncAt = now;
        void sendState().catch((error) => reportIgnoredError('state.send', error));
    }
}

function checkCompletion() {
    checkLevelCompletion(state.race, gameplayEffects, getLevelPlayLength());
}

async function submitScore() {
    const payload = buildScorePayload({
        profile: state.session.profile,
        level: state.level.current,
        attempts: state.race.attempts,
        progress: state.race.progress,
    });

    const response = await fetch(`${API_BASE}/scores`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...createAuthHeaders(),
        },
        body: JSON.stringify(payload),
    });

    if (response.ok) {
        await loadLeaderboard();
    }
}

function killPlayer(message: string) {
    crashRace(state.race);
    state.race.crashedAt = performance.now();
    state.hud.message = message;
    playSound('death');
    stopMusic();
    if (state.view.player) {
        spawnBurst(state.view.player.group.position.clone(), '#fb7185');
    }
    broadcastLocalPresence(true);
    state.runtime.timeout(() => {
        void sendState().catch((error) => reportIgnoredError('state.send', error));
    }, 520);
}

function spawnPulse(position: Vector3, color: ColorRepresentation) {
    state.view.particles?.pulse(position, color);
}

function spawnBurst(position: Vector3, color: ColorRepresentation) {
    state.view.particles?.burst(position, color);
}

function spawnFinishCelebration() {
    state.view.particles?.celebration(getLevelPlayLength());
}

export function performJump() {
    const { race } = state;
    const physics = race.physics;
    if (!physics.grounded || race.input.jumpConsumed) {
        return false;
    }

    physics.velocityY = WORLD.baseJump * physics.gravityDirection;
    physics.grounded = false;
    race.input.jumpConsumed = true;
    playSound('jump');
    if (state.view.player) {
        spawnPulse(state.view.player.group.position.clone(), '#22d3ee');
    }
    state.hud.message = 'Saut';
    broadcastLocalPresence(true);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
    return true;
}
