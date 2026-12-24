// What the HUD shows of a run, piece by piece. Computed from the state: nothing is written here, and there is no DOM.
import type { Flow } from '../../flow-mode.ts';
import { formatProgress } from '../../meta/challenges.ts';
import type { RunMode } from '../../run-mode.ts';
import type { Storm } from '../../storm.ts';
import { required } from '../../../shared/required.ts';
import type { Run } from '../simulation.ts';

/** « DOUBLE SALTO ARRIÈRE SAISI » → « Double salto arrière saisi ». */
export function sentenceCase(text: string) {
    const lower = text.toLocaleLowerCase('fr-FR');
    return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1);
}

const LEVELS = ['', 'I', 'II', 'III'];

/** The gauge, which counts down once Flow is on. Voyage shows no number, Zen nothing at all. */
export function flowView(flow: Flow, mode: RunMode) {
    const { active, level, gauge } = flow;
    return {
        on: flow.enabled,
        active,
        level,
        bar: gauge,
        label: active ? `Flow ${LEVELS[level]}` : 'Flow',
        time: active && mode === 'libre' ? `${Math.ceil(flow.timeLeft)} s` : '',
        /** The next trick starts Flow. */
        ready: flow.enabled && !active && gauge >= 0.8,
    };
}

// Each state has its word and its number of pips: the colour never says it alone.
export const STORM_LABELS = ['Tempête', 'Tempête proche', 'Elle gagne !', 'Dernière chance'];
export const STORM_RISE_LABEL = 'La tempête se lève';
export const STORM_RISE_S = 2.6;

/** The meter comes with the chase, once the storm has formed. */
export function stormView(storm: Storm, seconds: number) {
    const on = storm.enabled && storm.active;
    const warn = storm.lastChance ? 3 : storm.warn;
    const rising = on && warn === 0 && seconds < storm.params.grace + STORM_RISE_S;
    return {
        on,
        warn,
        rising,
        danger: storm.danger,
        gap: Math.round(storm.gap),
        label: rising ? STORM_RISE_LABEL : required(STORM_LABELS[warn], 'storm label'),
    };
}

const ROUTE_HINTS = {
    before: {
        libre: 'Rampe = haut, rapide, à trous · saute avant = bas, sûr',
        quiet: 'Rampe = passage haut · saute avant = passage bas',
        short: 'Rampe = haut · saute avant = bas',
    },
    high: {
        libre: 'Passage haut · gare aux trous',
        quiet: 'Passage haut',
        short: 'Passage haut · gare aux trous',
    },
    low: {
        libre: 'Passage bas · gagne de la vitesse',
        quiet: 'Passage bas',
        short: 'Passage bas · accélère',
    },
};

/** Without challenges (`quiet`), the hint only names the routes. In portrait, one line of about 34 characters fits. */
export function routeHintText(phase: keyof typeof ROUTE_HINTS, quiet: boolean, portrait: boolean) {
    const hint = ROUTE_HINTS[phase];
    if (quiet) return portrait && phase === 'before' ? hint.short : hint.quiet;
    return portrait ? hint.short : hint.libre;
}

const CALLOUT_S = 1.6;
const BADGE_S = 0.9;
const CLOSE_CALL = 'AU RAS !';

// « SALTO · +1300 ×3 » after « SALTO » → « +1300 ×3 ».
const after = (notice: string, start: string) => notice.slice(start.length).replace(/^\s*·\s*/, '');

/** The trick just landed: its name, its points, its tags. When the notice repeats it, that notice is only spoken. */
export function calloutView(
    { text, t, points }: Run['trickCallout'],
    seconds: number,
    notice: string | null,
    quiet: boolean
) {
    const repeated = text !== null && notice !== null && notice.startsWith(text);
    if (text === null || (!repeated && seconds - t >= CALLOUT_S)) return null;
    const [name = '', ...tags] = text.split(' · ');
    return {
        repeated,
        key: t,
        name: sentenceCase(name),
        points: repeated ? after(notice, text) : !quiet && points > 0 ? `+${points}` : '',
        tags: tags.slice(0, 3),
    };
}

/** « Parfait » after a perfect launch, or « Au ras ! » after a close call, which wins and takes the place of its notice. */
export function badgeView(launch: Run['lastLaunch'], seconds: number, notice: string | null, noticeUntil: number) {
    if (notice?.startsWith(CLOSE_CALL))
        return { kind: 'close', text: 'Au ras !', detail: after(notice, CLOSE_CALL), key: `c${noticeUntil}` };
    if (!launch.perfect || seconds - launch.t >= BADGE_S) return null;
    return { kind: 'perfect', text: 'Parfait', detail: '', key: `p${launch.t}` };
}

const MASTERY = ['Une figure propre', 'Figure sur la voie haute', 'Deux éclats hauts'];

/** The challenges drawn for a run of Libre, or the three goals of the Voyage, always the same. */
export function challengeRows({
    challenges,
    mastery,
    highPickups,
}: Pick<Run, 'challenges' | 'mastery' | 'highPickups'>) {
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
