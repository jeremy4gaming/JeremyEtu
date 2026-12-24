// The three challenges of a run of Libre.
import { levelForXp } from '../../meta/catalog.ts';
import {
    challengeBonus,
    challengeTick,
    drawChallenges,
    openChallenges,
    setBonus,
    type Challenge,
} from '../../meta/challenges.ts';
import { playSfx } from '../audio.ts';
import { announce } from '../feedback.ts';
import type { JourneyState } from '../state.ts';
import { emit } from './events.ts';

/** They follow the level of the player and the terrain: the same one gives them again. */
export function drawRunChallenges(state: JourneyState) {
    if (state.mode !== 'libre') return;
    const level = levelForXp(state.metaBridge?.save.profile.xp ?? 0);
    state.challenges = openChallenges(
        drawChallenges(state.runSeed, { level, difficulty: state.level?.difficulty ?? 1 })
    );
}

export function completeChallenges(state: JourneyState, done: readonly Challenge[]) {
    const { challenges } = state;
    const [first] = done;
    if (!challenges || !first) return;
    const all = challenges.every((challenge) => challenge.done);
    const bonus = done.reduce((sum, challenge) => sum + challengeBonus(challenge), all ? setBonus(challenges) : 0);
    state.score += bonus;
    const what = done.length > 1 ? `DÉFIS RÉUSSIS ×${done.length}` : `DÉFI RÉUSSI · ${first.def.label.toUpperCase()}`;
    state.challengeNotice = `${what}${all ? ' · TOUS LES DÉFIS' : ''} · +${bonus}`;
    playSfx(state, 'milestone');
    state.lastHud = 0;
    for (const { def } of done) emit(state, { type: 'challenge:complete', challengeId: def.id });
}

/** Once a step, after the landing: its own notice comes first. */
export function tickChallenges(state: JourneyState) {
    if (!state.challenges) return;
    const { runSeconds: time, speed, score, runStats, x, fallX } = state;
    completeChallenges(
        state,
        challengeTick(state.challenges, { time, speed, score, perfects: runStats.perfects, clean: x - fallX })
    );
    if (state.challengeNotice === null) return;
    announce(state, state.challengeNotice, 2, true);
    state.challengeNotice = null;
}
