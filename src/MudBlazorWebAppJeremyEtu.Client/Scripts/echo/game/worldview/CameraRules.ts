import type { Level, SimState } from '../Simulation.ts';

// Règles de cadrage, pures : elles ne touchent ni Three.js ni le DOM, donc elles se testent sous Node.
// Un niveau écrit des zones (`level.cameras`) ; le moteur y ajoute quelques cadrages automatiques
// (boss, poursuite, longue chute). `cameraGoal` rend ce que la caméra doit viser à cet instant.
export interface CameraGoal {
    zoom: number;
    lift: number;
    lead: number;
    lockY?: number;
    focusX?: number;
    blend: number;
}

export const CAMERA = Object.freeze({
    lead: 0.19,
    blend: 0.8,
    bossZoom: 1.25,
    chaseZoom: 1.2,
    chaseLead: 0.1,
    fallSpeed: 8,
    fallAfter: 0.3,
    fallLift: -2,
    bossRange: 26,
});

export function zoneAt(level: Level, x: number) {
    return (level.cameras ?? []).find((zone) => x >= zone.from && x < zone.to);
}

// Cadrages automatiques : un boss proche, une poursuite, une longue chute.
function autoFraming(goal: CameraGoal, state: SimState, fallTime: number, locked: boolean) {
    const player = state.player;
    const boss = state.boss;
    if (boss && boss.alive && Math.abs(boss.x - player.x) < CAMERA.bossRange) {
        goal.zoom = Math.max(goal.zoom, CAMERA.bossZoom);
        goal.focusX = (player.x + boss.x) / 2;
    } else if (state.chase) {
        goal.zoom = Math.max(goal.zoom, CAMERA.chaseZoom);
        goal.lead = Math.min(goal.lead, CAMERA.chaseLead);
    }
    if (fallTime > CAMERA.fallAfter && !locked) goal.lift += CAMERA.fallLift;
}

export function cameraGoal(state: SimState, fallTime = 0): CameraGoal {
    const zone = zoneAt(state.level, state.player.x);
    const goal: CameraGoal = {
        zoom: zone?.zoom ?? 1,
        lift: zone?.lift ?? 0,
        lead: zone?.lead ?? CAMERA.lead,
        blend: zone?.blend ?? CAMERA.blend,
    };
    if (zone?.lockY !== undefined) goal.lockY = zone.lockY;
    autoFraming(goal, state, fallTime, zone?.lockY !== undefined);
    return goal;
}

// Le zoom suit son but avec un fondu exponentiel ; en mouvement réduit il saute directement.
export function easeZoom(current: number, target: number, blend: number, dt: number, reduced: boolean) {
    if (reduced) return target;
    return current + (target - current) * (1 - Math.exp(-dt / Math.max(0.05, blend)));
}
