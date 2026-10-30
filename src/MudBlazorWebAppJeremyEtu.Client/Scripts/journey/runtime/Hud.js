// @ts-check
// In-run HUD: assembles the model from runtime state and writes it to the
// JS-owned DOM (HudView.js) at the Render loop's ~210 ms cadence, plus the
// per-level distance best in localStorage.
//
// Blazor contract (H2-007, replaces the 16-argument `Update(...)` that crossed
// the circuit ~4.8×/s): during play nothing is sent. `OnRunSummary(summary)` is
// invoked once per phase change to 'paused' or 'finished' only, carrying what
// the Razor pause/result cards display. `SetPaused` (orchestrator) is unchanged.
import { ACT_LENGTH, forkAt } from '../WorldSequence.js';
import { course } from './Track.js';
import { comboActive, comboMultiplier, COMBO_GRACE } from '../Combo.js';
import { announce } from './Feedback.js';
import { CHAPTERS } from '../meta/Catalog.js';
import { mountHudView, unmountHudView, renderHud, setPhase, setLayout, setMode,
    renderStory, clearStory, storyEvent, storyEnterChapter } from './HudView.js';
import { speedMs, flowView, stormView, calloutView, badgeView, challengeRows, challengesDone, hazardView,
    visibleAhead, routeHintText } from './HudModel.js';

/**
 * @typedef {typeof CHAPTERS[number]} Chapter
 * @typedef {import('./State.js').JourneyState} JourneyState
 * @typedef {import('./HudView.js').HudRenderModel} HudRenderModel
 * @typedef {{ chapter: Chapter | null, progress: number }} VoyageWhere
 * @typedef {{ -readonly [K in keyof HudRenderModel]: HudRenderModel[K] } & { mastery: number, flowOn: boolean, flowGauge: number, flowActive: boolean, flowLevel: number, stormOn: boolean, stormGap: number, stormDanger: number, stormWarn: number, trick: string | null | undefined, trickKey: number | undefined }} HudModelData
 * @typedef {import('./HudView.js').Hud & { model?: HudModelData, voyage?: VoyageWhere }} HudState
 * @typedef {import('./Camera.js').CameraFrame | null} HudFrame
 * @typedef {{ bestTrick?: { name: string, points: number } | null, endReason?: string | null, tricks?: number, maxMultiplier?: number, closeCalls?: number, hazardClears?: number, perfects?: number, flows?: number }} HudRunStats
 * @typedef {{ chapters?: Record<string, { memories?: readonly boolean[] } | undefined> }} HudStorySave
 */

/**
 * @param {JourneyState} state
 */
export function getBest(state) {
    try { return Number(localStorage.getItem(`journey-best-${state.level?.id}`)) || 0; }
    catch { return 0; }
}

/**
 * @param {JourneyState} state
 */
export function saveBest(state) {
    if (!state.level) return;
    try {
        const key = `journey-best-${state.level.id}`;
        localStorage.setItem(key, String(Math.max(getBest(state), Math.floor(state.x))));
    } catch { /* Storage can be disabled by the browser. */ }
}

// Called by the orchestrator in initialize (before attachInput, which binds the
// touch button created here) with Razor's empty `.journey-hud-root` element.
/**
 * @param {JourneyState} state
 * @param {HTMLElement | null | undefined} root
 */
export function mountHud(state, root) {
    unmountHud(state);
    state.hud = mountHudView(state, root);
    if (!state.hud) return;
    installHudDiagnostics(state);
    subscribeStory(state);
}

/**
 * @param {JourneyState} state
 */
export function unmountHud(state) {
    if (!state.hud) return;
    for (const off of state.hud.storyOff ?? []) off?.();
    unmountHudView(state.hud);
    state.hud = null;
}

// ---------------------------------------------------------------- Voyage story
// Listens to the bus (`state.events`, contracts-r2b.md) for the three story
// events. Listeners only update plain story state (no DOM, no Simulation calls);
// HudView renders it at the next HUD update.
/**
 * @param {Chapter | null} chapter
 * @returns {import('./HudView.js').StoryChapter | null}
 */
