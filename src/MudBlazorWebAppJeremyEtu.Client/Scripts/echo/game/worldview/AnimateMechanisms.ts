import type { SimState } from '../Simulation.ts';
import type { World } from './Build.ts';

export function animateCheckpoints(world: World, state: SimState) {
    for (const item of world.checkpointFlags)
        item.flag.material.color.set(item.checkpoint.x <= state.checkpoint.x ? '#f9df9c' : '#93b58a');
}

export function animateLanterns(world: World) {
    for (const item of world.lanterns ?? []) {
        item.lit.visible = !!item.sw.on;
        item.unlit.visible = !item.sw.on;
    }
}

export function animateGates(world: World, state: SimState, reduced: boolean) {
    for (const item of world.gateWalls ?? []) {
        item.group.visible = !item.gate.open;
        if (!item.gate.open && !reduced)
            item.rune.material.opacity = 0.6 + Math.sin(state.time * 5 + item.gate.x) * 0.25;
    }
}

export function animateChaseWall(world: World, state: SimState, dt: number, reduced: boolean) {
    if (!world.chaseWall) return;
    const wall = world.chaseWall;
    // Le visuel du danger qui monte (axis 'y') reste à faire : il n'y a pas encore de mur horizontal.
    wall.group.visible = !!state.chase && state.chase.axis !== 'y';
    if (!state.chase) return;
    wall.group.position.x = state.chase.x;
    wall.group.position.y += (state.player.y - wall.group.position.y) * Math.min(1, dt * 3);
    if (reduced) return;
    wall.glow.material.opacity = 0.25 + Math.sin(state.time * 9) * 0.1;
    wall.haze.material.opacity = 0.8 + Math.sin(state.time * 5) * 0.2;
    for (const item of wall.spikes) item.spike.position.y = item.base + Math.sin(state.time * 3 + item.row) * 0.08;
}

export function animateJets(world: World, state: SimState, reduced: boolean) {
    for (const item of world.jets ?? []) {
        const period = item.jet.on + item.jet.off;
        const phase = (state.time + (item.jet.phase ?? 0)) % period;
        const on = phase < item.jet.on;
        // A pilot flicker in the last moments warns before the jet fires.
        const warn = !on && phase > period - 0.35;
        const breathe = reduced ? 1 : 1 + Math.sin(state.time * (on ? 31 : 9) + item.hazard.x) * (on ? 0.12 : 0.3);
        const size = on ? 1 : warn ? 0.25 : 0.001;
        item.outer.scale.set(1, Math.max(0.001, size * breathe), 1);
        item.inner.scale.set(1, Math.max(0.001, size * (2 - breathe) * 0.9), 1);
        item.outer.visible = item.inner.visible = on || warn;
    }
}

// The marks of a runnable wall breathe in turn, so the eye climbs with them.
export function animateClimbMarks(world: World, state: SimState, reduced: boolean) {
    for (const mark of world.climbMarks ?? []) {
        const seed = Number(mark.userData['seed'] ?? 0);
        const pulse = reduced ? 1 : 1 + Math.sin(state.time * 3 - seed * 1.3) * 0.12;
        mark.scale.setScalar(pulse);
    }
}
