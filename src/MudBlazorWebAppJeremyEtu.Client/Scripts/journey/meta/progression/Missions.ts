import {
    ECHO_XP_RATIO,
    HINT_IDLE_RUNS,
    MISSIONS,
    MISSION_SLOTS,
    MISSION_XP,
    SCOPE_LABELS,
    biomeById,
    cosmeticById,
    featuresAllow,
    isMechanicMission,
    missionById,
    tierForLevel,
} from '../Catalog.ts';
import type { ActiveMission } from '../Save.ts';
import { addXp } from './Core.ts';
import { grantCosmetics } from './Cosmetics.ts';
import { stepGoal } from './Goals.ts';
import type { Effect, Mission, Model, Payload, Run, RunMission } from './Types.ts';
import { required } from '../../../shared/required.ts';

function missionEligible(model: Model, mission: Mission) {
    if (!featuresAllow(mission.requires, model.features)) return false;
    if (mission.tier > tierForLevel(model.save.profile.level)) return false;
    if (mission.biome && !model.save.unlocks.biomes.includes(mission.biome)) return false;
    return true;
}

function hash32(a: number, b: number) {
    let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
}

// Pool exhausted: completed tier II–IV missions return as « échos » (XP only, 50 %).
function echoCandidates(model: Model, taken: Set<string>) {
    const done = model.save.missions.done;
    return MISSIONS.filter((m) => m.tier >= 2 && missionEligible(model, m) && !taken.has(m.id) && done.includes(m.id));
}

function freshCandidates(model: Model, taken: Set<string>) {
    const done = model.save.missions.done;
    return MISSIONS.filter((m) => missionEligible(model, m) && !taken.has(m.id) && !done.includes(m.id));
}

// Diversity rules against the other active missions: one biome, one mechanic, one cumulative.
function diversified(candidates: Mission[], otherDefs: Mission[]) {
    const hasBiome = otherDefs.some((m) => m.biome),
        hasMech = otherDefs.some(isMechanicMission),
        hasCumul = otherDefs.some((m) => m.scope === 'cumul');
    const filtered = candidates.filter(
        (m) => !(m.biome && hasBiome) && !(isMechanicMission(m) && hasMech) && !(m.scope === 'cumul' && hasCumul)
    );
    return filtered.length ? filtered : candidates;
}

function pickMission(model: Model, slot: number, exclude: string[]): ActiveMission | null {
    const missions = model.save.missions;
    const others = missions.active.filter((entry, index) => index !== slot && entry && !entry.done);
    const taken = new Set([...others.map((entry) => entry.id), ...exclude]);
    let base = freshCandidates(model, taken);
    let echo = false;
    if (!base.length) {
        base = echoCandidates(model, taken);
        echo = true;
    }
    if (!base.length) return null;
    const otherDefs = others.map((entry) => missionById(entry.id)).filter((m): m is Mission => !!m);
    let candidates = diversified(base, otherDefs);
    const topTier = Math.max(...candidates.map((m) => m.tier));
    if (!otherDefs.some((m) => m.tier === topTier)) candidates = candidates.filter((m) => m.tier === topTier);
    const fresh = candidates.filter((m) => !missions.backOfQueue.includes(m.id));
    let chosen: Mission;
    if (fresh.length) {
        chosen = required(fresh[hash32(model.save.seed, missions.draws) % fresh.length], 'fresh mission');
        missions.draws++;
    } else {
        chosen = required(
            candidates
                .slice()
                .sort((a, b) => missions.backOfQueue.indexOf(a.id) - missions.backOfQueue.indexOf(b.id))[0],
            'candidate mission'
        );
    }
    missions.backOfQueue = missions.backOfQueue.filter((id) => id !== chosen.id);
    return { id: chosen.id, best: 0, idleRuns: 0, done: false, echo };
}

// Fills empty/completed slots (never during a run). Returns the new mission ids.
export function drawMissions(model: Model): string[] {
    if (model.run) return [];
    const missions = model.save.missions;
    const drawn: string[] = [];
    // Slots are nulled transiently while drawing, then compacted below.
    const slots: Array<ActiveMission | null> = missions.active;
    for (let slot = 0; slot < MISSION_SLOTS; slot++) {
        const entry = slots[slot];
        if (entry && !entry.done) continue;
        const next = pickMission(model, slot, entry ? [entry.id] : []);
        if (next) {
            slots[slot] = next;
            drawn.push(next.id);
        } else {
            slots[slot] = null;
        }
    }
    missions.active = slots.filter((entry): entry is ActiveMission => !!entry);
    if (drawn.length) model.dirty = true;
    return drawn;
}