function storyChapter(chapter) { return /** @type {import('./HudView.js').StoryChapter | null} */ (chapter); }

const STORY_CHAPTERS = /** @type {readonly import('./HudView.js').StoryChapter[]} */ (CHAPTERS);
const STORY_EVENTS = ['chapter:beat', 'chapter:end', 'memory:found'];

// Saved memory slots of a chapter (MetaBridge model), read on rare events only.
/**
 * @param {JourneyState} state
 */
function savedMemories(state) {
    return /** @param {string} chapterId */ chapterId => /** @type {HudStorySave | undefined} */ (state.metaBridge?.model?.save?.story)?.chapters?.[chapterId]?.memories ?? null;
}

/**
 * @param {JourneyState} state
 */
function subscribeStory(state) {
    const hud = state.hud;
    const bus = state.events;
    if (!hud) return;
    hud.storyOff = [];
    if (!bus || typeof bus.on !== 'function') return;
    const saved = savedMemories(state);
    for (const type of STORY_EVENTS) {
        hud.storyOff.push(bus.on(type, payload => {
            if (state.hud !== hud || runMode(state) !== 'voyage') return;
            storyEvent(hud.story, type, /** @type {import('./HudView.js').StoryPayload} */ (payload), performance.now(), STORY_CHAPTERS, saved);
        }));
    }
}

/**
 * @param {JourneyState} state
 * @returns {HudFrame}
 */
function frameOf(state) { return /** @type {HudFrame} */ (state.cameraFrame); }

/**
 * @param {JourneyState} state
 * @returns {HudRunStats | null}
 */
function statsOf(state) { return state.runStats; }

/**
 * @param {unknown} ref
 */
function chapterByRef(ref) {
    if (typeof ref === 'string') return CHAPTERS.find(c => c.id === ref) ?? null;
    if (typeof ref === 'number' && Number.isInteger(ref)) return CHAPTERS[ref] ?? null;
    return null;
}

// Chapter a Voyage run starts at: orchestrator's `state.voyage`, else the level.
/**
 * @param {JourneyState} state
 */
export function voyageStartChapter(state) {
    const voyage = state.voyage;
    return chapterByRef(voyage?.startChapter) ?? chapterByRef(voyage?.chapterIndex) ?? chapterByRef(state.chapterId)
        ?? CHAPTERS.find(c => c.levelId === state.level?.id) ?? null;
}

// Chapter under the rider and the progress along it (0..1): the sequence
// segment when there is one (chapters have distinct levels), else the story.
/**
 * @param {JourneyState} state
 * @param {VoyageWhere} out
 * @returns {VoyageWhere}
 */
function voyageChapter(state, out) {
    const segment = state.sequence?.segmentAt?.(state.x);
    /** @type {Chapter | null} */
    let chapter = null;
    out.progress = 0;
    if (segment) {
        const levelId = segment.level?.id;
        chapter = CHAPTERS.find(c => c.levelId === levelId) ?? null;
        const span = segment.end - segment.start;
        if (Number.isFinite(span) && span > 0) out.progress = Math.max(0, Math.min(1, (state.x - segment.start) / span));
    }
    chapter ??= chapterByRef(state.hud?.story.chapter) ?? voyageStartChapter(state);
    if (!segment && chapter) out.progress = Math.max(0, Math.min(1, state.x / (chapter.acts * ACT_LENGTH)));
    out.chapter = chapter;
    return out;
}

// Bridge notices the story layer already shows in Voyage (memory cue, arrival line).
const STORY_NOTICE = /^(SOUVENIR RETROUVÉ|CHAPITRE ACCOMPLI)/;

/**
 * @param {JourneyState} state
 */
export function runPhase(state) {
    if (state.finished) return 'finished';
    if (!state.playing) return 'idle';
    return state.userPaused ? 'paused' : 'playing';
}

