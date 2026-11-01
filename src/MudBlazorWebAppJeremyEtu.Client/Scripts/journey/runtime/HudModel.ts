// Horizons 3.0 « Flow » V4 (UiAgent): pure view-model helpers for the in-run HUD.
// No DOM, no Three.js, no gameplay writes: Hud.js assembles the model with these
// at the ~210 ms HUD cadence and HudView.js writes it (on change only). Every
// helper fills a caller-owned `out` object (no allocation per update besides the
// strings that change). Node-tested in tests/journey-hud.test.mjs.
import { ACT_LENGTH, actLayout, type LayoutSource } from '../WorldSequence.ts';
import { FLOW_MODE } from '../FlowMode.ts';

export interface FlowInput {
    enabled?: boolean;
    active?: boolean;
    level?: number;
    timeLeft?: number;
    gauge?: number;
}
export interface FlowView {
    on: boolean;
    active: boolean;
    level: number;
    bar: number;
    label: string;
    time: string;
    ready: boolean;
}
export interface StormInput {
    enabled?: boolean;
    active?: boolean;
    lastChance?: boolean;
    warn?: number;
    danger?: number;
    gap?: number;
    params?: { grace?: number };
}
export interface StormView {
    on: boolean;
    warn: number;
    danger: number;
    gap: number;
    clock?: number;
    latched?: boolean;
    riseUntil?: number;
    active: boolean;
    rising: boolean;
    label: string;
}
export interface CalloutInput {
    text?: string | null;
    t?: number;
    points?: number;
}
export interface CalloutView {
    tags: string[];
    dup: boolean;
    on: boolean;
    key: number | undefined;
    name: string;
    points: string;
}
export interface LaunchInput {
    perfect?: boolean;
    t?: number;
}
export interface BadgeView {
    close: boolean;
    on: boolean;
    kind: '' | 'close' | 'perfect';
    text: string;
    detail: string;
    key: string;
}
export interface ChallengeInput {
    id?: string;
    label?: string;
    progress?: number;
    target?: number;
    done?: boolean;
    unit?: string;
}
export interface ChallengeRow {
    on: boolean;
    label: string;
    count: string;
    done: boolean;
    ratio: number;
}
export type HazardKind = 'gap' | 'rock' | 'pillar';
export interface HazardHit {
    kind: HazardKind | null;
    ahead: number;
    id: number;
}
export interface HazardView {
    on: boolean;
    kind: '' | HazardKind;
    label: string;
    distance: string;
    hazard: HazardHit;
}
export interface PlayFrame {
    riderScreen?: { x: number; pxPerUnit: number } | null;
}

// ---------------------------------------------------------------- numbers
// World units are metres (distance, storm gap, hazard distance) and the speed
// readout is m/s (1 u/s), the unit the run challenges use too (« Atteins 30 m/s »).
export function speedMs(unitsPerSecond: number) {
    return Number.isFinite(unitsPerSecond) ? Math.max(0, Math.round(unitsPerSecond)) : 0;
}

const ROMAN = Object.freeze(['', 'I', 'II', 'III']);

// « DOUBLE SALTO ARRIÈRE SAISI » → « Double salto arrière saisi » (display face).
export function sentenceCase(text: unknown) {
    if (typeof text !== 'string' || text === '') return '';
    const lower = text.toLocaleLowerCase('fr-FR');
    return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1);
}

// ---------------------------------------------------------------- Flow gauge
// Idle: the bar is the gauge (0..1). Active: the bar is the time left against
// the nominal Flow (FLOW_MODE.duration, extensions past it read as full), the
// label carries the level (Flow I / II / III) and, in Libre, the seconds left.
// Voyage shows the gauge subtly (no numbers); Zen has none.
export function flowView(flow: FlowInput | null | undefined, mode: string, out: FlowView = {} as FlowView): FlowView {
    out.on = !!flow?.enabled && mode !== 'zen';
    out.active = out.on && flow?.active === true;
    out.level = out.active ? Math.max(1, Math.min(3, (flow?.level ?? 0) | 0)) : 0;
    const time = out.active ? Math.max(0, flow?.timeLeft ?? 0) : 0;
    out.bar = !out.on ? 0 : out.active ? Math.min(1, time / FLOW_MODE.duration) : clamp01(flow?.gauge);
    out.label = out.active ? `Flow ${ROMAN[out.level]}` : 'Flow';
    out.time = out.active && mode === 'libre' ? `${Math.ceil(time)} s` : '';
    // « Presque » once the gauge is nearly full: the next trick starts Flow.
    out.ready = out.on && !out.active && out.bar >= 0.8;
    return out;
}