// Free, unlimited, never mid-run; the swapped mission goes to the back of the queue.
export function swapMission(model: Model, slot: number) {
    const missions = model.save.missions;
    const entry = missions.active[slot];
    if (model.run || !entry || entry.done) return { ok: false, id: entry?.id ?? null };
    const next = pickMission(model, slot, [entry.id]);
    if (!next) return { ok: false, id: entry.id };
    missions.backOfQueue = [...missions.backOfQueue.filter((id) => id !== entry.id), entry.id];
    missions.active[slot] = next;
    model.dirty = true;
    return { ok: true, previous: entry.id, id: next.id };
}

function missionProgress(model: Model, slot: number) {
    const entry = model.save.missions.active[slot];
    const mission = entry && missionById(entry.id);
    if (!mission) return 0;
    const running = model.run?.missions.find((r) => r.slot === slot);
    if (running) return running.st.progress;
    return mission.scope === 'cumul' ? (model.save.missions.cumul[mission.id]?.progress ?? 0) : 0;
}

function missionXp(mission: Mission, echo: boolean) {
    const xp = required((MISSION_XP as Record<number, number>)[mission.tier], 'MISSION_XP[tier]');
    return echo ? Math.round(xp * ECHO_XP_RATIO) : xp;
}

export function missionCards(model: Model) {
    return model.save.missions.active.map((entry, slot) => {
        const mission = missionById(entry.id) as Mission; // sanitizeSave drops unknown ids
        const target = mission.goal.target;
        const reward = mission.reward && !entry.echo ? cosmeticById(mission.reward) : null;
        const biome = mission.biome ? biomeById(mission.biome) : null;
        return {
            slot,
            id: mission.id,
            tier: mission.tier,
            scope: mission.scope,
            scopeLabel: (SCOPE_LABELS as Record<string, string>)[mission.scope],
            text: mission.text,
            biome: mission.biome ?? null,
            biomeName: biome?.name ?? null,
            progress: entry.done ? target : Math.min(target, Math.floor(missionProgress(model, slot))),
            target,
            best: Math.min(target, Math.floor(entry.best)),
            done: entry.done,
            echo: entry.echo,
            xp: missionXp(mission, entry.echo),
            reward: reward ? { id: reward.id, slot: reward.slot, name: reward.name } : null,
            hint: entry.idleRuns >= HINT_IDLE_RUNS ? mission.hint : null,
        };
    });
}

function completeMission(model: Model, running: RunMission) {
    const save = model.save;
    const entry = required(save.missions.active[running.slot], 'missions.active[slot]');
    const mission = running.mission;
    running.done = true;
    entry.done = true;
    entry.best = mission.goal.target;
    const xp = addXp(model, missionXp(mission, entry.echo), 'missions');
    if (!entry.echo && !save.missions.done.includes(mission.id)) save.missions.done.push(mission.id);
    if (mission.scope === 'cumul') delete save.missions.cumul[mission.id];
    (model.run as Run).completed.push(mission.id);
    model.dirty = true;
    return {
        kind: 'missionComplete',
        slot: running.slot,
        id: mission.id,
        text: mission.text,
        tier: mission.tier,
        xp,
        reward: entry.echo ? null : (mission.reward ?? null),
        echo: entry.echo,
    };
}

export function stepMissions(
    model: Model,
    run: Run,
    type: string,
    payload: Payload | null | undefined,
    effects: Effect[] | null
): Effect[] | null {
    for (const running of run.missions) {
        if (running.done) continue;
        const mission = running.mission;
        if (mission.biome && mission.biome !== run.levelId) continue;
        if (mission.mode && mission.mode !== run.mode) continue;
        // Biome missions measure from the start of their segment (Voyage); in Libre the segment is the run.
        if (!stepGoal(mission.goal, running.st, type, payload, mission.biome ? run.segment : run)) continue;
        if (mission.scope === 'cumul') model.dirty = true;
        if (running.st.progress >= mission.goal.target) {
            (effects ??= []).push(completeMission(model, running));
            // Rewards are committed with the completion (never lost if the tab closes).
            for (const id of grantCosmetics(model)) effects.push({ kind: 'unlock', id });
            continue;
        }
        const shown = Math.floor(running.st.progress);
        if (shown !== running.shown) {
            running.shown = shown;
            (effects ??= []).push({
                kind: 'missionProgress',
                slot: running.slot,
                id: mission.id,
                text: mission.text,
                progress: shown,
                target: mission.goal.target,
            });
        }
    }
    return effects;
}