// Run mode (`state.mode`, set by the orchestrator's setMode before start).
/**
 * @param {JourneyState} state
 * @returns {import('./State.js').RunMode}
 */
export function runMode(state) {
    return state.mode === 'zen' || state.mode === 'voyage' ? state.mode : 'libre';
}

/**
 * @param {JourneyState} state
 * @param {boolean} [short]
 * @returns {string | null}
 */
export function routeHint(state, short = false) {
    // Flow V2: the act's own fork (forks move per act; some acts have none).
    const fork = state.level ? forkAt(course(state), state.x) : null;
    if (!fork) return null;
    const x = state.x;
    // Flow V5 integration (TechnicalQa): Libre forks (V2) are upper = faster but
    // gapped deck, lower = safe line. V6: portrait uses the short wording
    // (HudModel.routeHintText / ROUTE_HINTS).
    const phase = x >= fork.start - 32 && x < fork.start ? 'before'
        : x >= fork.start && x < fork.end ? (state.route === 'skyway' ? 'high' : 'low') : null;
    return routeHintText(phase, runMode(state) !== 'libre', short) ?? null;
}

/**
 * @param {JourneyState} state
 */
function masteryText(state) {
    const done = ((state.mastery & 1) + ((state.mastery >> 1) & 1) + ((state.mastery >> 2) & 1));
    const next = (state.mastery & 1) === 0 ? 'une figure propre'
        : (state.mastery & 2) === 0 ? 'figure sur la voie haute'
            : (state.mastery & 4) === 0 ? `éclats hauts ${state.highPickups}/2` : 'tous réussis';
    return `Défis ${done}/3 · ${next}`;
}

// Same shape as masteryText (« Défis 1/3 · next »), from the challenge rows.
/**
 * @param {import('./HudModel.js').ChallengeRow[]} rows
 */
function challengeText(rows) {
    let total = 0, next = null;
    for (const row of rows) {
        if (!row.on) continue;
        total++;
        if (!row.done && next === null) next = row.count ? `${row.label} ${row.count}` : row.label;
    }
    return `Défis ${challengesDone(rows)}/${total} · ${next ?? 'tous réussis'}`;
}

// Reused model object: no per-update allocation besides changed strings.
/**
 * @param {JourneyState} state
 * @param {HudState} hud
 * @param {NonNullable<JourneyState['level']>} level
 * @param {number} now
 * @returns {HudModelData}
 */
