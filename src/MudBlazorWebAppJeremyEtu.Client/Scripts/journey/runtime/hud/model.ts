// Assemblage du modèle du HUD en partie (un objet réutilisé par run, voir hudModel).
import { comboActive, comboMultiplier, COMBO_GRACE } from '../../Combo.ts';
import { forkAt } from '../../WorldSequence.ts';
import { course } from '../Track.ts';
import { storyEnterChapter } from '../HudView.ts';
import {
    speedMs,
    flowView,
    stormView,
    calloutView,
    badgeView,
    challengeRows,
    challengesDone,
    hazardView,
    visibleAhead,
    routeHintText,
} from '../HudModel.ts';
import type { ChallengeInput, ChallengeRow } from '../HudModel.ts';
import type { JourneyState, RunMode } from '../State.ts';
import type { HudModelData, HudState } from './types.ts';
import { frameOf, runMode, savedMemories, voyageChapter } from './shared.ts';

// Bridge notices the story layer already shows in Voyage (memory cue, arrival line).
const STORY_NOTICE = /^(SOUVENIR RETROUVÉ|CHAPITRE ACCOMPLI)/;

function masteryText(state: JourneyState) {
    const done = (state.mastery & 1) + ((state.mastery >> 1) & 1) + ((state.mastery >> 2) & 1);
    const next =
        (state.mastery & 1) === 0
            ? 'une figure propre'
            : (state.mastery & 2) === 0
              ? 'figure sur la voie haute'
              : (state.mastery & 4) === 0
                ? `éclats hauts ${state.highPickups}/2`
                : 'tous réussis';
    return `Défis ${done}/3 · ${next}`;
}

// Same shape as masteryText (« Défis 1/3 · next »), from the challenge rows.
function challengeText(rows: ChallengeRow[]) {
    let total = 0,
        next: string | null = null;
    for (const row of rows) {
        if (!row.on) continue;
        total++;
        if (!row.done && next === null) next = row.count ? `${row.label} ${row.count}` : row.label;
    }
    return `Défis ${challengesDone(rows)}/${total} · ${next ?? 'tous réussis'}`;
}

export function routeHint(state: JourneyState, short = false): string | null {
    // Flow V2: the act's own fork (forks move per act; some acts have none).
    const fork = state.level ? forkAt(course(state), state.x) : null;
    if (!fork) return null;
    const x = state.x;
    // Flow V5 integration (TechnicalQa): Libre forks (V2) are upper = faster but
    // gapped deck, lower = safe line. V6: portrait uses the short wording
    // (HudModel.routeHintText / ROUTE_HINTS).
    const phase =
        x >= fork.start - 32 && x < fork.start
            ? 'before'
            : x >= fork.start && x < fork.end
              ? state.route === 'skyway'
                  ? 'high'
                  : 'low'
              : null;
    return routeHintText(phase, runMode(state) !== 'libre', short) ?? null;
}

// Reused model object: no per-update allocation besides changed strings.
export function hudModel(
    state: JourneyState,
    hud: HudState,
    level: NonNullable<JourneyState['level']>,
    now: number
): HudModelData {
    const model = (hud.model ??= {} as HudModelData);
    const comboLive = comboActive(state.combo) && !state.finished;
    model.biome = level.biome ?? '';
    model.distance = Math.floor(state.x);
    model.coins = state.coins;
    model.score = state.score;
    model.speed = speedMs(state.speed); // Flow V4: m/s, like the run challenges
    model.online = state.online;
    model.milestone = (state.x % 500) / 500;
    model.mastery = state.mastery;
    model.masteryText = masteryText(state);
    challengeModel(state, model);
    model.comboMultiplier = comboLive ? comboMultiplier(state.combo) : 0;
    model.comboPoints = comboLive ? state.combo.pending : 0;
    model.comboGrace = comboLive ? Math.max(0, Math.min(1, state.combo.grace / COMBO_GRACE)) : 0;
    // Best multiplier reached this run, for the results card (sampled at the
    // HUD cadence; a chain lasts longer than 210 ms, and the final bank is added).
    if (model.comboMultiplier > hud.bestCombo) hud.bestCombo = model.comboMultiplier;
    model.notice = now < state.noticeUntil ? state.notice : null;
    if (runMode(state) === 'voyage') voyageModel(state, hud, model);
    model.noticeUntil = state.noticeUntil;
    model.noticePriority = state.noticePriority;
    model.routeHint = routeHint(state, frameOf(state)?.layout === 'portrait');
    model.showControls = state.x < 200;
    presentationModel(state, level, model);
    legacyModel(state, model);
    return model;
}

