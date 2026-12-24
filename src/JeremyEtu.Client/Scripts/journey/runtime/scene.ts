// The scene of a level, until its first image. In pieces, between which the page answers and draws: all in one go, it
// would freeze.
import { nextFrame } from '../../shared/next-frame.ts';
import { frameLevelPreview } from './camera.ts';
import { applyCosmetics } from './cosmetics.ts';
import { createFeedback } from './feedback.ts';
import { disposeGhost, prepareGhostWarmup } from './ghost.ts';
import { clearRemotes } from './network.ts';
import { compileScene } from './render.ts';
import { resetPlayer } from './simulation.ts';
import type { JourneyLevel, JourneyState } from './state.ts';
import { createWildlife, disposeWildlife } from './wildlife.ts';
import { clearScene, createLevelScene } from './world.ts';

export function leaveScene(state: JourneyState) {
    clearRemotes(state);
    disposeGhost(state);
    disposeWildlife(state);
    clearScene(state);
}

/** The build stops at its next piece once the level is no longer wanted. */
export function buildScene(state: JourneyState, level: JourneyLevel, wanted: () => boolean) {
    const building = build(state, level, wanted);
    // The next scene waits for the end of this one, not for its failure, which belongs to the caller.
    const ended = building
        .catch(() => {})
        .then(() => {
            if (state.building === ended) state.building = null;
        });
    state.building = ended;
    return building;
}

async function build(state: JourneyState, level: JourneyLevel, wanted: () => boolean) {
    const pieces = [
        () => createLevelScene(state, level),
        () => {
            createWildlife(state);
            applyCosmetics(state);
            createFeedback(state, level);
            prepareGhostWarmup(state);
        },
        () => {
            resetPlayer(state);
            frameLevelPreview(state);
        },
    ];
    for (const piece of pieces) {
        await nextFrame();
        if (!wanted()) return;
        piece();
    }
    await nextFrame();
    if (wanted()) await compileScene(state);
}
