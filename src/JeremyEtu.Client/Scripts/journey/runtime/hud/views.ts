// What the HUD shows of a run, piece by piece. Computed from the state: nothing is written here, and there is no DOM.
import { comboActive, comboMultiplier, COMBO_GRACE } from '../../combo.ts';
import type { Flow } from '../../flow-mode.ts';
import { formatProgress } from '../../meta/challenges.ts';
import type { RunMode } from '../../run-mode.ts';
import type { Run } from '../simulation.ts';

const LEVELS = ['', 'I', 'II', 'III'];

/** The line under the score: it fills with good play, then counts down once Flow is on. The Voyage shows no number. */
export function flowView({ active, level, gauge, timeLeft }: Flow, mode: RunMode) {
    const seconds = mode === 'libre' ? ` · ${Math.ceil(timeLeft)} s` : '';
    return { active, level, share: gauge, label: active ? `Flow ${LEVELS[level]}${seconds}` : '' };
}

/** The chain under way, at stake until it is banked. Null when there is none, and once the run is over. */
export function comboView({ combo, finished }: Pick<Run, 'combo'> & { finished: boolean }) {
    if (finished || !comboActive(combo)) return null;
    return {
        multiplier: comboMultiplier(combo),
        points: combo.pending,
        grace: Math.max(0, Math.min(1, combo.grace / COMBO_GRACE)),
    };
}

const TRICK_S = 1.6;
const PERFECT_S = 0.9;
const CLOSE_CALL = 'Au ras !';

/**
 * What the rider has just done, one thing at a time: a close call, else the trick just landed, else a perfect launch.
 * `told`: the notice says the same, and leaves it to this one.
 */
export function trickView(
    {
        mode,
        trickCallout: { text, t, points },
        lastLaunch,
        runSeconds,
        noticeUntil,
    }: Pick<Run, 'trickCallout' | 'lastLaunch' | 'runSeconds' | 'noticeUntil'> & { mode: RunMode },
    notice: string | null
) {
    if (notice?.startsWith(CLOSE_CALL)) return { ...split(notice), told: true, key: `close ${noticeUntil}` };
    const told = text !== null && notice !== null && notice.startsWith(text);
    if (text !== null && (told || runSeconds - t < TRICK_S)) {
        const worth = mode === 'libre' && points > 0 ? ` · +${points}` : '';
        return { ...split(told ? notice : `${text}${worth}`), told, key: `trick ${t}` };
    }
    if (!lastLaunch.perfect || runSeconds - lastLaunch.t >= PERFECT_S) return null;
    return { name: 'Parfait', detail: '', told: false, key: `launch ${lastLaunch.t}` };
}

/** « Salto · variété · +250 ×2 » : what it is, then the rest. */
function split(text: string) {
    const [name = '', ...rest] = text.split(' · ');
    return { name, detail: rest.join(' · ') };
}

const MASTERY = ['Une figure propre', 'Une figure sur la voie haute', 'Deux éclats hauts'];

/** The challenges drawn for a run of Libre, or the three goals of the Voyage, always the same. */
export function goalRows({ challenges, mastery, highPickups }: Pick<Run, 'challenges' | 'mastery' | 'highPickups'>) {
    if (challenges)
        return challenges.map((challenge) => ({
            label: challenge.def.label,
            count: challenge.def.goal.target > 1 ? formatProgress(challenge) : '',
            done: challenge.done,
        }));
    return MASTERY.map((label, i) => {
        const done = (mastery & (1 << i)) !== 0;
        return { label, count: i === 2 && !done ? `${Math.min(2, highPickups)}/2` : '', done };
    });
}