function hudModel(state, hud, level, now) {
    const model = hud.model ??= /** @type {HudModelData} */ ({});
    const comboLive = comboActive(state.combo) && !state.finished;
    model.biome = level.biome ?? '';
    model.distance = Math.floor(state.x);
    model.coins = state.coins;
    model.score = state.score;
    model.speed = speedMs(state.speed);   // Flow V4: m/s, like the run challenges
    model.online = state.online;
    model.milestone = (state.x % 500) / 500;
    model.mastery = state.mastery;
    model.masteryText = masteryText(state);
    // Flow V4: three challenge rows (ProgressionAgent's state.challenges when
    // present, else the three run challenges); the dots follow the same rows.
    model.challenges = challengeRows(/** @type {import('./HudModel.js').ChallengeInput[] | null} */ (state.challenges), state.mastery, state.highPickups, model.challenges);
    if (Array.isArray(state.challenges) && state.challenges.length) {
        model.masteryText = typeof state.challengeText === 'string' && state.challengeText ? state.challengeText : challengeText(model.challenges);
    }
    model.comboMultiplier = comboLive ? comboMultiplier(state.combo) : 0;
    model.comboPoints = comboLive ? state.combo.pending : 0;
    model.comboGrace = comboLive ? Math.max(0, Math.min(1, state.combo.grace / COMBO_GRACE)) : 0;
    // Best multiplier reached this run, for the results card (sampled at the
    // HUD cadence; a chain lasts longer than 210 ms, and the final bank is added).
    if (model.comboMultiplier > hud.bestCombo) hud.bestCombo = model.comboMultiplier;
    model.notice = now < state.noticeUntil ? state.notice : null;
    if (runMode(state) === 'voyage') {
        const where = voyageChapter(state, hud.voyage ??= { chapter: null, progress: 0 });
        const chapter = where.chapter;
        // Chapter label + destination thread instead of the 500 m milestone line.
        if (chapter) model.biome = `${chapter.numeral} · ${chapter.title}`;
        model.milestone = where.progress;
        if (model.notice !== null && STORY_NOTICE.test(model.notice)) model.notice = null;
        if (chapter && hud.story.chapter === null) storyEnterChapter(hud.story, storyChapter(chapter), savedMemories(state), false);
    }
    model.noticeUntil = state.noticeUntil;
    model.noticePriority = state.noticePriority;
    model.routeHint = routeHint(state, frameOf(state)?.layout === 'portrait');
    model.showControls = state.x < 200;
    // Flow V3 → V4 (UiAgent): Flow gauge (level, time left), storm meter (warn
    // word + pips + metres), one trick callout (the duplicate notice is hidden),
    // style badge (« Parfait » / « Au ras ! »), right-edge hazard telegraph.
    const mode = runMode(state);
    model.flowV = flowView(state.flow, mode, model.flowV);
    model.stormV = stormView(state.storm, mode, model.stormV, state.runSeconds);
    const noticeOn = model.notice !== null;
    const quiet = mode !== 'libre';
    model.callout = calloutView(/** @type {import('./HudModel.js').CalloutInput | null} */ (state.trickCallout), state.runSeconds, model.notice, noticeOn, quiet, model.callout);
    model.badge = badgeView(state.lastLaunch, state.runSeconds, model.notice, noticeOn, model.noticeUntil, model.badge);
    model.noticeHidden = model.callout.dup || model.badge.close;
    const frame = frameOf(state);
    const width = state.stage?.clientWidth ?? 0;
    const route = state.grounded ? state.route : state.lastLandingRoute ?? state.route;
    model.hazard = hazardView(level ? course(state) : null, state.x, state.speed, visibleAhead(frame, width),
        route, mode, model.hazard);
    // Marker at rider height (a little above the board), clear of the header and the touch button.
    const height = state.stage?.clientHeight ?? 0;
    const riderY = frame?.riderScreen?.y ?? height * 0.6;
    const unit = frame?.riderScreen?.pxPerUnit ?? 0;
    model.hazardY = Math.round(Math.max(height * 0.28, Math.min(height - 170, riderY - 1.4 * unit)) / 4) * 4;
    model.air = !state.grounded && !state.rail;
    // Legacy V3 fields (diagnostics / other readers).
    model.flowOn = model.flowV.on;
    model.flowGauge = model.flowV.on ? Math.max(0, Math.min(1, state.flow?.gauge ?? 0)) : 0;
    model.flowActive = model.flowV.active;
    model.flowLevel = model.flowV.level;
    model.stormOn = model.stormV.on && model.stormV.active;
    model.stormGap = model.stormV.gap;
    model.stormDanger = model.stormV.danger;
    model.stormWarn = model.stormV.warn;
    model.trick = model.callout.on ? /** @type {import('./HudModel.js').CalloutInput} */ (state.trickCallout).text : null;
    model.trickKey = model.callout.key;
    return model;
}

// Seconds the trick callout stays up: HudModel.TRICK_CALLOUT_S (runtime/Simulation TRICK_CALLOUT).

// Flow V3 run summary block (also used by tests): best trick, time survived,
// Flow count and seconds, end reason, close calls. Plain data, no allocation
// beyond the returned object (called on phase changes only).
/**
 * @param {JourneyState} state
 */
