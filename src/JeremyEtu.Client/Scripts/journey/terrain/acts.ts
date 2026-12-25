// A generated act: its fork, the phrases that fill it, the launch, then the obstacles and the relics.
import { ACT_LENGTH, SKYWAY_RAMP } from '../world-sequence.ts';
import { hash } from '../../shared/random.ts';
import type { DeckGap, Fork } from '../world-sequence.ts';
import { required } from '../../shared/required.ts';
import { CALM_DISTANCE, FORK_APPROACH, LAUNCH_LENGTH, NO_FORK, RAMP_DISTANCE } from './constants.ts';
import { chasm } from './chasm.ts';
import { evalKnots } from './heights.ts';
import { freezeList } from './math.ts';
import { rng } from '../../shared/random.ts';
import { descent, kicker, pushKnot, recover, roll, step, table } from './phrases.ts';
import { placeRelics } from './relics.ts';
import { placeRocks } from './rocks.ts';
import type { ActRecord, ActState, PlanContext } from './types.ts';
import { clamp, hundredth } from '../../shared/math.ts';

function difficultyOf(ctx: PlanContext, act: number) {
    if (ctx.zen) return 0.1;
    if (ctx.voyage) return Math.min(0.4, 0.12 + 0.06 * act + ctx.offset * 0.5);
    const middle = (act + 0.5) * ACT_LENGTH;
    if (middle < CALM_DISTANCE) return ctx.offset * 0.5;
    return ctx.offset + (1 - ctx.offset) * Math.min(1, (middle - CALM_DISTANCE) / RAMP_DISTANCE);
}

function tierOf(ctx: PlanContext, act: number, d: number) {
    if (ctx.zen || (act + 0.5) * ACT_LENGTH < CALM_DISTANCE) return 0;
    return 1 + Math.min(3, Math.floor(d * 4));
}

function baselineOf(ctx: PlanContext, act: number) {
    if (act <= 1) return ctx.introEnd;
    return (
        required(ctx.base.terrain[0], 'terrain[0]').y +
        ctx.style.drift *
            (ctx.libre ? 1 : 0.6) *
            (1.5 * Math.sin(act * 0.83 + ctx.phaseA) +
                1.1 * Math.sin(act * 0.37 + ctx.phaseB) +
                0.8 * (hash(act, ctx.seed ^ 0x5bd1) - 0.5))
    );
}

function forkRoll(ctx: PlanContext, act: number) {
    return hash(act, ctx.seed ^ 0x2f0f);
}

function hasFork(ctx: PlanContext, act: number) {
    if (!ctx.libre || act < 2) return true;
    return !(forkRoll(ctx, act) < NO_FORK) || (act - 1 >= 2 && forkRoll(ctx, act - 1) < NO_FORK);
}

// Steering: the act runs downhill (a passive rider keeps some speed,
// a pumping one builds it) to `low` at RUN_END, then one launch climb
// brings it back to the next baseline, cresting on the act seam.
function setupAct(ctx: PlanContext, act: number): ActState {
    const A = act * ACT_LENGTH,
        E = A + ACT_LENGTH;
    const random = rng((hash(act, ctx.seed ^ 0x3c6ef372) * 4294967296) >>> 0);
    const d = difficultyOf(ctx, act),
        tier = tierOf(ctx, act, d);
    const amp = ctx.style.amp * (ctx.zen ? 0.7 : 0.8 + 0.45 * d);
    const maxSlope = ctx.zen ? 0.65 : Math.min(1.05, ctx.style.maxSlope * (0.85 + 0.25 * d));
    const y0 = baselineOf(ctx, act),
        yEnd = baselineOf(ctx, act + 1);
    const runEnd = E - LAUNCH_LENGTH;
    const low = Math.min(y0, yEnd) - (ctx.libre ? 4.5 + (1 + 2.5 * d) * random() : 5.5 + random());
    const line = (p: number) => (p >= runEnd ? low : y0 + ((low - y0) * (p - A)) / (runEnd - A));
    const m0 = act === 1 ? ctx.introSlope : 0;
    // Entry: over the seam's crest and gently down (never a flat that pins a slow rider).
    const x = A + 12,
        y = y0 + clamp(m0 * 4.8, -2, 2) - 0.6;
    return {
        ctx,
        act,
        A,
        E,
        d,
        tier,
        random,
        amp,
        maxSlope,
        y0,
        yEnd,
        runEnd,
        line,
        knots: [A, y0, m0, x, y, 0],
        x,
        y,
        phrases: [],
        gaps: [],
        lands: [],
        rockSpots: [],
        relicSpots: [],
        fork: null,
        maxGaps: ctx.libre && act >= 2 ? (d < 0.45 ? 1 : 2) : 0,
        lastGapEnd: -Infinity,
    };
}