// ---------------------------------------------------------------- storm meter
// data-warn 0..3 (3 = last chance). Every state carries a word and a pip count
// (shape), never colour alone.
export const STORM_LABELS = Object.freeze(['Tempête', 'Tempête proche', 'Elle gagne !', 'Dernière chance']);

// V6 (ISS-038): the meter only shows once the chase is on. `storm.active`
// (GameplayAgent: false and danger 0 during the 35 s grace) wins when it is a
// boolean; without it the meter is danger-driven (a warn level, the last
// chance or danger ≥ STORM_FALLBACK_DANGER), or on once the run is past the
// grace when the run time is known. Once shown it stays for the run (no
// flicker around the threshold) unless `active` turns false explicitly. The
// first STORM_RISE_S after it appears, the word reads « La tempête se lève ».
export const STORM_RISE_LABEL = 'La tempête se lève';
export const STORM_RISE_S = 2.6;
const STORM_FALLBACK_DANGER = 0.5;
const STORM_GRACE_FALLBACK = 35;

export function stormView(
    storm: StormInput | null | undefined,
    mode: string,
    out: StormView = {} as StormView,
    seconds: number = NaN
): StormView {
    out.on = !!storm?.enabled && mode === 'libre';
    out.warn = !out.on ? 0 : storm?.lastChance ? 3 : Math.max(0, Math.min(2, (storm?.warn ?? 0) | 0));
    out.danger = out.on ? clamp01(storm?.danger) : 0;
    out.gap = out.on ? Math.max(0, Math.round(storm?.gap ?? 0)) : 0;
    const timed = Number.isFinite(seconds);
    // A new run (the clock went back) forgets the latch and the rise.
    if (timed && out.clock !== undefined && Number.isFinite(out.clock) && seconds < out.clock - 0.5) {
        out.latched = false;
        out.riseUntil = -1;
    }
    if (timed) out.clock = seconds;
    const explicit = typeof storm?.active === 'boolean';
    let active = false;
    if (out.on) {
        if (explicit) active = storm?.active === true;
        else {
            const grace = storm?.params?.grace ?? STORM_GRACE_FALLBACK;
            active =
                out.latched === true ||
                out.warn > 0 ||
                out.danger >= STORM_FALLBACK_DANGER ||
                (timed && seconds >= grace);
        }
    }
    if (active && out.latched !== true && timed) out.riseUntil = seconds + STORM_RISE_S;
    out.latched = active;
    if (!active) out.riseUntil = -1;
    out.active = active;
    out.rising = active && timed && out.warn === 0 && seconds < (out.riseUntil ?? -1);
    if (!active) {
        out.danger = 0;
    }
    out.label = out.rising ? STORM_RISE_LABEL : STORM_LABELS[out.warn];
    return out;
}

// ---------------------------------------------------------------- route hint
// Fork hint words (Hud.routeHint picks the phase from the act's fork). Zen and
// Voyage have no run challenges, so they only name the routes (`quiet`). V6
// (ISS-035 area): portrait zone B is one line wide (≈ 34 characters at 100 %
// text) right above the rider's look-ahead box, so portrait uses `short`.
export const ROUTE_HINT_SHORT_MAX = 34;
export const ROUTE_HINTS: Readonly<Record<string, Readonly<{ libre: string; quiet: string; short: string }>>> =
    Object.freeze({
        before: Object.freeze({
            libre: 'Rampe = haut, rapide, à trous · sautez avant = bas, sûr',
            quiet: 'Rampe = passage haut · sautez avant = passage bas',
            short: 'Rampe = haut · sautez avant = bas',
        }),
        high: Object.freeze({
            libre: 'Passage haut · gare aux trous',
            quiet: 'Passage haut',
            short: 'Passage haut · gare aux trous',
        }),
        low: Object.freeze({
            libre: 'Passage bas · gagnez de la vitesse',
            quiet: 'Passage bas',
            short: 'Passage bas · accélérez',
        }),
    });

export function routeHintText(phase: string | null | undefined, quiet: boolean, short: boolean = false) {
    const hint = phase == null ? undefined : ROUTE_HINTS[phase];
    if (!hint) return null;
    if (quiet) return short && phase === 'before' ? hint.short : hint.quiet;
    return short ? hint.short : hint.libre;
}

// ---------------------------------------------------------------- trick callout
// One place for the landed trick (#hz-trick). The runtime label is
// « NAME · TAG · TAG » (Simulation.scoreAirTricks: name, grab count, named
// chain, VARIÉTÉ); the notice line repeats it with the points
// (`${label} · +P ×M · DÉFI +B`). The callout shows the name big, the points
// line from that notice and the tags stacked, and the duplicate notice is
// hidden (still spoken through the live region). It stays up for
// TRICK_CALLOUT_S, or as long as its notice when that is longer.
export const TRICK_CALLOUT_S = 1.6;
export const CALLOUT_TAGS = 3;

