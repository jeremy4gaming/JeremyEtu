import { announce } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import { challengeText, challengeTick, createChallengeRun, drawChallenges } from '../../meta/Challenges.ts';
import type { ChallengeSample } from '../../meta/Challenges.ts';
import type { SimState } from './types.ts';

// --- Flow V4: run challenges (Libre) ---
export function resetChallenges(state: SimState) {
    state.challengeSetPaid = false;
    state.challengeNotice = null;
    if (state.mode !== 'libre') {
        state.challengeRun = null;
        state.challenges = null;
        state.challengeText = null;
        state.challengeVersion = -1;
        return;
    }
    const model = state.metaBridge?.model;
    const defs = drawChallenges(state.runSeed ?? 0, {
        level: model?.save?.profile?.level ?? 1,
        difficulty: (state.baseLevel ?? state.level)?.difficulty ?? 1,
        features: model?.features ?? null,
    });
    state.challengeRun = createChallengeRun(defs, { startX: state.x });
    state.challenges = state.challengeRun.items;
    state.challengeText = challengeText(state.challengeRun);
    state.challengeVersion = state.challengeRun.version;
}

// Completed slots (bitmask): bonus, legacy bit, deferred mastery:complete, one notice.
export function challengeDone(state: SimState, mask: number) {
    const run = state.challengeRun;
    if (!run) return;
    let bonus = 0,
        label = '',
        count = 0;
    for (let i = 0; i < run.items.length; i++) {
        if (!(mask & (1 << i))) continue;
        const item = run.items[i];
        state.mastery |= 1 << i;
        bonus += item.bonus;
        label = item.label;
        count++;
        state.pendingMastery?.push(1 << i, item.bonus);
    }
    if (run.allDone && !state.challengeSetPaid) {
        state.challengeSetPaid = true;
        bonus += run.setBonus;
    }
    state.score += bonus;
    const head = count > 1 ? `DÉFIS RÉUSSIS ×${count}` : `DÉFI RÉUSSI · ${label.toUpperCase()}`;
    // Announced by the step's tick, after this step's landing result (never cut by it).
    state.challengeNotice = `${head}${run.allDone ? ' · TOUS LES DÉFIS' : ''} · +${bonus}`;
    playSfx(state, 'milestone');
    syncChallengeText(state);
    state.lastHud = 0;
}

function syncChallengeText(state: SimState) {
    const run = state.challengeRun;
    if (!run) return;
    if (run.version === state.challengeVersion) return;
    state.challengeVersion = run.version;
    state.challengeText = challengeText(run);
}

export function tickChallenges(state: SimState) {
    const done = challengeTick(state.challengeRun, state as ChallengeSample);
    if (done) challengeDone(state, done);
    else syncChallengeText(state);
    if (state.challengeNotice) {
        announce(state, state.challengeNotice, 2, true);
        state.challengeNotice = null;
    }
}
