// The three missions under way: how they are drawn, changed, and brought closer by a run.
import {
    ECHO_XP_RATIO,
    HINT_IDLE_RUNS,
    MISSIONS,
    MISSION_SLOTS,
    MISSION_XP,
    SCOPE_LABELS,
    biomeById,
    cosmeticById,
    levelForXp,
    missionById,
    tierForLevel,
    type Mission,
} from '../catalog.ts';
import type { RunEvent } from '../events.ts';
import { createGoalState, stepGoal, type Leg } from '../goals.ts';
import { hash32 } from '../../../shared/random.ts';
import type { ActiveMission, Save } from '../save/shape.ts';
import type { RunMode } from '../../run-mode.ts';
import { earn, type Effect, type Model, type Run, type RunMission } from './model.ts';

/** Fills the empty places, and those of the missions done. */
export function drawMissions(save: Save) {
    const { missions } = save;
    for (let slot = 0; slot < MISSION_SLOTS; slot++) {
        const current = missions.active[slot];
        if (current && !current.done) continue;
        const next = pickMission(save, current);
        if (next) missions.active[slot] = next;
    }
    missions.active = missions.active.filter((entry) => !entry.done);
}

/** Puts another one in its place, between two runs. It only comes back once the others have been drawn. */
export function swapMission(save: Save, id: string) {
    const { missions } = save;
    const current = missions.active.find((entry) => entry.id === id);
    const next = current && pickMission(save, current);
    if (!next) return;
    missions.active = missions.active.map((entry) => (entry === current ? next : entry));
    missions.backOfQueue.push(id);
}

function pickMission(save: Save, replaced?: ActiveMission): ActiveMission | null {
    const { missions, unlocks, seed } = save;
    const others = missions.active
        .filter((entry) => entry !== replaced && !entry.done)
        .map((entry) => missionById(entry.id));
    const highest = tierForLevel(levelForXp(save.profile.xp));
    const possible = MISSIONS.filter(
        (mission) =>
            mission.tier <= highest &&
            (mission.biome === undefined || unlocks.biomes.includes(mission.biome)) &&
            mission.id !== replaced?.id &&
            !others.includes(mission)
    );
    // Once they are all done, the harder ones come back, for less experience.
    const fresh = possible.filter(({ id }) => !missions.done.includes(id));
    const echo = fresh.length === 0;
    const candidates = hardestFirst(varied(echo ? possible.filter(({ tier }) => tier > 1) : fresh, others), others);
    const { backOfQueue } = missions;
    const free = candidates.filter(({ id }) => !backOfQueue.includes(id));
    const id =
        free.length > 0
            ? free[hash32(seed, missions.draws++) % free.length]?.id
            : backOfQueue.find((waiting) => candidates.some((mission) => mission.id === waiting));
    if (id === undefined) return null;
    missions.backOfQueue = backOfQueue.filter((waiting) => waiting !== id);
    return { id, idleRuns: 0, done: false, echo };
}

/** One landscape, one gesture to learn and one long mission at a time, unless nothing else is left. */
function varied(candidates: readonly Mission[], others: readonly Mission[]) {
    const kinds = [
        (mission: Mission) => mission.biome !== undefined,
        (mission: Mission) => mission.mechanic === true,
        (mission: Mission) => mission.scope === 'cumul',
    ].filter((kind) => others.some(kind));
    const different = candidates.filter((mission) => !kinds.some((kind) => kind(mission)));
    return different.length > 0 ? different : candidates;
}

/** One of the three is as hard as the player can have. */
function hardestFirst(candidates: readonly Mission[], others: readonly Mission[]) {
    const hardest = Math.max(...candidates.map(({ tier }) => tier));
    return others.some(({ tier }) => tier === hardest) ? candidates : candidates.filter(({ tier }) => tier === hardest);
}

export const openMissions = ({ missions }: Save, mode: RunMode) =>
    missions.active
        .map((entry): RunMission => {
            const begun = missions.cumul[entry.id];
            return {
                mission: missionById(entry.id),
                entry,
                state: createGoalState(begun?.progress, begun?.set),
                startProgress: begun?.progress ?? 0,
            };
        })
        .filter(({ mission }) => mission.mode === undefined || mission.mode === mode);

/** A mission of one landscape is measured from its entrance, the others from the start of the run. */
export function stepMissions(model: Model, run: Run, event: RunEvent, wholeRun: Leg): Effect[] {
    return run.missions.flatMap(({ mission, entry, state }) => {
        const { biome, goal } = mission;
        if (entry.done || (biome !== undefined && biome !== run.leg.levelId)) return [];
        if (!stepGoal(goal, state, event, biome === undefined ? wholeRun : run.leg)) return [];
        if (state.progress >= goal.target) return [complete(model, mission, entry)];
        if (mission.scope === 'cumul')
            model.save.missions.cumul[mission.id] = { progress: state.progress, set: state.set };
        return [];
    });
}

const xpOf = ({ tier }: Mission, { echo }: ActiveMission) =>
    echo ? Math.round(MISSION_XP[tier] * ECHO_XP_RATIO) : MISSION_XP[tier];

function complete(model: Model, mission: Mission, entry: ActiveMission): Effect {
    const { missions } = model.save;
    entry.done = true;
    if (!entry.echo) missions.done.push(mission.id);
    delete missions.cumul[mission.id];
    return { kind: 'mission', name: mission.text, xp: earn(model, 'missions', xpOf(mission, entry)), echo: entry.echo };
}

/** After a few runs that could have helped and did not, a mission shows its hint. */
export function countIdleRuns({ missions, crossed }: Run) {
    for (const { mission, entry, state, startProgress } of missions) {
        if (mission.biome !== undefined && !crossed.includes(mission.biome)) continue;
        entry.idleRuns = state.progress > startProgress ? 0 : entry.idleRuns + 1;
    }
}

export const missionCards = ({ missions }: Save) =>
    missions.active.map((entry) => {
        const { id, text, scope, goal, biome, reward, hint } = missionById(entry.id);
        return {
            id,
            scopeLabel: SCOPE_LABELS[scope],
            text,
            biomeName: biome === undefined ? null : biomeById(biome).name,
            progress: Math.floor(missions.cumul[id]?.progress ?? 0),
            target: goal.target,
            echo: entry.echo,
            xp: xpOf(missionById(id), entry),
            rewardName: reward === undefined || entry.echo ? null : cosmeticById(reward).name,
            hint: entry.idleRuns >= HINT_IDLE_RUNS ? hint : null,
        };
    });