export function calloutView(
    callout: CalloutInput | null | undefined,
    runSeconds: number | null | undefined,
    notice: string | null | undefined,
    noticeOn: boolean,
    quiet: boolean,
    out: CalloutView = {} as CalloutView
): CalloutView {
    out.tags ??= [];
    const text = typeof callout?.text === 'string' && callout.text ? callout.text : null;
    const dup = !!text && noticeOn && typeof notice === 'string' && notice.startsWith(text);
    const fresh = !!text && ((runSeconds ?? 0) - (callout?.t ?? -10) < TRICK_CALLOUT_S || dup);
    out.dup = dup;
    out.on = fresh;
    out.key = fresh ? callout?.t : -1;
    out.tags.length = 0;
    if (!fresh) {
        out.name = '';
        out.points = '';
        return out;
    }
    const parts = text.split(' · ');
    out.name = sentenceCase(parts[0]);
    for (let i = 1; i < parts.length && out.tags.length < CALLOUT_TAGS; i++) if (parts[i]) out.tags.push(parts[i]);
    if (dup) out.points = notice.slice(text.length).replace(/^\s*·\s*/, '');
    else out.points = !quiet && (callout?.points ?? 0) > 0 ? `+${callout?.points}` : '';
    return out;
}

// ---------------------------------------------------------------- style badge
// « PARFAIT » for a perfect launch (state.lastLaunch.perfect, fresh), « AU RAS ! »
// for a close call (the runtime's notice « AU RAS ! · RAVIN · +120 ×2 », which
// the badge replaces). The close call wins; key changes restart the pop.
export const BADGE_S = 0.9;
const CLOSE_CALL = 'AU RAS !';

export function badgeView(
    launch: LaunchInput | null | undefined,
    runSeconds: number | null | undefined,
    notice: string | null | undefined,
    noticeOn: boolean,
    noticeUntil: number,
    out: BadgeView = {} as BadgeView
): BadgeView {
    const close = noticeOn && typeof notice === 'string' && notice.startsWith(CLOSE_CALL);
    out.close = close;
    if (close) {
        out.on = true;
        out.kind = 'close';
        out.text = 'Au ras !';
        out.detail = notice.slice(CLOSE_CALL.length).replace(/^\s*·\s*/, '');
        out.key = `c${noticeUntil}`;
        return out;
    }
    const perfect = launch?.perfect === true && (runSeconds ?? 0) - (launch.t ?? -10) < BADGE_S;
    out.on = perfect;
    out.kind = perfect ? 'perfect' : '';
    out.text = perfect ? 'Parfait' : '';
    out.detail = '';
    out.key = perfect ? `p${launch.t}` : '';
    return out;
}

// ---------------------------------------------------------------- challenges
// ProgressionAgent (V4) exposes state.challenges = [{ id, label, progress,
// target, done }]; without it the three run challenges (state.mastery bits)
// fill the same three rows. Rows are reused objects.
const CHALLENGE_ROWS = 3;

export function challengeRows(
    challenges: ChallengeInput[] | null | undefined,
    mastery: number,
    highPickups: number,
    out: ChallengeRow[] = []
): ChallengeRow[] {
    const list = Array.isArray(challenges) && challenges.length ? challenges : null;
    for (let i = 0; i < CHALLENGE_ROWS; i++) {
        const row = (out[i] ??= { on: false, label: '', count: '', done: false, ratio: 0 });
        if (list) {
            const entry = list[i];
            const target = Math.max(0, Number(entry?.target) || 0);
            const progress = Math.max(0, Number(entry?.progress) || 0);
            const on = !!entry && typeof entry.label === 'string' && entry.label !== '';
            row.on = on;
            row.label = (on && entry?.label) || '';
            row.done = on && (entry.done === true || (target > 0 && progress >= target));
            row.ratio = row.done ? 1 : target > 0 ? clamp01(progress / target) : 0;
            row.count = on && target > 1 ? progressText(Math.min(progress, target), target, entry.unit) : '';
        } else {
            const bits = mastery | 0;
            row.on = true;
            row.done = (bits & (1 << i)) !== 0;
            row.label = MASTERY_LABELS[i];
            const high = Math.max(0, Math.min(2, highPickups | 0));
            row.count = i === 2 && !row.done ? `${high}/2` : '';
            row.ratio = row.done ? 1 : i === 2 ? high / 2 : 0;
        }
    }
    out.length = CHALLENGE_ROWS;
    return out;
}

