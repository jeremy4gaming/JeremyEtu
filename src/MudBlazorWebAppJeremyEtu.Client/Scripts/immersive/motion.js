// @ts-check
// Mouvement de caméra et rotation du joueur. Formules pures : l'état est passé en paramètres.

import * as THREE from 'three';
import { WORLD } from './config.js';

/**
 * @param {{ x: number, y: number, gravityDirection: number }} physics
 * @param {{ playerLead: number, verticalBias: number }} viewport
 */
export function cameraTarget(physics, viewport) {
    return {
        x: physics.x + viewport.playerLead,
        y: physics.y + WORLD.cameraHeight * viewport.verticalBias * physics.gravityDirection
    };
}

/**
 * @param {number} current
 * @param {number} target
 * @param {number} delta
 */
export function smoothCameraAxis(current, target, delta) {
    return THREE.MathUtils.lerp(current, target, 1 - Math.pow(0.001, delta));
}

/**
 * @param {number} rotation
 * @param {{ runStarted: boolean, alive: boolean, grounded: boolean }} flags
 * @param {number} delta
 */
export function nextPlayerRotation(rotation, { runStarted, alive, grounded }, delta) {
    if (!runStarted || !alive) {
        return 0;
    }
    if (!grounded) {
        return rotation + delta * 7.2;
    }

    const quarterTurn = Math.PI / 2;
    const snappedRotation = Math.round(rotation / quarterTurn) * quarterTurn;
    const eased = THREE.MathUtils.lerp(rotation, snappedRotation, Math.min(1, delta * 18));
    return Math.abs(eased - snappedRotation) < 0.01 ? snappedRotation : eased;
}