// Flow V4 (ProgressionAgent) : trois lignes de défis (state.challenges si présent,
// sinon les trois défis de run) ; les points suivent les mêmes lignes.
function challengeModel(state: JourneyState, model: HudModelData) {
    model.challenges = challengeRows(
        state.challenges as ChallengeInput[] | null,
        state.mastery,
        state.highPickups,
        model.challenges
    );
    if (Array.isArray(state.challenges) && state.challenges.length) {
        model.masteryText =
            typeof state.challengeText === 'string' && state.challengeText
                ? state.challengeText
                : challengeText(model.challenges);
    }
}

// Voyage : l'étiquette du chapitre et le fil de destination remplacent la ligne de jalon de 500 m.
function voyageModel(state: JourneyState, hud: HudState, model: HudModelData) {
    const where = voyageChapter(state, (hud.voyage ??= { chapter: null, progress: 0 }));
    const chapter = where.chapter;
    if (chapter) model.biome = `${chapter.numeral} · ${chapter.title}`;
    model.milestone = where.progress;
    if (model.notice !== null && STORY_NOTICE.test(model.notice)) model.notice = null;
    if (chapter && hud.story.chapter === null) storyEnterChapter(hud.story, chapter, savedMemories(state), false);
}

// Flow V3 → V4 (UiAgent): Flow gauge (level, time left), storm meter (warn
// word + pips + metres), one trick callout (the duplicate notice is hidden),
// style badge (« Parfait » / « Au ras ! »), right-edge hazard telegraph.
function presentationModel(state: JourneyState, level: NonNullable<JourneyState['level']>, model: HudModelData) {
    const mode = runMode(state);
    model.flowV = flowView(state.flow, mode, model.flowV);
    model.stormV = stormView(state.storm, mode, model.stormV, state.runSeconds);
    const noticeOn = model.notice !== null;
    const quiet = mode !== 'libre';
    model.callout = calloutView(state.trickCallout, state.runSeconds, model.notice, noticeOn, quiet, model.callout);
    model.badge = badgeView(state.lastLaunch, state.runSeconds, model.notice, noticeOn, model.noticeUntil, model.badge);
    model.noticeHidden = model.callout.dup || model.badge.close;
    hazardModel(state, level, model, mode);
    model.air = !state.grounded && !state.rail;
}

function hazardModel(
    state: JourneyState,
    level: NonNullable<JourneyState['level']>,
    model: HudModelData,
    mode: RunMode
) {
    const frame = frameOf(state);
    const width = state.stage?.clientWidth ?? 0;
    const route = state.grounded ? state.route : (state.lastLandingRoute ?? state.route);
    model.hazard = hazardView(
        level ? course(state) : null,
        state.x,
        state.speed,
        visibleAhead(frame, width),
        route,
        mode,
        model.hazard
    );
    // Marker at rider height (a little above the board), clear of the header and the touch button.
    const height = state.stage?.clientHeight ?? 0;
    const riderY = frame?.riderScreen?.y ?? height * 0.6;
    const unit = frame?.riderScreen?.pxPerUnit ?? 0;
    model.hazardY = Math.round(Math.max(height * 0.28, Math.min(height - 170, riderY - 1.4 * unit)) / 4) * 4;
}

// Legacy V3 fields (diagnostics / other readers).
function legacyModel(state: JourneyState, model: HudModelData) {
    model.flowOn = model.flowV.on;
    model.flowGauge = model.flowV.on ? Math.max(0, Math.min(1, state.flow?.gauge ?? 0)) : 0;
    model.flowActive = model.flowV.active;
    model.flowLevel = model.flowV.level;
    model.stormOn = model.stormV.on && model.stormV.active;
    model.stormGap = model.stormV.gap;
    model.stormDanger = model.stormV.danger;
    model.stormWarn = model.stormV.warn;
    model.trick = model.callout.on ? (state.trickCallout?.text ?? null) : null;
    model.trickKey = model.callout.key;
}