export function runSummaryStats(state) {
    const stats = statsOf(state);
    const best = stats?.bestTrick ?? null;
    return {
        seconds: Math.max(0, Math.round((state.runSeconds ?? 0) * 10) / 10),
        endReason: stats?.endReason ?? null,
        bestTrick: best ? best.name : null,
        bestTrickPoints: best ? best.points : 0,
        tricks: stats?.tricks ?? 0,
        flows: state.flow?.count ?? 0,
        flowSeconds: Math.round((state.flow?.total ?? 0) * 10) / 10,
        maxMultiplier: stats?.maxMultiplier ?? 0,
        closeCalls: stats?.closeCalls ?? 0,
        hazardClears: stats?.hazardClears ?? 0,
        perfects: stats?.perfects ?? 0,
        stormClosest: state.storm?.enabled ? Math.max(0, Math.round(state.storm.closest ?? 0)) : null
    };
}

// Low-frequency summary for the Razor pause and result cards. `meta` is the
// progression run report (MetaBridge.endRun(), stored by the orchestrator as
// `state.metaReport`); if it lands after the first 'finished' summary, the
// summary is sent once more with it (still no traffic during play).
/**
 * @param {JourneyState} state
 * @param {string} phase
 */
function pushSummary(state, phase) {
    const meta = phase === 'finished' ? /** @type {{ reason?: string } | null} */ (state.metaReport ?? null) : null;
    const hud = /** @type {HudState | null} */ (state.hud);
    if (state.lastHudPayload === phase && (!hud || hud.summaryMeta === meta)) return;
    state.lastHudPayload = phase;
    if (hud) hud.summaryMeta = meta;
    if (!state.dotnet || (phase !== 'paused' && phase !== 'finished')) return;
    const comboLive = comboActive(state.combo) && !state.finished;
    const finalMultiplier = state.finished ? state.finalCombo?.multiplier ?? 0 : 0;
    const voyage = runMode(state) === 'voyage';
    const chapter = voyage && hud ? voyageChapter(state, hud.voyage ??= { chapter: null, progress: 0 }).chapter : null;
    const mask = chapter && hud && hud.story.chapter === chapter.id ? hud.story.mask : 0;
    const run = runSummaryStats(state);
    state.dotnet.invokeMethodAsync('OnRunSummary', {
        phase, mode: runMode(state),
        // Why the run ended: 'arrival' (Voyage, after chapter V), 'storm' (Libre,
        // Flow V3), 'quit', … and where it stands.
        reason: phase === 'finished' ? (state.voyageArrived ? 'arrival' : meta?.reason ?? run.endReason ?? 'quit') : null,
        chapterId: chapter?.id ?? null,
        memoriesFound: (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1),
        bestComboMultiplier: Math.max(hud?.bestCombo ?? 0, finalMultiplier, comboLive ? comboMultiplier(state.combo) : 0,
            run.maxMultiplier),
        meta,
        distance: Math.floor(state.x), score: state.score, coins: state.coins, best: getBest(state),
        online: state.online, mastery: state.mastery, highPickups: state.highPickups,
        comboMultiplier: comboLive ? comboMultiplier(state.combo) : 0,
        comboPoints: comboLive ? state.combo.pending : 0,
        finalComboMultiplier: state.finished ? state.finalCombo?.multiplier ?? 0 : 0,
        finalComboPoints: state.finished ? state.finalCombo?.points ?? 0 : 0,
        // Flow V3: complete run data for the results card (records: ProgressionAgent, V4).
        seconds: run.seconds, bestTrick: run.bestTrick, bestTrickPoints: run.bestTrickPoints, tricks: run.tricks,
        flows: run.flows, flowSeconds: run.flowSeconds, maxComboMultiplier: run.maxMultiplier,
        closeCalls: run.closeCalls, stormClosest: run.stormClosest
    }).catch(() => {});
}

/**
 * @param {JourneyState} state
 */
