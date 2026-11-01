import { MASTERY_ALL, TRICK_KINDS, featuresAllow } from '../Catalog.ts';
import { CHALLENGE_COUNT, challengeById } from '../Challenges.ts';
import { settle, stepAchievementList } from './Achievements.ts';
import { epilogueEffect, onChapterEnd, onMemory } from './Chapters.ts';
import { EMPTY, epilogueAvailable } from './Core.ts';
import { trickKindOf } from './Goals.ts';
import { beginRun, finishRun } from './Lifecycle.ts';
import { countLifetime } from './Lifetime.ts';
import { stepMissions } from './Missions.ts';
import type { Effect, Model, Payload, Run, RunSummary } from './Types.ts';

type Handler = (
    model: Model,
    run: Run,
    payload: Payload | null | undefined,
    effects: Effect[] | null
) => Effect[] | null;

const TRICK_IDS = new Set(TRICK_KINDS.map((t) => t.kind));

function onComboBank(_model: Model, run: Run, payload: Payload | null | undefined, effects: Effect[] | null) {
    if (payload?.multiplier !== undefined && payload.multiplier > run.bestMultiplier)
        run.bestMultiplier = Math.min(5, payload.multiplier);
    if (payload?.points !== undefined && payload.points > run.bestBankPoints)
        run.bestBankPoints = Math.floor(payload.points);
    return effects;
}

function onMasteryComplete(_model: Model, run: Run, payload: Payload | null | undefined, effects: Effect[] | null) {
    run.mastery |= (payload?.flag ?? 0) & MASTERY_ALL;
    // Flow V4: a Libre run challenge (meta/Challenges.js) behind the bit.
    if (
        payload?.challengeId !== undefined &&
        challengeById(payload.challengeId) &&
        !run.challengeIds.includes(payload.challengeId) &&
        run.challengeIds.length < CHALLENGE_COUNT
    )
        run.challengeIds.push(payload.challengeId);
    return effects;
}

function onTrick(model: Model, run: Run, payload: Payload | null | undefined, effects: Effect[] | null) {
    if (payload?.kind === 'flip') run.flips += Math.max(0, Math.floor(Number(payload.turns)) || 0);
    const kind = trickKindOf(payload);
    if (
        kind !== undefined &&
        TRICK_IDS.has(kind) &&
        featuresAllow(TRICK_KINDS.find((t) => t.kind === kind)?.requires, model.features) &&
        !model.save.stats.trickKinds.includes(kind)
    ) {
        model.save.stats.trickKinds.push(kind);
        model.dirty = true;
    }
    countLifetime(model.save.lifetime, 'trick', payload);
    return effects;
}

function lifetimeOnly(type: string): Handler {
    return (model, _run, payload, effects) => {
        countLifetime(model.save.lifetime, type, payload);
        return effects;
    };
}

function onWipeout(_model: Model, run: Run, _payload: Payload | null | undefined, effects: Effect[] | null) {
    run.wipeouts++;
    return effects;
}

function onMemoryFound(model: Model, run: Run, payload: Payload | null | undefined, effects: Effect[] | null) {
    if (run.mode !== 'voyage') return effects;
    const before = epilogueAvailable(model);
    const effect = onMemory(model, run, payload);
    if (effect) (effects ??= []).push(effect);
    return epilogueEffect(model, run, before, effects);
}

function onChapterEndEvent(model: Model, run: Run, payload: Payload | null | undefined, effects: Effect[] | null) {
    if (run.mode !== 'voyage') return effects;
    const before = epilogueAvailable(model);
    const effect = onChapterEnd(model, run, payload);
    if (!effect) return effects;
    (effects ??= []).push(effect);
    effects.push(...settle(model));
    return epilogueEffect(model, run, before, effects);
}

const HANDLERS = new Map<string, Handler>([
    ['combo:bank', onComboBank],
    ['mastery:complete', onMasteryComplete],
    ['trick', onTrick],
    ['flow:start', lifetimeOnly('flow:start')],
    ['flow:end', lifetimeOnly('flow:end')],
    ['gap:clear', lifetimeOnly('gap:clear')],
    ['obstacle:clear', lifetimeOnly('obstacle:clear')],
    ['wipeout', onWipeout],
    ['memory:found', onMemoryFound],
    ['chapter:end', onChapterEndEvent],
]);

function trackRunExtents(run: Run, payload: Payload) {
    if (typeof payload.t === 'number' && payload.t > run.lastT) run.lastT = payload.t;
    if (typeof payload.x === 'number' && payload.x > run.maxX) run.maxX = payload.x;
}

// Single entry point for the bus: `bus.on('*', (p, type) => applyEvent(model, type, p))`.
export function applyEvent(model: Model, type: string, payload?: Payload | null): readonly Effect[] {
    if (type === 'run:start') {
        beginRun(model, (payload ?? {}) as Parameters<typeof beginRun>[1]);
        return EMPTY;
    }
    const run = model.run;
    if (!run) return EMPTY;
    if (type === 'run:end') return [{ kind: 'runReport', report: finishRun(model, payload as RunSummary | undefined) }];
    if (payload) trackRunExtents(run, payload);
    if (run.inert) return EMPTY;
    const event = { type, payload };
    let effects = HANDLERS.get(type)?.(model, run, payload, null) ?? null;
    effects = stepMissions(model, run, type, payload, effects);
    effects = stepAchievementList(model, run, model.index.achievementsByType.get(type), event, effects);
    effects = stepAchievementList(model, run, model.index.achievementsByType.get('*'), event, effects);
    return effects ?? EMPTY;
}
