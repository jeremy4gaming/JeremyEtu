import { isZen } from './common.ts';
import { emit } from './events.ts';
import type { SimState } from './types.ts';

export function completeMastery(state: SimState, flag: number, bonus: number) {
    // Flow V4: in Libre the run challenges own the three bits.
    if (isZen(state) || state.challengeRun || state.mastery & flag) return 0;
    state.mastery |= flag;
    state.score += bonus;
    // Emitted after the step's pickups (STEP_ORDER).
    state.pendingMastery?.push(flag, bonus);
    return bonus;
}

export function flushMastery(state: SimState) {
    const pending = state.pendingMastery;
    if (!pending?.length) return;
    for (let i = 0; i < pending.length; i += 2) {
        const payload: Record<string, unknown> = { flag: pending[i], bonus: pending[i + 1] };
        // Flow V4: the challenge behind a Libre bit.
        const item = state.challengeRun?.items[31 - Math.clz32(pending[i])];
        if (item) payload.challengeId = item.id;
        emit(state, 'mastery:complete', payload);
    }
    pending.length = 0;
}
