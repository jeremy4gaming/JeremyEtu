import { completeRace } from './race-transitions.js';
import { WORLD } from './config.js';
import { intersects, isBigCoin, readPayloadNumber } from './util.js';

export function getPlayerBounds(state) {
    return {
        left: state.physics.x - state.physics.width / 2,
        right: state.physics.x + state.physics.width / 2,
        bottom: state.physics.y - state.physics.height / 2,
        top: state.physics.y + state.physics.height / 2
    };
}

export function applyCollisions(state, fx, previousBottom, previousTop) {
    const playerBounds = getPlayerBounds(state);
    for (const object of state.levelObjects) {
        const { data, bounds } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        if (data.type === 'Spike' || data.type === 'Saw') {
            fx.killPlayer('Collision fatale');
            return;
        }

        if (data.type !== 'Block' || data.solid === false) {
            continue;
        }

        const gravityDirection = state.physics.gravityDirection;
        const overlapX = Math.min(playerBounds.right, bounds.right) - Math.max(playerBounds.left, bounds.left);
        const overlapY = Math.min(playerBounds.top, bounds.top) - Math.max(playerBounds.bottom, bounds.bottom);

        if (overlapX <= 0 || overlapY <= 0) {
            continue;
        }

        if (gravityDirection === 1 && previousBottom >= bounds.top - 0.15 && state.physics.velocityY <= 0) {
            state.physics.y = bounds.top + state.physics.height / 2;
            state.physics.velocityY = 0;
            state.physics.grounded = true;
            state.input.jumpConsumed = false;
            fx.triggerHeldJumpIfReady();
        } else if (gravityDirection === -1 && previousTop <= bounds.bottom + 0.15 && state.physics.velocityY >= 0) {
            state.physics.y = bounds.bottom - state.physics.height / 2;
            state.physics.velocityY = 0;
            state.physics.grounded = true;
            state.input.jumpConsumed = false;
            fx.triggerHeldJumpIfReady();
        } else if (overlapY < overlapX) {
            if (playerBounds.left < bounds.left) {
                state.physics.x = bounds.left - state.physics.width / 2 - 0.01;
            } else {
                state.physics.x = bounds.right + state.physics.width / 2 + 0.01;
            }
            state.physics.velocityY = Math.min(state.physics.velocityY, 0);
        } else {
            fx.killPlayer('Ecrasement');
            return;
        }
    }
}

export function applyTriggers(state, fx, previousX) {
    const playerBounds = getPlayerBounds(state);
    for (const object of state.levelObjects) {
        const { data, bounds, mesh } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        if (data.type === 'Pad') {
            if (state.physics.usedPads.has(data.id)) {
                continue;
            }

            const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 3);
            state.physics.velocityY = boost * state.physics.gravityDirection;
            state.physics.usedPads.add(data.id);
            fx.playSound('pad');
            fx.spawnPulse(mesh.position, data.color || '#22c55e');
        } else if (data.type === 'Ring') {
            if (!state.physics.usedRings.has(data.id)) {
                const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 2);
                state.physics.velocityY = boost * state.physics.gravityDirection;
                state.physics.usedRings.add(data.id);
                fx.playSound('ring');
                fx.spawnPulse(mesh.position, data.color || '#fde047');
            }
        } else if (data.type === 'Portal') {
            const lastTouch = state.physics.portalTouches.get(data.id) ?? -1000;
            if (Math.abs(state.physics.x - previousX) < 0.02 || performance.now() - lastTouch < 350) {
                continue;
            }

            state.physics.portalTouches.set(data.id, performance.now());
            fx.applyPortal(data, mesh.position);
        } else if (data.type === 'Coin') {
            if (!state.physics.collectedCoins.has(data.id)) {
                state.physics.collectedCoins.add(data.id);
                mesh.visible = false;
                if (isBigCoin(data)) {
                    fx.collectBigCoin(data);
                    fx.playSound('bigCoin');
                } else {
                    fx.playSound('coin');
                }
                fx.spawnPulse(mesh.position, data.color || '#facc15');
                fx.sendState();
            }
        }
    }
}

export function checkCompletion(state, fx, levelLength) {
    if (state.physics.x < levelLength) {
        return;
    }

    state.progress = 100;
    completeRace(state);
    state.message = 'Arrivee franchie ! Niveau termine';
    fx.playSound('win');
    fx.stopMusic();
    fx.spawnFinishCelebration();
    fx.broadcastLocalPresence(true);
    fx.submitScore();
    fx.sendState();
}
