import { paceFrame } from '../../../shared/FramePacer.ts';
import { blendPose, captureBeforeStep, restorePose } from '../../../shared/Interpolation.ts';
import { syncAdjust } from '../Sync.ts';
import { FIXED_STEP, enterCourse, stepSimulation } from '../Simulation.ts';
import { blocked } from './context.ts';
import type { GameContext, HubPortal, PendingKey } from './context.ts';
import { gamepad } from './gamepad.ts';
import { pulseBeat, updateHud } from './hud.ts';
import { enter } from './level.ts';
import { eventFeedback } from './feedback.ts';

function advanceTransition(g: GameContext, transition: NonNullable<GameContext['transition']>, delta: number) {
    transition.elapsed += delta;
    // The next theme's pictures start downloading during the fade; the level opens once everything is ready.
    const hubPortals: HubPortal[] = g.state.level.portals;
    const upcoming = hubPortals.find((item) => item.id === transition.id)?.theme;
    if (upcoming) void g.view?.prepare(upcoming);
    if (transition.elapsed >= 0.42) void enter(g, enterCourse(g.state, transition.id), { overlay: 'transition' });
}

function advanceSimulation(g: GameContext, delta: number) {
    gamepad(g);
    const held = g.input.sample();
    // The audio clock is the master in a musical level: absorb small drift, move the music on a big one.
    if (g.state.level.autoRun && g.sound && g.music.snapshot().playing) {
        const fix = syncAdjust(g.music.time() - g.state.time);
        if (fix.seek) g.music.seek(g.state.time);
        else g.accumulator += fix.nudge;
    }
    if (held.downHeld && !g.downWasHeld) g.pending.downPressed = true;
    g.downWasHeld = held.downHeld;
    g.accumulator += delta;
    while (g.accumulator >= FIXED_STEP && !blocked(g) && !g.transition) {
        captureBeforeStep(g.interpolation, g.state.player);
        stepSimulation(g.state, { ...held, ...g.pending });
        for (const name of Object.keys(g.pending) as PendingKey[]) g.pending[name] = false;
        for (const event of g.state.events) eventFeedback(g, event);
        g.accumulator -= FIXED_STEP;
        if (g.state.level.revision !== g.lastRevision) {
            g.view?.load(g.state.level, true);
            g.lastRevision = g.state.level.revision;
        }
    }
}

function schedule(g: GameContext) {
    g.frame = requestAnimationFrame((time) => tick(g, time));
}

function tick(g: GameContext, time: number) {
    g.frame = null;
    if (g.disposed) return;
    const delta = g.previousTime ? Math.min(0.12, paceFrame(g.pacer, (time - g.previousTime) / 1000)) : 0;
    g.previousTime = time;
    if (!blocked(g)) {
        if (g.transition) advanceTransition(g, g.transition, delta);
        else advanceSimulation(g, delta);
    }
    pulseBeat(g);
    // The hero is drawn between the last two fixed steps so 144/240 Hz displays move evenly.
    const blended = !g.transition && blendPose(g.interpolation, g.state.player, g.accumulator / FIXED_STEP);
    try {
        g.view?.render(g.state, blocked(g) ? 0 : delta);
    } finally {
        if (blended) restorePose(g.interpolation, g.state.player);
    }
    if (time - g.lastHud > 180) {
        g.lastHud = time;
        updateHud(g);
    }
    if (!document.hidden) schedule(g);
}

export function startFrames(g: GameContext) {
    if (g.frame === null && !g.disposed && !document.hidden) {
        g.previousTime = 0;
        schedule(g);
    }
}
