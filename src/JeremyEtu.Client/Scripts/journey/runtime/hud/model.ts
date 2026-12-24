// All the HUD shows at one moment of a run. Asked for about five times a second, and written only where it changed.
import { comboActive, comboMultiplier, COMBO_GRACE } from '../../combo.ts';
import { challengeText } from '../../meta/challenges.ts';
import { forkAt } from '../../world-sequence.ts';
import { ridersOnTheWay } from '../network.ts';
import type { Run } from '../simulation.ts';
import type { JourneyState } from '../state.ts';
import { course } from '../track.ts';
import { hazardView } from './hazard.ts';
import { badgeView, calloutView, challengeRows, flowView, routeHintText, stormView } from './views.ts';
import { voyageChapter } from './voyage.ts';

export type HudModel = ReturnType<typeof hudModel>;

export function hudModel(state: JourneyState, now: number) {
    const quiet = state.mode !== 'libre';
    const place = voyageChapter(state);
    const notice = noticeOf(state, now);
    const callout = calloutView(state.trickCallout, state.runSeconds, notice, quiet);
    const badge = badgeView(state.lastLaunch, state.runSeconds, notice, state.noticeUntil);
    return {
        biome: place ? `${place.chapter.numeral} · ${place.chapter.title}` : (state.level?.biome ?? ''),
        distance: Math.floor(state.x),
        coins: state.coins,
        score: state.score,
        speed: Math.round(state.speed),
        online: ridersOnTheWay(state),
        /** The way to the end of the chapter, or to the next 500 m. */
        milestone: place?.progress ?? (state.x % 500) / 500,
        challenges: challengeRows(state),
        challengeText: state.challenges ? challengeText(state.challenges) : masteryText(state),
        combo: comboView(state),
        notice,
        noticeUntil: state.noticeUntil,
        noticePriority: state.noticePriority,
        /** The callout or the badge already says it. */
        noticeHidden: callout?.repeated === true || badge?.kind === 'close',
        routeHint: routeHint(state),
        showControls: state.x < 200,
        flow: flowView(state.flow, state.mode),
        storm: stormView(state.storm, state.runSeconds),
        callout,
        badge,
        hazard: hazardView(state),
        air: !state.grounded && !state.rail,
    };
}

// In Voyage, the story shows these two itself.
const STORY_NOTICE = /^(SOUVENIR RETROUVÉ|CHAPITRE ACCOMPLI)/;

function noticeOf(state: JourneyState, now: number) {
    if (state.notice === null || now >= state.noticeUntil) return null;
    return state.mode === 'voyage' && STORY_NOTICE.test(state.notice) ? null : state.notice;
}

/** The chain under way, at stake until it is banked: none once the run is over. */
export function comboView({ combo, finished }: JourneyState) {
    if (finished || !comboActive(combo)) return { multiplier: 0, points: 0, grace: 0 };
    return {
        multiplier: comboMultiplier(combo),
        points: combo.pending,
        grace: Math.max(0, Math.min(1, combo.grace / COMBO_GRACE)),
    };
}

/** Out of the three challenges of Libre, or of the three goals of the Voyage. */
export const goalsDone = ({ challenges, mastery }: Run) =>
    challenges
        ? challenges.filter((challenge) => challenge.done).length
        : [1, 2, 4].filter((goal) => mastery & goal).length;

function masteryText(run: Run) {
    const { mastery, highPickups } = run;
    const next =
        (mastery & 1) === 0
            ? 'une figure propre'
            : (mastery & 2) === 0
              ? 'figure sur la voie haute'
              : (mastery & 4) === 0
                ? `éclats hauts ${highPickups}/2`
                : 'tous réussis';
    return `Défis ${goalsDone(run)}/3 · ${next}`;
}

// From a little before the fork of the act, when there is one, to its end.
function routeHint(state: JourneyState) {
    const fork = forkAt(course(state), state.x);
    if (!fork || state.x < fork.start - 32 || state.x >= fork.end) return null;
    const phase = state.x < fork.start ? 'before' : state.route === 'skyway' ? 'high' : 'low';
    return routeHintText(phase, state.mode !== 'libre', state.cameraFrame?.layout === 'portrait');
}
