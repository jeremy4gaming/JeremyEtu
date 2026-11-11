import type { Object3D, Vector3 } from 'three/webgpu';
import { completeRace } from './race-transitions.ts';
import { WORLD } from './config.ts';
import { intersects, isBigCoin, readPayloadNumber, type Bounds } from './util.ts';
import type { RaceState } from './race-phase.ts';

export interface Physics {
    x: number;
    y: number;
    width: number;
    height: number;
    velocityY: number;
    gravityDirection: number;
    grounded: boolean;
    usedPads: Set<string>;
    usedRings: Set<string>;
    collectedCoins: Set<string>;
    portalTouches: Map<string, number>;
}

export interface ObjectData {
    id: string;
    type: string;
    color?: string;
    solid?: boolean;
    payload?: string | null;
}

export interface LevelObject {
    data: ObjectData;
    bounds: Bounds;
    mesh: Object3D;
}

export type GameRace = RaceState & { physics: Physics; input: { jumpConsumed: boolean }; progress: number };

export interface CollisionFx {
    killPlayer: (reason: string) => void;
    triggerHeldJumpIfReady: () => void;
}

export interface TriggerFx {
    playSound: (name: string) => void;
    spawnPulse: (position: Vector3, color: string) => void;
    applyPortal: (data: ObjectData, position: Vector3) => void;
    collectBigCoin: (data: ObjectData) => void;
    sendState: () => void;
}

export interface CompletionFx {
    setMessage: (message: string) => void;
    playSound: (name: string) => void;
    stopMusic: () => void;
    spawnFinishCelebration: () => void;
    broadcastLocalPresence: (force: boolean) => void;
    submitScore: () => void;
    sendState: () => void;
}

interface BlockContact {
    race: GameRace;
    playerBounds: Bounds;
    bounds: Bounds;
    previousBottom: number;
    previousTop: number;
}

function getPlayerBounds(physics: Physics): Bounds {
    return {
        left: physics.x - physics.width / 2,
        right: physics.x + physics.width / 2,
        bottom: physics.y - physics.height / 2,
        top: physics.y + physics.height / 2,
    };
}

export function applyCollisions(
    race: GameRace,
    objects: LevelObject[],
    fx: CollisionFx,
    previousBottom: number,
    previousTop: number
) {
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

        const survived = resolveSolidBlock({ race, playerBounds, bounds, previousBottom, previousTop }, fx);
        if (!survived) {
            return;
        }
    }
}

// Renvoie false quand le joueur écrasé est tué ; le reste de la liste n'est alors plus résolu.
function resolveSolidBlock(
    { race, playerBounds, bounds, previousBottom, previousTop }: BlockContact,
    fx: CollisionFx
): boolean {
    const physics = race.physics;
    const gravityDirection = physics.gravityDirection;
    const overlapX = Math.min(playerBounds.right, bounds.right) - Math.max(playerBounds.left, bounds.left);
    const overlapY = Math.min(playerBounds.top, bounds.top) - Math.max(playerBounds.bottom, bounds.bottom);

    if (overlapX <= 0 || overlapY <= 0) {
        return true;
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
        return false;
    }
    return true;
}

export function applyTriggers(race: GameRace, objects: LevelObject[], fx: TriggerFx, previousX: number) {
    const physics = race.physics;
    const playerBounds = getPlayerBounds(physics);
    for (const object of objects) {
        const { data, bounds, mesh } = object;
        if (!intersects(playerBounds, bounds)) {
            continue;
        }

        switch (data.type) {
            case 'Pad':
                triggerPad(physics, data, mesh, fx);
                break;
            case 'Ring':
                triggerRing(physics, data, mesh, fx);
                break;
            case 'Portal':
                triggerPortal(physics, data, mesh, fx, previousX);
                break;
            case 'Coin':
                triggerCoin(physics, data, mesh, fx);
                break;
        }
    }
}

function triggerPad(physics: Physics, data: ObjectData, mesh: Object3D, fx: TriggerFx) {
    if (physics.usedPads.has(data.id)) {
        return;
    }

    const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 3);
    physics.velocityY = boost * physics.gravityDirection;
    physics.usedPads.add(data.id);
    fx.playSound('pad');
    fx.spawnPulse(mesh.position, data.color || '#22c55e');
}

function triggerRing(physics: Physics, data: ObjectData, mesh: Object3D, fx: TriggerFx) {
    if (physics.usedRings.has(data.id)) {
        return;
    }

    const boost = readPayloadNumber(data.payload, 'boost', WORLD.baseJump + 2);
    physics.velocityY = boost * physics.gravityDirection;
    physics.usedRings.add(data.id);
    fx.playSound('ring');
    fx.spawnPulse(mesh.position, data.color || '#fde047');
}

function triggerPortal(physics: Physics, data: ObjectData, mesh: Object3D, fx: TriggerFx, previousX: number) {
    const lastTouch = physics.portalTouches.get(data.id) ?? -1000;
    if (Math.abs(physics.x - previousX) < 0.02 || performance.now() - lastTouch < 350) {
        return;
    }

    physics.portalTouches.set(data.id, performance.now());
    fx.applyPortal(data, mesh.position);
}

function triggerCoin(physics: Physics, data: ObjectData, mesh: Object3D, fx: TriggerFx) {
    if (physics.collectedCoins.has(data.id)) {
        return;
    }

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

export function checkCompletion(race: GameRace, fx: CompletionFx, levelLength: number) {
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