export function updateHud(state) {
    if (!state.level || state.disposed) return;
    const now = performance.now();
    if (state.pendingReward && now >= state.noticeHoldUntil) {
        const message = state.pendingReward;
        state.pendingReward = null;
        announce(state, message, 2);
    } else if (state.pendingMilestone && now >= state.noticeHoldUntil) {
        announce(state, state.pendingMilestone, 1);
    }
    const phase = runPhase(state);
    const hud = /** @type {HudState | null} */ (state.hud);
    if (hud) {
        // A new run starts from idle/finished: reset the per-run best combo and
        // the story layer (Voyage opens on its chapter title card).
        if (phase === 'playing' && (hud.phase === 'idle' || hud.phase === 'finished' || hud.phase === '')) {
            hud.bestCombo = 0;
            clearStory(hud);
            if (runMode(state) === 'voyage') storyEnterChapter(hud.story, storyChapter(voyageStartChapter(state)), savedMemories(state));
        }
        setPhase(hud, phase, now);
        setMode(hud, runMode(state));
        const frame = frameOf(state);
        if (frame) setLayout(hud, frame.layout);
        if (phase === 'playing') {
            const model = hudModel(state, hud, state.level, now);
            if (hud.mode === 'voyage') renderStory(hud, now);
            renderHud(hud, model, now);
        }
    }
    pushSummary(state, phase);
}

// `/journey?debug`: window.__JOURNEY_DIAGNOSTICS__.hud() reports the rider box
// (camera play-frame) and every visible HUD rect, with overlaps, for the
// automated safe-zone benchmark (presentation.md §8 B4). Additive key only.
/**
 * @param {JourneyState} state
 */
function installHudDiagnostics(state) {
    const diagnostics = typeof window !== 'undefined' ? window.__JOURNEY_DIAGNOSTICS__ : null;
    if (!diagnostics || typeof diagnostics !== 'object') return;
    /** @type {{ hud?: () => unknown }} */ (diagnostics).hud = () => {
        const frame = frameOf(state);
        const rider = frame?.riderScreen;
        const root = state.hud?.root;
        if (!frame || !rider || !root) return null;
        const unit = rider.pxPerUnit;
        // Rider box: ±1.5 u horizontally, 2.5 u above and 1 u below (presentation.md §3.6).
        const box = { left: rider.x - 1.5 * unit, right: rider.x + 1.5 * unit, top: rider.y - 2.5 * unit, bottom: rider.y + unit };
        // Look-ahead: the next 1.5–7 u of route, from 1 u below to 4 u above the rider.
        const ahead = { left: rider.x + 1.5 * unit, right: rider.x + 7 * unit, top: rider.y - 4 * unit, bottom: rider.y + unit };
        /** @type {Record<string, { left: number, top: number, right: number, bottom: number }>} */
        const rects = {};
        /** @type {string[]} */
        const overlaps = [];
        const selectors = ['.hz-zone-a', '.hz-card', '.hz-caption', '.hz-memory', '.hz-combo', '.hz-notice', '.hz-route', '.hz-controls',
            '.hz-flow', '.hz-storm', '.hz-trick', '.hz-hazard', '.journey-touch'];
        for (const selector of selectors) {
            const element = /** @type {HTMLElement | null} */ (root.querySelector(selector));
            if (!element || element.hidden || element.offsetParent === null) continue;
            // Flow V4: the callout and the combo row keep their box while idle (opacity 0).
            if (element.dataset.on === 'off' || element.dataset.live === 'off') continue;
            const r = element.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            rects[selector] = { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
            for (const [name, zone] of /** @type {[string, typeof box][]} */ ([['rider', box], ['ahead', ahead]])) {
                if (r.left < zone.right && r.right > zone.left && r.top < zone.bottom && r.bottom > zone.top) overlaps.push(`${selector}∩${name}`);
            }
        }
        /** @param {{ left: number, top: number, right: number, bottom: number }} zone */
        const round = zone => ({ left: Math.round(zone.left), top: Math.round(zone.top), right: Math.round(zone.right), bottom: Math.round(zone.bottom) });
        return {
            layout: frame.layout, zoom: frame.zoom, forkLook: frame.look,
            rider: { x: Math.round(rider.x), y: Math.round(rider.y), fx: +(rider.x / root.clientWidth).toFixed(3), fy: +(rider.y / root.clientHeight).toFixed(3) },
            riderBox: round(box), ahead: round(ahead), rects, overlaps
        };
    };
}