// Same notation as meta/Challenges.formatProgress (clock for seconds, m/s for speed).
export function progressText(progress: number, target: number, unit: string = '') {
    const p = Math.floor(progress),
        t = Math.floor(target);
    if (unit === 's') return `${clock(p)}/${clock(t)}`;
    if (unit === 'm/s') return `${p}/${t} m/s`;
    return `${p}/${t}`;
}

function clock(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

const MASTERY_LABELS = Object.freeze(['Une figure propre', 'Figure sur la voie haute', 'Deux éclats hauts']);

export function challengesDone(rows: ChallengeRow[]) {
    let done = 0;
    for (let i = 0; i < rows.length; i++) if (rows[i].on && rows[i].done) done++;
    return done;
}

// ---------------------------------------------------------------- hazard telegraph
// Next lower-line hazard (chasm or rock / pillar) whose near edge is ahead of x,
// within `reach` u. Pure queries on the act layouts (WorldSequence.actLayout,
// the data behind gapAt / hazardAt), allocation-free.
const HAZARD_LABELS: Readonly<Record<HazardKind, string>> = Object.freeze({
    gap: 'Ravin',
    rock: 'Rocher',
    pillar: 'Colonne',
});

export function nextHazard(
    source: LayoutSource | null | undefined,
    x: number,
    reach: number,
    out: HazardHit = {} as HazardHit
): HazardHit {
    out.kind = null;
    out.ahead = Infinity;
    out.id = -1;
    if (!source || !(x >= 0) || !(reach > 0)) return out;
    const first = Math.floor(x / ACT_LENGTH),
        last = Math.floor((x + reach) / ACT_LENGTH);
    for (let act = first; act <= last && out.kind === null; act++) {
        const layout = actLayout(source, act);
        if (!layout) continue;
        const gaps = layout.gaps ?? [],
            rocks = layout.rocks ?? [];
        let best = Infinity,
            id = -1;
        let kind: HazardKind | null = null;
        for (let i = 0; i < gaps.length; i++) {
            const ahead = gaps[i].x0 - x;
            if (ahead > 0 && ahead <= reach && ahead < best) {
                best = ahead;
                kind = 'gap';
                id = gaps[i].id;
            }
        }
        for (let i = 0; i < rocks.length; i++) {
            const ahead = rocks[i].x0 - x;
            if (ahead > 0 && ahead <= reach && ahead < best) {
                best = ahead;
                kind = rocks[i].kind === 'pillar' ? 'pillar' : 'rock';
                id = rocks[i].id;
            }
        }
        if (kind !== null) {
            out.kind = kind;
            out.ahead = best;
            out.id = id;
        }
    }
    return out;
}

// Edge marker: only while the hazard is still beyond the visible look-ahead
// (`visibleSpan` u from the rider to the right edge, minus a small margin),
// within HAZARD_LEAD_S of travel (at least HAZARD_REACH_MIN u), on the lower
// line, never in Zen. Libre adds the distance in metres; Voyage words only.
const HAZARD_LEAD_S = 2.2;
const HAZARD_REACH_MIN = 24;
const HAZARD_EDGE_MARGIN = 1.5;

export function hazardView(
    source: LayoutSource | null | undefined,
    x: number,
    speed: number,
    visibleSpan: number,
    route: string,
    mode: string,
    out: HazardView = {} as HazardView
): HazardView {
    out.on = false;
    out.kind = '';
    out.label = '';
    out.distance = '';
    const hazard = (out.hazard ??= {} as HazardHit);
    if (mode === 'zen' || route !== 'ground' || !(visibleSpan > 0)) return out;
    const reach = Math.max(HAZARD_REACH_MIN, HAZARD_LEAD_S * Math.max(0, speed || 0));
    nextHazard(source, x, reach, hazard);
    if (hazard.kind === null || hazard.ahead <= visibleSpan - HAZARD_EDGE_MARGIN) return out;
    out.on = true;
    out.kind = hazard.kind;
    out.label = HAZARD_LABELS[hazard.kind];
    out.distance = mode === 'libre' ? `${Math.max(1, Math.round(hazard.ahead))} m` : '';
    return out;
}

// World units visible from the rider to the right edge (Camera play frame).
export function visibleAhead(frame: PlayFrame | null | undefined, width: number) {
    const rider = frame?.riderScreen;
    if (!rider || !(rider.pxPerUnit > 0) || !(width > 0)) return 0;
    return Math.max(0, (width - rider.x) / rider.pxPerUnit);
}

function clamp01(value: number | undefined) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}
