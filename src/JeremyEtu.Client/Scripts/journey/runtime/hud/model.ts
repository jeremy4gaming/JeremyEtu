// All the HUD shows at one moment of a run. Asked for about five times a second, and written only where it changed.
import type { JourneyState } from '../state.ts';
import { hazardView } from './hazard.ts';
import type { StoryItem } from './story.ts';
import { comboView, flowView, goalRows, trickView } from './views.ts';
import { wayView } from './way.ts';

export type HudModel = ReturnType<typeof hudModel>;

/** Of a run of Libre, where its challenges are shown. The pause has them too, with how far each one is. */
const GOALS_S = 7;

/** `told`: what the story says at this moment. */
export function hudModel(state: JourneyState, told: StoryItem | null, now: number) {
    const libre = state.mode === 'libre';
    const notice = now < state.noticeUntil ? state.notice : null;
    const trick = trickView(state, notice);
    return {
        tally: tallyView(state),
        flow: flowView(state.flow, state.mode),
        combo: libre ? comboView(state) : null,
        way: wayView(state),
        message: told ? storyMessage(told) : noticeMessage(state, notice, trick?.told === true),
        trick,
        goals: libre && state.runSeconds < GOALS_S ? goalRows(state).map(({ label }) => label) : [],
        hazard: hazardView(state),
        air: !state.grounded && !state.rail,
    };
}

/** The one number of a run: the score of Libre, the light gathered in the Voyage. Zen counts nothing. */
function tallyView({ mode, score, x, coins }: JourneyState) {
    if (mode === 'zen') return null;
    return mode === 'libre'
        ? { count: score, beside: `${Math.floor(x)} m` }
        : { count: coins, beside: coins > 1 ? 'éclats' : 'éclat' };
}

const storyMessage = (item: StoryItem) => ({ ...item, key: item, priority: 2, hidden: false });

/** `hidden`: the trick already shows it, and it is only read aloud. */
function noticeMessage({ noticeUntil, noticePriority }: JourneyState, notice: string | null, hidden: boolean) {
    if (notice === null) return null;
    return { kind: 'notice', lead: '', text: notice, key: noticeUntil, priority: noticePriority, hidden } as const;
}
