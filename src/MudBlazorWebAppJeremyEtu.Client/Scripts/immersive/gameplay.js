// @ts-check
import { completeRace } from './race-transitions.js';
import { WORLD } from './config.js';
import { intersects, isBigCoin, readPayloadNumber } from './util.js';

/**
 * @typedef {{ x: number, y: number, width: number, height: number, velocityY: number, gravityDirection: number, grounded: boolean, usedPads: Set<string>, usedRings: Set<string>, collectedCoins: Set<string>, portalTouches: Map<string, number> }} Physics
 * @typedef {{ id: string, type: string, color?: string, solid?: boolean, payload?: string | null }} ObjectData
 * @typedef {{ data: ObjectData, bounds: import('./util.js').Bounds, mesh: import('three').Object3D }} LevelObject
 * @typedef {import('./race-phase.js').RaceState & { physics: Physics, input: { jumpConsumed: boolean }, progress: number }} GameRace
 * @typedef {{ killPlayer: (reason: string) => void, triggerHeldJumpIfReady: () => void }} CollisionFx
 * @typedef {{ playSound: (name: string) => void, spawnPulse: (position: import('three').Vector3, color: string) => void, applyPortal: (data: ObjectData, position: import('three').Vector3) => void, collectBigCoin: (data: ObjectData) => void, sendState: () => void }} TriggerFx
 * @typedef {{ setMessage: (message: string) => void, playSound: (name: string) => void, stopMusic: () => void, spawnFinishCelebration: () => void, broadcastLocalPresence: (force: boolean) => void, submitScore: () => void, sendState: () => void }} CompletionFx
 */

/** @param {Physics} physics */
export function getPlayerBounds(physics) {
    return {
        left: physics.x - physics.width / 2,
        right: physics.x + physics.width / 2,
        bottom: physics.y - physics.height / 2,
        top: physics.y + physics.height / 2
    };
}

/**
 * @param {GameRace} race
 * @param {LevelObject[]} objects
 * @param {CollisionFx} fx
 * @param {number} previousBottom
 * @param {number} previousTop
 */
export function applyCollisions(race, objects, fx, previousBottom, previousTop) {
    const physics = race.physics;
    const playerBounds = getPlayerBounds(physics);
    for (const object of objects) {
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

        const gravityDirection = physics.gravityDirection;
        const overlapX = Math.min(playerBounds.right, bounds.right) - Math.max(playerBounds.left, bounds.left);
        const overlapY = Math.min(playerBounds.top, bounds.top) - Math.max(playerBounds.bottom, bounds.bottom);

        if (overlapX <= 0 || overlapY <= 0) {
            continue;
        }

        if (gravityDirection === 1 && previousBottom >= bounds.top - 0.15 && physics.velocityY <= 0) {
            physics.y = bounds.top + physics.height / 2;
            physics.velocityY = 0;
            physics.grounded = true;
            race.input.jumpConsumed = false;
            fx.triggerHeldJumpIfReady();
        } else if (gravityDirection === -1 && previousTop <= bounds.bottom + 0.15 && physics.velocityY >= 0) {
            physics.y = bounds.bottom - physics.height / 2;
            physics.velocityY = 0;
            physics.grounded = true;
            race.input.jumpConsumed = false;
            fx.triggerHeldJumpIfReady();
        } else if (overlapY < overlapX) {
            if (playerBounds.left < bounds.left) {
                physics.x = bounds.left - physics.width / 2 - 0.01;
            } else {
                physics.x = bounds.right + physics.width / 2 + 0.01;
            }
            physics.velocityY = Math.min(physics.velocityY, 0);
        } else {
            fx.killPlayer('Écrasement');
            return;
        }
    }
}

/**
 * @param {GameRace} race
 * @param {LevelObject[]} objects
 * @param {TriggerFx} fx
 * @param {number} previousX
 */
export function applyTriggers(race, objects, fx, previousX) {
    const physics = race.physics;
    const playerBounds = getPlayerBounds(physics);
    for (const object of objects) {
        const { data, bounds, mesh } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        if (data.type === 'Pad') {
            if (physics.usedPads.has(data.id)) {
                continue;
            }

            const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 3);
            physics.velocityY = boost * physics.gravityDirection;
            physics.usedPads.add(data.id);
            fx.playSound('pad');
            fx.spawnPulse(mesh.position, data.color || '#22c55e');
        } else if (data.type === 'Ring') {
            if (!physics.usedRings.has(data.id)) {
                const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 2);
                physics.velocityY = boost * physics.gravityDirection;
                physics.usedRings.add(data.id);
                fx.playSound('ring');
                fx.spawnPulse(mesh.position, data.color || '#fde047');
            }
        } else if (data.type === 'Portal') {
            const lastTouch = physics.portalTouches.get(data.id) ?? -1000;
            if (Math.abs(physics.x - previousX) < 0.02 || performance.now() - lastTouch < 350) {
                continue;
            }

            physics.portalTouches.set(data.id, performance.now());
            fx.applyPortal(data, mesh.position);
        } else if (data.type === 'Coin') {
            if (!physics.collectedCoins.has(data.id)) {
                physics.collectedCoins.add(data.id);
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

/**
 * @param {GameRace} race
 * @param {CompletionFx} fx
 * @param {number} levelLength
 */
export function checkCompletion(race, fx, levelLength) {
    if (race.physics.x < levelLength) {
        return;
    }

    race.progress = 100;
    completeRace(race);
    fx.setMessage('Arrivée franchie ! Niveau terminé');
    fx.playSound('win');
    fx.stopMusic();
    fx.spawnFinishCelebration();
    fx.broadcastLocalPresence(true);
    fx.submitScore();
    fx.sendState();
}
