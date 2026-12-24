// One run, from its start to its report: its events bring the missions, the achievements and the story closer.
import {
    ACHIEVEMENTS,
    DISTANCE_XP_CAP,
    DISTANCE_XP_METERS,
    comboXp,
    levelForXp,
    type Achievement,
    type TrickKind,
} from '../catalog.ts';
import type { EventOf, RunEvent } from '../events.ts';
import { createGoalState, stepGoal, type Leg } from '../goals.ts';
import type { Save } from '../save/shape.ts';
import type { RunMode } from '../../run-mode.ts';
import { settle, unlock } from './feats.ts';
import { finishLibre, type RunResult } from './libre.ts';
import { countIdleRuns, drawMissions, openMissions, stepMissions } from './missions.ts';
import { earn, noXp, type Effect, type Model, type Run } from './model.ts';
import { followStory } from './voyage.ts';

export type RunReport = NonNullable<ReturnType<typeof finishRun>>;

export function beginRun(model: Model, mode: RunMode, levelId: string) {
    const { save } = model;
    model.run = {
        mode,
        leg: { levelId, startT: 0, startX: 0 },
        crossed: [levelId],
        missions: openMissions(save, mode),
        achievements: openAchievements(save, mode),
        chapters: [],
        memories: 0,
        effects: [],
        xp: noXp(),
        startLevel: levelForXp(save.profile.xp),
    };
}

const openAchievements = (save: Save, mode: RunMode) =>
    ACHIEVEMENTS.filter((achievement): achievement is Extract<Achievement, { goal: unknown }> => 'goal' in achievement)
        .filter((achievement) => !save.achievements.includes(achievement.id))
        .filter((achievement) => achievement.mode === undefined || achievement.mode === mode)
        .map((achievement) => ({ achievement, state: createGoalState() }));

/** Returns what the event has earned. Zen earns nothing: one looks at the landscape. */
export function applyEvent(model: Model, event: RunEvent): readonly Effect[] {
    const { save, run } = model;
    if (!run || run.mode === 'zen') return [];
    const wholeRun = { levelId: run.leg.levelId, startT: 0, startX: 0 };
    const effects = [
        ...stepMissions(model, run, event, wholeRun),
        ...stepAchievements(model, run, event, wholeRun),
        ...followStory(model, run, event),
    ];
    countInLogbook(save, event);
    effects.push(...settle(model));
    run.effects.push(...effects);
    return effects;
}

function stepAchievements(model: Model, run: Run, event: RunEvent, wholeRun: Leg) {
    const reached = run.achievements.filter(
        ({ achievement: { goal }, state }) =>
            state.progress < goal.target && stepGoal(goal, state, event, wholeRun) && state.progress >= goal.target
    );
    return reached.map(({ achievement }) => unlock(model, achievement));
}

function countInLogbook({ lifetime, stats }: Save, event: RunEvent) {
    switch (event.type) {
        case 'trick': {
            const kind = kindOf(event);
            if (!stats.trickKinds.includes(kind)) stats.trickKinds.push(kind);
            lifetime.tricks++;
            if (kind === 'reverse') lifetime.backFlips++;
            lifetime.maxTurns = Math.max(lifetime.maxTurns, event.turns);
            break;
        }
        case 'flow:start':
            lifetime.flows++;
            break;
        case 'flow:end':
            lifetime.flowSeconds += event.seconds;
            break;
        case 'gap:clear':
            lifetime.chasms++;
            if (event.close) lifetime.closeCalls++;
            break;
        case 'obstacle:clear':
            lifetime.hazards++;
            if (event.close) lifetime.closeCalls++;
            break;
    }
}

const kindOf = ({ kind, direction }: EventOf<'trick'>): TrickKind => (direction === 'back' ? 'reverse' : kind);

/** Ends the run, and tells what it brought: nothing in Zen, whose only trace is its time. */
export function finishRun(model: Model, run: Run, result: RunResult) {
    const { save } = model;
    if (run.mode === 'zen') {
        save.stats.zenSeconds += result.seconds;
        settle(model);
        model.run = null;
        return null;
    }
    save.stats.runs++;
    earn(model, 'distance', Math.min(DISTANCE_XP_CAP, Math.floor(result.distance / DISTANCE_XP_METERS)));
    earn(model, 'combo', comboXp(result.bestCombo));
    const libre = run.mode === 'libre' ? finishLibre(model, run, result) : null;
    countIdleRuns(run);
    run.effects.push(...settle(model));
    model.run = null;
    drawMissions(save);
    const level = levelForXp(save.profile.xp);
    return {
        xp: run.xp,
        /** The new level, when there is one. */
        levelUp: level > run.startLevel ? level : null,
        missions: named(run, 'mission'),
        achievements: named(run, 'achievement'),
        cosmetics: named(run, 'cosmetic'),
        biomes: named(run, 'biome'),
        libre,
        voyage: run.mode === 'voyage' ? { chapters: run.chapters, memories: run.memories } : null,
    };
}

const named = ({ effects }: Run, kind: Extract<Effect, { name: string }>['kind']) =>
    effects.flatMap((effect) => (effect.kind === kind && 'name' in effect ? [effect.name] : []));
