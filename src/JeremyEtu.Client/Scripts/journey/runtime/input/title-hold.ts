// « Maintenir pour partir » : on the title screen, the gesture of the first jump starts the run. What was held does not
// jump, as `press` refuses until the run is on. The script has the whole gesture: its feedback does not wait for the page.
import { isPanelOpen } from '../../../shared/panels.ts';
import type { InputOwner } from '../input.ts';
import type { JourneyState } from '../state.ts';

export interface TitleHold {
    readonly owner: InputOwner;
    readonly x: number;
    readonly y: number;
    readonly timer: ReturnType<typeof setTimeout>;
}

export const TITLE_HOLD_MS = 600;
/** In pixels. Further than that, the finger scrolls. */
const SLOP = 12;

/** `.journey`: the page writes there which screen it shows, and the stylesheet reads there how far the hold is. */
const pageOf = (state: JourneyState) => state.stage?.parentElement;

function canStart(state: JourneyState) {
    const { screen, busy } = pageOf(state)?.dataset ?? {};
    return screen === 'title' && busy !== 'true' && !state.playing && !isPanelOpen();
}

/** Returns whether it has begun: one at a time. */
export function beginTitleHold(state: JourneyState, owner: InputOwner, x = 0, y = 0) {
    const page = pageOf(state);
    if (!page || state.titleHold || !canStart(state)) return false;
    const timer = setTimeout(() => {
        if (!canStart(state)) {
            endTitleHold(state);
            return;
        }
        page.dataset['hold'] = 'done';
        state.dotnet?.invokeMethodAsync('OnTitleHold').catch(() => {});
    }, TITLE_HOLD_MS);
    state.titleHold = { owner, x, y, timer };
    page.dataset['hold'] = 'on';
    return true;
}

export function moveTitleHold(state: JourneyState, owner: InputOwner, x: number, y: number) {
    const hold = state.titleHold;
    if (hold?.owner === owner && Math.hypot(x - hold.x, y - hold.y) > SLOP) endTitleHold(state);
}

/** For one owner, when it lets go, or for all. Before its time, nothing starts. */
export function endTitleHold(state: JourneyState, owner?: InputOwner) {
    const hold = state.titleHold;
    if (!hold || (owner !== undefined && hold.owner !== owner)) return;
    clearTimeout(hold.timer);
    state.titleHold = null;
    delete pageOf(state)?.dataset['hold'];
}