function planFork(s: ActState): Fork {
    const { ctx, A, d, random } = s;
    const { zen, libre, voyage } = ctx;
    const maxEnd = voyage ? 174 : 184;
    // Libre forks drift earlier and shorter with difficulty: room for chasms after them.
    const squeeze = libre ? 1 - 0.6 * d : 1;
    const startLocal = Math.round(56 + random() * Math.min(36, maxEnd - 84 - 56) * squeeze);
    const longest = Math.min(136, maxEnd - startLocal);
    const endLocal = Math.round(startLocal + 84 + random() * Math.max(0, longest - 84) * squeeze);
    const archScale = 0.85 + random() * 0.3,
        skew = zen ? 1 : 0.78 + random() * 0.22;
    const start = A + startLocal,
        end = A + endLocal;
    const deckGaps: DeckGap[] = [];
    if (libre && d >= 0.2) {
        const from = start + SKYWAY_RAMP + 8,
            to = end - SKYWAY_RAMP - 8;
        const count = Math.min(d >= 0.6 ? 2 : 1, Math.floor((to - from) / 22));
        const part = (to - from) / Math.max(1, count);
        for (let i = 0; i < count; i++) {
            const width = 3.2 + 4 * d * (0.7 + 0.3 * random());
            const center = from + part * (i + 0.5) + (random() - 0.5) * (part - width - 8) * 0.5;
            deckGaps.push(Object.freeze({ x0: hundredth(center - width / 2), x1: hundredth(center + width / 2) }));
        }
    }
    return Object.freeze({
        start,
        end,
        ramp: SKYWAY_RAMP,
        arch: ctx.style.arch * archScale,
        skew,
        gaps: freezeList(deckGaps),
    });
}

type PhraseKind = 'roll' | 'kicker' | 'descent' | 'step' | 'table' | 'recover';
const PHRASE_KINDS: readonly PhraseKind[] = ['roll', 'kicker', 'descent', 'step', 'table', 'recover'];

function pick(random: () => number, weights: Readonly<Record<PhraseKind, number>>): PhraseKind {
    let total = 0;
    for (const key of PHRASE_KINDS) total += weights[key];
    let remaining = random() * total;
    for (const key of PHRASE_KINDS) {
        remaining -= weights[key];
        if (remaining <= 0) return key;
    }
    return 'recover';
}

type Builder = (s: ActState, room: number, gentle?: boolean) => boolean;

const BUILDERS: Record<PhraseKind, Builder> = {
    roll,
    kicker,
    descent,
    step,
    table,
    recover,
};

// A phrase on the free ground, weighted by the biome and the local height.
function growPhrase(s: ActState, room: number) {
    const { d, ctx, line } = s;
    const above = s.y - line(s.x),
        w = ctx.style.w;
    const weightOf = (key: PhraseKind) => required(w[key], `style.w.${key}`);
    const type = pick(s.random, {
        roll: weightOf('roll'),
        kicker: weightOf('kicker') * (0.6 + 1.2 * d) * (ctx.zen ? 0.5 : 1),
        descent: weightOf('descent') * (above > -1.5 ? 1.3 : 0.25),
        step: weightOf('step') * (0.5 + d) * (above > -2 ? 1 : 0.2) * (ctx.zen ? 0.3 : 1),
        table: weightOf('table') * (0.7 + d),
        recover: weightOf('recover') * (1.4 - 0.8 * d),
    });
    if (!BUILDERS[type](s, room, false) && !roll(s, room, false)) recover(s, room);
}

function fill(s: ActState, end: number, region: 'free' | 'fork') {
    for (let guard = 0; guard < 40 && end - s.x >= 10; guard++) {
        const room = end - s.x;
        if (region === 'fork') {
            // The lower line: gentle rhythm and speed, never a chasm.
            if (!(s.random() < 0.8 && roll(s, room, true)) && !(s.random() < 0.5 && descent(s, room))) recover(s, room);
            continue;
        }
        if (s.gaps.length < s.maxGaps && s.x >= s.A + 24 && s.x - s.lastGapEnd >= 40 && s.random() < 0.25 + 0.6 * s.d) {
            if (chasm(s, room)) {
                s.lastGapEnd = s.x;
                continue;
            }
        }
        growPhrase(s, room);
    }
}

// The launch: a last dip, then one short steep climb to the next act's
// crest (a slow rider is pinned for at most ~2 s; a fast one flies).
function closeAct(s: ActState) {
    const rise = s.yEnd - s.y;
    const climb = clamp((1.55 * Math.abs(rise)) / (0.8 * s.maxSlope), 10, s.E - s.x - 8);
    const dip = Math.min(1.5 * s.ctx.style.amp, 0.15 * (s.E - climb - s.x));
    s.phrases.push({ type: 'launch', x0: hundredth(s.x) });
    pushKnot(s, s.E - climb, s.y - dip, 0);
    pushKnot(s, s.E, s.yEnd, 0);
}

function finishAct(s: ActState): ActRecord {
    const count = s.knots.length / 3;
    const typed = Float64Array.from(s.knots);
    const heightAt = (at: number) => evalKnots(typed, count, at);
    const rocks = placeRocks(s, heightAt);
    const relics = placeRelics(s, rocks, heightAt);
    const layout = Object.freeze({
        act: s.act,
        procedural: true,
        tier: s.tier,
        fork: s.fork,
        gaps: freezeList(s.gaps),
        rocks,
        relics,
        phrases: freezeList(s.phrases.map((phrase) => Object.freeze(phrase))),
    });
    return { act: s.act, layout, knots: typed, count };
}

export function buildAct(ctx: PlanContext, act: number): ActRecord {
    const s = setupAct(ctx, act);
    if (hasFork(ctx, act)) s.fork = planFork(s);
    if (s.fork) {
        fill(s, s.fork.start - FORK_APPROACH, 'free');
        fill(s, s.fork.end + 6, 'fork');
    }
    fill(s, s.runEnd, 'free');
    closeAct(s);
    return finishAct(s);
}
