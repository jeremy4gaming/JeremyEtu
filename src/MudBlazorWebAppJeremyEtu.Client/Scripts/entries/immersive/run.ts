import { WORLD } from '../../immersive/config.ts';
import { hasStarted, isAlive } from '../../immersive/race-phase.ts';
import { resetRace } from '../../immersive/race-transitions.ts';
import { nextPlayerRotation } from '../../immersive/motion.ts';
import { getBigCoinIndex, isBigCoin } from '../../immersive/util.ts';
import { playSound, startMusicForLevel, stopMusic } from './audio.ts';
import { state } from './context.ts';
import { getCollectedBigCoinSet } from './economy-store.ts';
import { broadcastLocalPresence } from './realtime.ts';

export function resetRun(resetAttempts = true, startImmediately = false) {
    const { race, level, view } = state;
    if (resetAttempts) {
        race.attempts += 1;
    }

    resetRace(race, startImmediately);
    race.progress = 0;
    const physics = race.physics;
    physics.x = WORLD.startX;
    physics.y = WORLD.groundTop + physics.height / 2;
    physics.width = WORLD.playerSize;
    physics.height = WORLD.playerSize;
    physics.velocityY = 0;
    physics.grounded = true;
    physics.gravityDirection = 1;
    physics.speed = WORLD.runSpeed;
    physics.usedRings = new Set();
    physics.usedPads = new Set();
    physics.collectedCoins = new Set();
    physics.portalTouches = new Map();
    race.input.jumpConsumed = false;
    race.rotationZ = 0;
    state.hud.message = startImmediately ? "C'est parti" : 'Touchez pour sauter';
    race.sync.lastProgress = -1;
    race.sync.lastSyncAt = 0;
    state.presence.lastBroadcastAt = 0;
    if (view.player) {
        view.player.group.rotation.set(0, 0, 0);
        view.player.group.scale.set(1, 1, 1);
    }

    for (const object of level.objects) {
        if (object.data.type === 'Coin') {
            object.mesh.visible =
                !isBigCoin(object.data) || !getCollectedBigCoinSet(level.id).has(getBigCoinIndex(object.data));
        }
    }

    syncPlayerTransform();
    if (startImmediately) {
        startMusicForLevel(true);
        playSound('start');
    } else {
        stopMusic();
    }
    broadcastLocalPresence(true);
}

export function syncPlayerTransform(delta: number = 0.016) {
    const player = state.view.player?.group;
    if (!player) {
        return;
    }

    const { race } = state;
    const physics = race.physics;
    race.rotationZ = nextPlayerRotation(
        race.rotationZ,
        {
            runStarted: hasStarted(race),
            alive: isAlive(race),
            grounded: physics.grounded,
        },
        delta
    );

    player.position.set(physics.x, physics.y, 0);
    player.rotation.x = 0;
    player.rotation.y = 0;
    player.rotation.z = race.rotationZ;
    const sizeScale = physics.width / WORLD.playerSize;
    player.scale.set(sizeScale, sizeScale * physics.gravityDirection, sizeScale);
}
