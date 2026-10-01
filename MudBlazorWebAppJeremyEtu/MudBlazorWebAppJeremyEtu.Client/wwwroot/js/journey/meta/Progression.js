// Horizons 2.0 progression reducer (H2-008). Pure: no I/O, no timers, no
// globals; time is injected (`now`), randomness only through the save seed.
// Like Combo.js it mutates the model it owns (no per-event cloning) and
// returns small effect lists; `EMPTY` (frozen, shared) when nothing happened.
//
// Loop protected: Play → Master → Take risks → Be rewarded → Unlock → Replay.
// XP never comes from raw score; distance XP is capped per run; Zen is inert
// (no XP, no missions, no achievements progress; only `stats.zenSeconds`).
//
// Runtime wiring (R2, not done here): a bridge subscribes `applyEvent` to
// `state.events` ('*'), persists with Save.writeSave when `model.dirty`, and
// forwards effects/report to the HUD/Razor through a low-frequency channel.
import { ACHIEVEMENTS, BIOMES, CHAPTERS, COSMETICS, COSMETIC_SLOTS, DISTANCE_XP_CAP, DISTANCE_XP_METERS,
    ECHO_XP_RATIO, HINT_IDLE_RUNS, LEVEL_CAP, MASTERY_ALL, MASTERY_XP, MEMORY_TOTAL, MEMORY_XP, MISSIONS, MISSION_SLOTS,
    MISSION_XP, ORIGINAL_LEVEL_IDS, SCOPE_LABELS, STORY, TRICK_KINDS, XP_MAX, achievementById, biomeById, chapterById, comboXp,
    cosmeticById, enabledTrickKinds, featuresAllow, isMechanicMission, levelForXp, missionById, resolveFeatures,
    starsForXp, tierForLevel, titleFor, xpForLevel, xpToReachLevel,
    MEDALS, MEDAL_NAMES, medalForScore, RECORD_XP, CHALLENGE_XP, CHALLENGE_SET_XP, starRewards } from './Catalog.js?v=8f4ff6b9';
import { createDefaultSave, sanitizeSave, emptyRecord } from './Save.js?v=0df0d919';
import { challengeById, CHALLENGE_COUNT } from './Challenges.js?v=b74546d4';

export { xpForLevel, xpToReachLevel, levelForXp, starsForXp, tierForLevel } from './Catalog.js?v=8f4ff6b9';

export const MODES = Object.freeze(['libre', 'voyage', 'zen']);
export const EMPTY = Object.freeze([]);
const TRICK_IDS = new Set(TRICK_KINDS.map(t => t.kind));
const OPTION_KEYS = new Set(['showScoreInVoyage', 'quietNotices']);

// ---------------------------------------------------------------- goals
// Flow V4: `on` may be a list of event types; `eval: 'time'` tracks the run
// seconds (any event's t − the run start); a goal's `mode` restricts it to one mode.
const onType = (on, type) => on === type || (Array.isArray(on) && on.includes(type));

// Trick kind for the reducer: the V3 back flip (`kind: 'flip', direction: 'back'`)
// counts as the catalogue kind 'reverse' (« Contre-salto », flag `reverse`).
export function trickKindOf(payload) {
    return payload?.kind === 'flip' && payload.direction === 'back' ? 'reverse' : payload?.kind;
}

export function matches(payload, where) {
    if (!where) return true;
    if (!payload) return false;
    for (const key in where) {
        const condition = where[key];
        const value = payload[key];
        if (condition === null || typeof condition !== 'object') {
            if (value !== condition) return false;
        } else if (Array.isArray(condition)) {
            if (!condition.includes(value)) return false;
        } else {
            if (typeof value !== 'number' || !Number.isFinite(value)) return false;
            if (condition.min !== undefined && value < condition.min) return false;
            if (condition.max !== undefined && value > condition.max) return false;
        }
    }
    return true;
}

export function createGoalState() {
    return { progress: 0, set: null, streak: 0, cursor: 0, t0: 0, faultX: NaN };
}

function isFault(faults, type, payload) {
    for (let i = 0; i < faults.length; i++) {
        if (faults[i].type === type && matches(payload, faults[i].where)) return true;
    }
    return false;
}

// Advances one goal with one event. Returns true when `st.progress` changed.
export function stepGoal(goal, st, type, payload, context) {
    switch (goal.eval) {
        case 'count': {
            if (!onType(goal.on, type) || !matches(payload, goal.where)) return false;
            const add = goal.sum ? Number(payload?.[goal.sum]) : 1;
            if (!(add > 0)) return false;
            st.progress += add;
            return true;
        }
        case 'max': {
            if (!onType(goal.on, type) || !matches(payload, goal.where)) return false;
            const value = Number(payload?.[goal.field]);
            if (!(value > st.progress)) return false;
            st.progress = value;
            return true;
        }
        case 'distinct':
        case 'perBiome': {
            if (!onType(goal.on, type) || !matches(payload, goal.where)) return false;
            const value = goal.eval === 'perBiome' ? context?.levelId : payload?.[goal.field];
            if (value === undefined || value === null) return false;
            if (!st.set) st.set = [];
            if (st.set.includes(value)) return false;
            st.set.push(value);
            st.progress = st.set.length;
            return true;
        }
        case 'streak': {
            if (type !== goal.on) return false;
            if (!matches(payload, goal.where)) { st.streak = 0; return false; }
            st.streak++;
            if (st.streak <= st.progress) return false;
            st.progress = st.streak;
            return true;
        }
        case 'time': {
            const t = payload?.t;
            if (typeof t !== 'number' || !Number.isFinite(t)) return false;
            const seconds = Math.floor(t - (context?.startT ?? 0));
            if (seconds <= st.progress) return false;
            st.progress = seconds;
            return true;
        }
        case 'cleanDistance': {
            const x = payload?.x;
            if (typeof x !== 'number' || !Number.isFinite(x)) return false;
            if (Number.isNaN(st.faultX)) st.faultX = context?.startX ?? 0;
            if (isFault(goal.faults, type, payload)) { st.faultX = x; return false; }
            const clean = Math.floor(x - st.faultX);
            if (clean <= st.progress) return false;
            st.progress = clean;
            return true;
        }
        case 'sequence': {
            const steps = goal.steps;
            const t = typeof payload?.t === 'number' ? payload.t : 0;
            if (st.cursor > 0 && t - st.t0 > goal.within) st.cursor = 0;
            if (st.cursor > 0 && type === steps[st.cursor].type) {
                if (matches(payload, steps[st.cursor].where)) {
                    st.cursor++;
                    if (st.cursor >= steps.length) {
                        st.cursor = 0;
                        st.progress++;
                        return true;
                    }
                    return false;
                }
                st.cursor = 0;   // strict: the awaited step happened the wrong way
            }
            if (type === steps[0].type && matches(payload, steps[0].where)) {
                st.cursor = 1;
                st.t0 = t;
            }
            return false;
        }
        default:
            return false;
    }
}

export function goalTypes(goal) {
    if (goal.eval === 'cleanDistance' || goal.eval === 'time' || goal.on === '*') return ['*'];
    if (goal.eval === 'sequence') return [...new Set(goal.steps.map(step => step.type))];
    return Array.isArray(goal.on) ? [...goal.on] : [goal.on];
}

// ---------------------------------------------------------------- model
function buildIndex(features) {
    const achievementsByType = new Map();
    for (const achievement of ACHIEVEMENTS) {
        if (!achievement.goal || !featuresAllow(achievement.requires, features)) continue;
        for (const type of goalTypes(achievement.goal)) {
            if (!achievementsByType.has(type)) achievementsByType.set(type, []);
            achievementsByType.get(type).push(achievement);
        }
    }
    return { achievementsByType, trickKinds: enabledTrickKinds(features) };
}

export function createModel(save, { features, now = Date.now, random } = {}) {
    const model = {
        save: sanitizeSave(save ?? createDefaultSave({ now, random }), { now, random }),
        features: resolveFeatures(features),
        now,
        run: null,
        dirty: false,
        index: null
    };
    model.index = buildIndex(model.features);
    reconcile(model);
    return model;
}

export function setFeatures(model, features) {
    if (model.run) return false;
    model.features = resolveFeatures(features);
    model.index = buildIndex(model.features);
    reconcile(model);
    return true;
}

export function toSave(model) {
    return JSON.parse(JSON.stringify(model.save));
}

function stamp(model) {
    const value = typeof model.now === 'function' ? Number(model.now()) : Date.now();
    return Number.isFinite(value) ? value : 0;
}

function addXp(model, amount, bucket) {
    const value = Math.max(0, Math.floor(amount) || 0);
    if (!value) return 0;
    const profile = model.save.profile;
    profile.xp = Math.min(XP_MAX, profile.xp + value);
    profile.level = levelForXp(profile.xp);
    profile.stars = starsForXp(profile.xp);
    if (model.run && bucket) model.run.xp[bucket] += value;
    model.dirty = true;
    return value;
}

export function levelProgress(xp) {
    const level = levelForXp(xp);
    const needed = xpForLevel(level);
    return {
        level,
        into: level >= LEVEL_CAP ? 0 : xp - xpToReachLevel(level),
        needed,
        stars: starsForXp(xp),
        capped: level >= LEVEL_CAP
    };
}

// ---------------------------------------------------------------- biomes
function biomeMet(model, biome) {
    const save = model.save;
    if (biome.always) return true;
    if (!featuresAllow(biome.requires, model.features) && !biome.original) return false;
    if (biome.original && save.unlocks.openAll) return true;
    if (biome.chapter && save.story.chapters[biome.chapter]?.done) return true;
    if (biome.ending && save.story.endingSeen) return true;
    if (biome.distanceIn && (save.libre.best[biome.distanceIn.levelId] ?? 0) >= biome.distanceIn.meters) return true;
    if (biome.original) {
        // Grandfathering: a legacy best anywhere at or after this biome.
        for (const other of BIOMES) {
            if (other.original && other.order >= biome.order && (save.libre.best[other.levelId] ?? 0) > 0) return true;
        }
    }
    return false;
}

function grantBiomes(model) {
    const granted = [];
    const list = model.save.unlocks.biomes;
    for (const biome of BIOMES) {
        if (list.includes(biome.levelId) || !biomeMet(model, biome)) continue;
        list.push(biome.levelId);
        granted.push(biome.levelId);
    }
    if (granted.length) {
        list.sort((a, b) => (biomeById(a)?.order ?? 99) - (biomeById(b)?.order ?? 99));
        model.dirty = true;
        model.run?.biomes.push(...granted);
    }
    return granted;
}

export function unlockedBiomes(model) {
    return [...model.save.unlocks.biomes];
}

// Unknown (server-added) levels are never padlocked: the catalog has no rule for them.
export function isBiomeUnlocked(model, levelId) {
    const biome = biomeById(levelId);
    return biome ? model.save.unlocks.biomes.includes(levelId) : true;
}

export function biomeList(model) {
    return BIOMES.filter(b => b.original || featuresAllow(b.requires, model.features) || model.save.unlocks.biomes.includes(b.levelId))
        .map(biome => {
            const unlocked = model.save.unlocks.biomes.includes(biome.levelId);
            return { levelId: biome.levelId, name: biome.name, order: biome.order, unlocked,
                best: model.save.libre.best[biome.levelId] ?? 0, hint: unlocked ? null : biome.hint,
                record: recordView(model.save.records?.[biome.levelId] ?? null) };
        });
}

// ---------------------------------------------------------------- cosmetics
function activeSource(model, item) {
    if (item.source.type === 'mission' && item.fallback) {
        const mission = missionById(item.source.id);
        if (mission && !featuresAllow(mission.requires, model.features)) return item.fallback;
    }
    return item.source;
}

function sourceMet(model, source) {
    const save = model.save;
    switch (source.type) {
        case 'default': return true;
        case 'level': return save.profile.level >= source.level;
        case 'mission': return save.missions.done.includes(source.id);
        case 'chapter': return save.story.chapters[source.id]?.done === true;
        case 'ending': return save.story.endingSeen;
        case 'memories': return countMemories(save) >= MEMORY_TOTAL;
        case 'achievement': return save.achievements[source.id] !== undefined;
        case 'stars': return save.profile.stars >= source.stars;
        case 'medal': return medalCount(save, source.tier) >= (source.count ?? 1);
        default: return false;
    }
}

// Levels holding at least medal `tier` (Libre records).
export function medalCount(save, tier) {
    let count = 0;
    for (const id of Object.keys(save.records ?? {})) if ((save.records[id]?.medal ?? 0) >= tier) count++;
    return count;
}

export function isCosmeticVisible(model, item) {
    if (!featuresAllow(item.requires, model.features)) return model.save.cosmetics.owned.includes(item.id);
    if (item.source.type === 'mission') {
        const mission = missionById(item.source.id);
        if (mission && !featuresAllow(mission.requires, model.features) && !item.fallback) return model.save.cosmetics.owned.includes(item.id);
    }
    return true;
}

function grantCosmetics(model) {
    const granted = [];
    const cosmetics = model.save.cosmetics;
    for (const item of COSMETICS) {
        if (cosmetics.owned.includes(item.id) || !isCosmeticVisible(model, item)) continue;
        // A completed primary source always counts, even if its flag is now off.
        if (!sourceMet(model, item.source) && !sourceMet(model, activeSource(model, item))) continue;
        cosmetics.owned.push(item.id);
        if (item.source.type !== 'default') cosmetics.unseen.push(item.id);
        granted.push(item.id);
    }
    if (granted.length) {
        model.dirty = true;
        model.run?.unlocks.push(...granted);
    }
    return granted;
}

export function equip(model, slot, id) {
    const item = cosmeticById(id);
    if (!COSMETIC_SLOTS.includes(slot) || !item || item.slot !== slot || !model.save.cosmetics.owned.includes(id)) return false;
    model.save.cosmetics.equipped[slot] = id;
    markSeen(model, [id]);
    model.dirty = true;
    return true;
}

export function markSeen(model, ids) {
    const unseen = model.save.cosmetics.unseen;
    const before = unseen.length;
    model.save.cosmetics.unseen = ids ? unseen.filter(id => !ids.includes(id)) : [];
    if (model.save.cosmetics.unseen.length !== before) model.dirty = true;
}

export function cosmeticList(model) {
    const save = model.save;
    return COSMETICS.filter(item => isCosmeticVisible(model, item)).map(item => {
        const source = activeSource(model, item);
        return { id: item.id, slot: item.slot, name: item.name, color: item.color, owned: save.cosmetics.owned.includes(item.id),
            equipped: save.cosmetics.equipped[item.slot] === item.id, unseen: save.cosmetics.unseen.includes(item.id),
            source: { ...source } };
    });
}

// ---------------------------------------------------------------- achievements
function countMemories(save) {
    let count = 0;
    for (const chapter of CHAPTERS) for (const found of save.story.chapters[chapter.id]?.memories ?? []) if (found) count++;
    return count;
}

function metaMet(model, meta) {
    const save = model.save;
    switch (meta.kind) {
        case 'bestAll': return ORIGINAL_LEVEL_IDS.every(id => (save.libre.best[id] ?? 0) >= meta.meters);
        case 'masteryAll': return ORIGINAL_LEVEL_IDS.every(id => save.libre.masteryAll[id] === true);
        case 'chapter': return save.story.chapters[meta.id]?.done === true;
        case 'ending': return save.story.endingSeen;
        case 'memoriesAll': return countMemories(save) >= MEMORY_TOTAL;
        case 'zenSeconds': return save.stats.zenSeconds >= meta.seconds;
        case 'trickKinds': return model.index.trickKinds.every(kind => save.stats.trickKinds.includes(kind));
        case 'level': return save.profile.level >= meta.level;
        case 'medal': return medalCount(save, meta.tier) >= (meta.count ?? 1);
        case 'lifetime': return (save.lifetime?.[meta.key] ?? 0) >= meta.value;
        default: return false;
    }
}

function unlockAchievement(model, achievement) {
    if (model.save.achievements[achievement.id] !== undefined) return null;
    model.save.achievements[achievement.id] = stamp(model);
    model.dirty = true;
    const xp = addXp(model, achievement.xp, 'achievements');
    model.run?.achievements.push(achievement.id);
    return { kind: 'achievement', id: achievement.id, name: achievement.name, xp, hidden: achievement.hidden === true };
}

function checkMetaAchievements(model) {
    const effects = [];
    for (const achievement of ACHIEVEMENTS) {
        if (!achievement.meta || model.save.achievements[achievement.id] !== undefined) continue;
        if (!featuresAllow(achievement.requires, model.features) || !metaMet(model, achievement.meta)) continue;
        const effect = unlockAchievement(model, achievement);
        if (effect) effects.push(effect);
    }
    return effects;
}

export function achievementList(model) {
    return ACHIEVEMENTS.filter(a => featuresAllow(a.requires, model.features) || model.save.achievements[a.id] !== undefined)
        .map(a => {
            const at = model.save.achievements[a.id];
            const unlocked = at !== undefined;
            const masked = a.hidden && !unlocked;
            return { id: a.id, name: masked ? '???' : a.name, text: masked ? 'Un succès discret.' : a.text,
                xp: a.xp, hidden: a.hidden === true, unlocked, at: unlocked ? at : null };
        });
}

// Commits every persistent consequence (meta achievements → XP → cosmetics →
// biomes) until stable. Idempotent. Returns effects for the UI.
function settle(model) {
    const effects = [];
    for (let pass = 0; pass < 4; pass++) {
        const achievements = checkMetaAchievements(model);
        const cosmetics = grantCosmetics(model);
        const biomes = grantBiomes(model);
        effects.push(...achievements);
        for (const id of cosmetics) effects.push({ kind: 'unlock', id });
        for (const id of biomes) effects.push({ kind: 'biome', levelId: id });
        if (!achievements.length && !cosmetics.length && !biomes.length) break;
    }
    return effects;
}

// ---------------------------------------------------------------- missions
function missionEligible(model, mission) {
    if (!featuresAllow(mission.requires, model.features)) return false;
    if (mission.tier > tierForLevel(model.save.profile.level)) return false;
    if (mission.biome && !model.save.unlocks.biomes.includes(mission.biome)) return false;
    return true;
}

function hash32(a, b) {
    let h = (a ^ Math.imul((b + 0x9e3779b9) | 0, 0x85ebca6b)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
}

function pickMission(model, slot, exclude) {
    const missions = model.save.missions;
    const others = missions.active.filter((entry, index) => index !== slot && entry && !entry.done);
    const taken = new Set([...others.map(entry => entry.id), ...exclude]);
    let base = MISSIONS.filter(m => missionEligible(model, m) && !taken.has(m.id) && !missions.done.includes(m.id));
    let echo = false;
    if (!base.length) {
        // Pool exhausted: completed tier II–IV missions return as « échos » (XP only, 50 %).
        base = MISSIONS.filter(m => m.tier >= 2 && missionEligible(model, m) && !taken.has(m.id) && missions.done.includes(m.id));
        echo = true;
    }
    if (!base.length) return null;
    const otherDefs = others.map(entry => missionById(entry.id)).filter(Boolean);
    const hasBiome = otherDefs.some(m => m.biome), hasMech = otherDefs.some(isMechanicMission),
        hasCumul = otherDefs.some(m => m.scope === 'cumul');
    let candidates = base.filter(m => !(m.biome && hasBiome) && !(isMechanicMission(m) && hasMech) && !(m.scope === 'cumul' && hasCumul));
    if (!candidates.length) candidates = base;
    const topTier = Math.max(...candidates.map(m => m.tier));
    if (!otherDefs.some(m => m.tier === topTier)) candidates = candidates.filter(m => m.tier === topTier);
    const fresh = candidates.filter(m => !missions.backOfQueue.includes(m.id));
    let chosen;
    if (fresh.length) {
        chosen = fresh[hash32(model.save.seed, missions.draws) % fresh.length];
        missions.draws++;
    } else {
        chosen = candidates.slice().sort((a, b) => missions.backOfQueue.indexOf(a.id) - missions.backOfQueue.indexOf(b.id))[0];
    }
    missions.backOfQueue = missions.backOfQueue.filter(id => id !== chosen.id);
    return { id: chosen.id, best: 0, idleRuns: 0, done: false, echo };
}

// Fills empty/completed slots (never during a run). Returns the new mission ids.
export function drawMissions(model) {
    if (model.run) return [];
    const missions = model.save.missions;
    const drawn = [];
    for (let slot = 0; slot < MISSION_SLOTS; slot++) {
        const entry = missions.active[slot];
        if (entry && !entry.done) continue;
        const next = pickMission(model, slot, entry ? [entry.id] : []);
        if (next) {
            missions.active[slot] = next;
            drawn.push(next.id);
        } else {
            missions.active[slot] = null;
        }
    }
    missions.active = missions.active.filter(Boolean);
    if (drawn.length) model.dirty = true;
    return drawn;
}

// Free, unlimited, never mid-run; the swapped mission goes to the back of the queue.
export function swapMission(model, slot) {
    const missions = model.save.missions;
    const entry = missions.active[slot];
    if (model.run || !entry || entry.done) return { ok: false, id: entry?.id ?? null };
    const next = pickMission(model, slot, [entry.id]);
    if (!next) return { ok: false, id: entry.id };
    missions.backOfQueue = [...missions.backOfQueue.filter(id => id !== entry.id), entry.id];
    missions.active[slot] = next;
    model.dirty = true;
    return { ok: true, previous: entry.id, id: next.id };
}

function missionProgress(model, slot) {
    const entry = model.save.missions.active[slot];
    const mission = entry && missionById(entry.id);
    if (!mission) return 0;
    const running = model.run?.missions.find(r => r.slot === slot);
    if (running) return running.st.progress;
    return mission.scope === 'cumul' ? model.save.missions.cumul[mission.id]?.progress ?? 0 : 0;
}

export function missionCards(model) {
    return model.save.missions.active.map((entry, slot) => {
        const mission = missionById(entry.id);
        const target = mission.goal.target;
        const reward = mission.reward && !entry.echo ? cosmeticById(mission.reward) : null;
        const biome = mission.biome ? biomeById(mission.biome) : null;
        return {
            slot, id: mission.id, tier: mission.tier, scope: mission.scope, scopeLabel: SCOPE_LABELS[mission.scope],
            text: mission.text, biome: mission.biome ?? null, biomeName: biome?.name ?? null,
            progress: entry.done ? target : Math.min(target, Math.floor(missionProgress(model, slot))), target,
            best: Math.min(target, Math.floor(entry.best)), done: entry.done, echo: entry.echo,
            xp: missionXp(mission, entry.echo),
            reward: reward ? { id: reward.id, slot: reward.slot, name: reward.name } : null,
            hint: entry.idleRuns >= HINT_IDLE_RUNS ? mission.hint : null
        };
    });
}

function missionXp(mission, echo) {
    const xp = MISSION_XP[mission.tier];
    return echo ? Math.round(xp * ECHO_XP_RATIO) : xp;
}

function completeMission(model, running) {
    const save = model.save;
    const entry = save.missions.active[running.slot];
    const mission = running.mission;
    running.done = true;
    entry.done = true;
    entry.best = mission.goal.target;
    const xp = addXp(model, missionXp(mission, entry.echo), 'missions');
    if (!entry.echo && !save.missions.done.includes(mission.id)) save.missions.done.push(mission.id);
    if (mission.scope === 'cumul') delete save.missions.cumul[mission.id];
    model.run.completed.push(mission.id);
    model.dirty = true;
    return { kind: 'missionComplete', slot: running.slot, id: mission.id, text: mission.text, tier: mission.tier, xp,
        reward: entry.echo ? null : mission.reward ?? null, echo: entry.echo };
}

// ---------------------------------------------------------------- run lifecycle
export function beginRun(model, { mode = 'libre', levelId = null, chapterId = null, x = 0, t = 0 } = {}) {
    if (model.run) finishRun(model, { reason: 'dispose' });
    const runMode = MODES.includes(mode) ? mode : 'libre';
    const save = model.save;
    // Voyage (R2b): one continuous descent from `chapterId` to the end. The
    // current chapter / level advance on every `chapter:end`.
    const chapter = runMode === 'voyage' ? resolveChapter(chapterId, levelId) : null;
    const startX = Number.isFinite(x) ? x : 0, startT = Number.isFinite(t) ? t : 0;
    const runLevel = chapter ? chapter.levelId : levelId;
    const run = {
        mode: runMode, levelId: runLevel, chapterId: chapter?.id ?? null,
        inert: runMode === 'zen',
        startX, startT, lastT: 0, maxX: 0,
        chapter: chapter?.id ?? null, chapterT0: startT, segment: { levelId: runLevel, startX },
        levels: runLevel ? [runLevel] : [], visited: chapter ? [chapter.id] : [], chapters: [],
        ending: false, epilogue: false,
        xpBefore: save.profile.xp, levelBefore: save.profile.level,
        xp: { distance: 0, mastery: 0, combo: 0, missions: 0, chapter: 0, memories: 0, achievements: 0, medals: 0, records: 0 },
        bestMultiplier: 0, bestBankPoints: 0, mastery: 0, flips: 0, wipeouts: 0, challengeIds: [],
        missions: [], achievementState: new Map(),
        completed: [], achievements: [], memories: [], unlocks: [], biomes: []
    };
    if (!run.inert) {
        save.missions.active.forEach((entry, slot) => {
            const mission = missionById(entry.id);
            if (!mission || entry.done) return;
            let st;
            if (mission.scope === 'cumul') {
                const stored = save.missions.cumul[mission.id] ?? (save.missions.cumul[mission.id] = { progress: 0, set: [] });
                st = stored;
            } else {
                st = createGoalState();
            }
            run.missions.push({ slot, mission, st, done: false, startProgress: st.progress, shown: Math.floor(st.progress) });
        });
        for (const list of model.index.achievementsByType.values()) {
            for (const achievement of list) {
                if (save.achievements[achievement.id] === undefined && !run.achievementState.has(achievement.id)) {
                    run.achievementState.set(achievement.id, createGoalState());
                }
            }
        }
    }
    model.run = run;
    return run;
}

function stepMissions(model, run, type, payload, effects) {
    for (let i = 0; i < run.missions.length; i++) {
        const running = run.missions[i];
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
            (effects ??= []).push({ kind: 'missionProgress', slot: running.slot, id: mission.id, text: mission.text,
                progress: shown, target: mission.goal.target });
        }
    }
    return effects;
}

function stepAchievementList(model, run, list, type, payload, effects) {
    if (!list) return effects;
    for (let i = 0; i < list.length; i++) {
        const achievement = list[i];
        const st = run.achievementState.get(achievement.id);
        if (!st || st.progress >= achievement.goal.target) continue;
        if (achievement.mode && achievement.mode !== run.mode) continue;
        if (!stepGoal(achievement.goal, st, type, payload, run)) continue;
        if (st.progress >= achievement.goal.target) {
            const effect = unlockAchievement(model, achievement);
            if (effect) {
                (effects ??= []).push(effect);
                for (const item of grantCosmetics(model)) effects.push({ kind: 'unlock', id: item });
            }
        }
    }
    return effects;
}

function onMemory(model, run, payload) {
    const chapter = chapterById(payload?.chapterId);
    const index = payload?.index;
    if (!chapter || !Number.isInteger(index) || index < 0 || index >= chapter.memories) return null;
    const story = model.save.story;
    const state = story.chapters[chapter.id];
    const first = !state.memories[index];
    state.memories[index] = true;
    model.save.stats.memories = countMemories(model.save);
    const key = `${chapter.id}:m${index}`;
    let xp = 0;
    if (!story.claimed.includes(key)) {
        story.claimed.push(key);
        xp = addXp(model, MEMORY_XP, 'memories');
    }
    run.memories.push(key);
    model.dirty = true;
    return { kind: 'memory', chapterId: chapter.id, index, xp, first };
}

function onChapterEnd(model, run, payload) {
    const chapter = chapterById(payload?.chapterId);
    if (!chapter || run.chapters.some(entry => entry.chapterId === chapter.id)) return null;   // once per run
    const story = model.save.story;
    const state = story.chapters[chapter.id];
    if (Array.isArray(payload.memories)) {
        for (let i = 0; i < state.memories.length; i++) if (payload.memories[i] === true) state.memories[i] = true;
        model.save.stats.memories = countMemories(model.save);
    }
    const first = !state.done;
    state.done = true;
    if (chapter.ending && !story.endingSeen) {
        story.endingSeen = true;
        run.ending = true;
    }
    let xp = 0;
    if (!story.claimed.includes(chapter.id)) {
        story.claimed.push(chapter.id);
        xp = addXp(model, chapter.firstXp, 'chapter');
    }
    // Segment time: only for the chapter being ridden (entered at its start in this run).
    const t = Number(payload.t);
    const current = run.chapter === chapter.id;
    let seconds = current && Number.isFinite(t) && t > run.chapterT0 ? t - run.chapterT0 : Number(payload.seconds);
    seconds = Number.isFinite(seconds) && seconds > 0 && current ? Math.round(seconds * 10) / 10 : 0;
    const previous = state.bestSeconds;
    const newBest = seconds > 0 && (previous === 0 || seconds < previous);
    if (newBest) state.bestSeconds = seconds;
    const index = CHAPTERS.indexOf(chapter);
    const next = CHAPTERS[index + 1] ?? null;
    if (current) {
        // Continuous descent: the next segment starts here.
        run.chapter = next?.id ?? null;
        run.chapterT0 = Number.isFinite(t) ? t : run.lastT;
        if (next) {
            run.levelId = next.levelId;
            run.segment = { levelId: next.levelId, startX: Number.isFinite(payload.x) ? payload.x : run.maxX };
            if (!run.levels.includes(next.levelId)) run.levels.push(next.levelId);
            if (!run.visited.includes(next.id)) run.visited.push(next.id);
        }
    }
    const found = state.memories.filter(Boolean).length;
    const entry = { chapterId: chapter.id, seconds, bestSeconds: state.bestSeconds, newBest: newBest && previous > 0,
        memoriesFound: found, memoriesTotal: chapter.memories, xp, first };
    run.chapters.push(entry);
    model.dirty = true;
    return { kind: 'chapterComplete', ...entry, numeral: chapter.numeral, title: chapter.title,
        arrival: chapter.arrival, ending: chapter.ending === true, next: next?.id ?? null };
}

function resolveChapter(chapterId, levelId) {
    if (typeof chapterId === 'number') return CHAPTERS[chapterId] ?? null;
    return chapterById(chapterId) ?? (chapterId == null ? CHAPTERS.find(c => c.levelId === levelId) ?? null : null);
}

// Epilogue tableau: ending seen and all fifteen memories.
export function epilogueAvailable(model) {
    return model.save.story.endingSeen && countMemories(model.save) >= MEMORY_TOTAL;
}

function epilogueEffect(model, run, before, effects) {
    if (before || !epilogueAvailable(model)) return effects;
    run.epilogue = true;
    (effects ??= []).push({ kind: 'epilogue' });
    return effects;
}

// Chapter I is always open; each next chapter opens when the previous one is done.
export function isChapterUnlocked(model, chapterId) {
    const index = CHAPTERS.findIndex(c => c.id === chapterId);
    if (index < 0) return false;
    return index === 0 || model.save.story.chapters[CHAPTERS[index - 1].id].done === true;
}

// Where « Continuer le voyage » starts: the first unlocked chapter not yet done (null when all are done).
export function resumeChapter(model) {
    return CHAPTERS.find(c => !model.save.story.chapters[c.id].done && isChapterUnlocked(model, c.id))?.id ?? null;
}

export function markEpilogueSeen(model) {
    if (!epilogueAvailable(model) || model.save.story.epilogueSeen) return false;
    model.save.story.epilogueSeen = true;
    model.dirty = true;
    return true;
}

// Single entry point for the bus: `bus.on('*', (p, type) => applyEvent(model, type, p))`.
export function applyEvent(model, type, payload) {
    if (type === 'run:start') {
        beginRun(model, payload ?? {});
        return EMPTY;
    }
    const run = model.run;
    if (!run) return EMPTY;
    if (type === 'run:end') return [{ kind: 'runReport', report: finishRun(model, payload) }];
    if (payload) {
        if (typeof payload.t === 'number' && payload.t > run.lastT) run.lastT = payload.t;
        if (typeof payload.x === 'number' && payload.x > run.maxX) run.maxX = payload.x;
    }
    if (run.inert) return EMPTY;
    let effects = null;
    switch (type) {
        case 'combo:bank':
            if (payload?.multiplier > run.bestMultiplier) run.bestMultiplier = Math.min(5, payload.multiplier);
            if (payload?.points > run.bestBankPoints) run.bestBankPoints = Math.floor(payload.points);
            break;
        case 'mastery:complete':
            run.mastery |= (payload?.flag ?? 0) & MASTERY_ALL;
            // Flow V4: a Libre run challenge (meta/Challenges.js) behind the bit.
            if (challengeById(payload?.challengeId) && !run.challengeIds.includes(payload.challengeId)
                && run.challengeIds.length < CHALLENGE_COUNT) run.challengeIds.push(payload.challengeId);
            break;
        case 'trick': {
            if (payload?.kind === 'flip') run.flips += Math.max(0, Math.floor(payload.turns) || 0);
            const kind = trickKindOf(payload);
            if (TRICK_IDS.has(kind) && featuresAllow(TRICK_KINDS.find(t => t.kind === kind)?.requires, model.features)
                && !model.save.stats.trickKinds.includes(kind)) {
                model.save.stats.trickKinds.push(kind);
                model.dirty = true;
            }
            countLifetime(model.save.lifetime, type, payload);
            break;
        }
        case 'flow:start':
        case 'flow:end':
        case 'gap:clear':
        case 'obstacle:clear':
            countLifetime(model.save.lifetime, type, payload);
            break;
        case 'wipeout':
            run.wipeouts++;
            break;
        case 'memory:found':
            if (run.mode === 'voyage') {
                const before = epilogueAvailable(model);
                const effect = onMemory(model, run, payload);
                if (effect) (effects ??= []).push(effect);
                effects = epilogueEffect(model, run, before, effects);
            }
            break;
        case 'chapter:end':
            if (run.mode === 'voyage') {
                const before = epilogueAvailable(model);
                const effect = onChapterEnd(model, run, payload);
                if (effect) {
                    (effects ??= []).push(effect);
                    effects.push(...settle(model));
                    effects = epilogueEffect(model, run, before, effects);
                }
            }
            break;
        default:
            break;
    }
    effects = stepMissions(model, run, type, payload, effects);
    effects = stepAchievementList(model, run, model.index.achievementsByType.get(type), type, payload, effects);
    effects = stepAchievementList(model, run, model.index.achievementsByType.get('*'), type, payload, effects);
    return effects ?? EMPTY;
}

const popcount3 = bits => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);

// ---------------------------------------------------------------- Flow V4 records, medals, challenges, lifetime
// In-run lifetime counters (Libre and Voyage; Zen is inert). Discrete events only.
function countLifetime(lifetime, type, payload) {
    if (!lifetime) return;
    switch (type) {
        case 'trick':
            lifetime.tricks++;
            if (payload?.kind === 'flip' && payload.direction === 'back') lifetime.backFlips++;
            if (payload?.kind === 'flip' && payload.turns > lifetime.maxTurns) lifetime.maxTurns = Math.floor(payload.turns);
            break;
        case 'flow:start': lifetime.flows++; break;
        case 'flow:end': if (payload?.seconds > 0) lifetime.flowSeconds = Math.round((lifetime.flowSeconds + payload.seconds) * 10) / 10; break;
        case 'gap:clear': lifetime.chasms++; if (payload?.close === true) lifetime.closeCalls++; break;
        case 'obstacle:clear': lifetime.hazards++; if (payload?.close === true) lifetime.closeCalls++; break;
        default: break;
    }
}

const recordLine = (value, previous) => ({ value, previous, delta: value - previous,
    isNew: value > previous && value > 0, first: !(previous > 0) && value > 0 });

function runTrick(raw) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) return null;
    return { name: raw.name.trim().slice(0, 64), points: Math.max(0, Math.floor(Number(raw.points) || 0)),
        turns: Math.max(0, Math.floor(Number(raw.turns) || 0)) };
}

// Next medal above `score` (the results card's « prochaine médaille »), or null.
export function nextMedal(score) {
    const next = MEDALS.find(medal => medal.score > (Number(score) || 0));
    return next ? { tier: next.tier, name: next.name, score: next.score, remaining: next.score - Math.floor(Number(score) || 0) } : null;
}

// Libre run end: records of the level, its medal, the record-run seed (ghost),
// and the skill XP (first time each medal tier on the level, a beaten score record).
function commitRecords(model, run, info, { distance, seconds, bestMultiplier }, report) {
    const save = model.save;
    const record = save.records[run.levelId] ?? (save.records[run.levelId] = emptyRecord());
    const score = Math.max(0, Math.floor(Number(info.score) || 0));
    const time = Math.round(Math.max(0, seconds) * 10) / 10;
    const bankPoints = Math.max(run.bestBankPoints, Math.floor(Number(info.bestBank?.points) || 0));
    const trick = runTrick(info.bestTrick);
    const seed = Number.isFinite(Number(info.seed)) ? Number(info.seed) >>> 0 : 0;
    const records = {
        score: recordLine(score, record.score),
        distance: recordLine(distance, record.distance),
        seconds: recordLine(time, record.seconds),
        combo: recordLine(bestMultiplier, record.combo),
        comboPoints: recordLine(bankPoints, record.comboPoints),
        trick: { name: trick?.name ?? null, points: trick?.points ?? 0, previousName: record.trick?.name ?? null,
            previous: record.trick?.points ?? 0, delta: (trick?.points ?? 0) - (record.trick?.points ?? 0),
            isNew: !!trick && trick.points > (record.trick?.points ?? 0), first: !!trick && !record.trick }
    };
    if (records.score.isNew) {
        record.score = score;
        // The record run (best score) keeps its seed: « Défier mon record » / the ghost.
        record.seed = seed;
        record.ghost = false;   // the bridge sets it once the trace is stored
        record.ghostDistance = distance;
        report.recordRun = seed > 0;
        if (!records.score.first) addXp(model, RECORD_XP, 'records');
    }
    if (records.distance.isNew) record.distance = distance;
    if (records.seconds.isNew) record.seconds = time;
    if (records.combo.isNew) record.combo = bestMultiplier;
    if (records.comboPoints.isNew) record.comboPoints = bankPoints;
    if (records.trick.isNew) record.trick = trick;
    record.runs++;
    record.at = stamp(model);
    const tier = medalForScore(score);
    const previous = record.medal;
    if (tier > previous) {
        record.medal = tier;
        let xp = 0;
        for (const medal of MEDALS) if (medal.tier > previous && medal.tier <= tier) xp += medal.xp;
        addXp(model, xp, 'medals');
    }
    report.medal = { tier, name: MEDAL_NAMES[tier] || null, previous, previousName: MEDAL_NAMES[previous] || null,
        best: Math.max(tier, previous), isNew: tier > previous, next: nextMedal(score) };
    report.records = records;
    report.anyRecord = ['score', 'distance', 'seconds', 'combo', 'comboPoints', 'trick']
        .some(key => records[key].isNew && !records[key].first);
    model.dirty = true;
}

// Challenge ids completed this run: the `mastery:complete {challengeId}` events,
// plus the summary's list (both come from the same runtime). At most 3, known ids.
function doneChallenges(run, info) {
    const ids = [...run.challengeIds];
    if (Array.isArray(info.challenges)) {
        for (const entry of info.challenges) {
            if (ids.length >= CHALLENGE_COUNT) break;
            if (entry?.done === true && challengeById(entry.id) && !ids.includes(entry.id)) ids.push(entry.id);
        }
    }
    return ids;
}

function challengeXp(run, info, mastery) {
    const ids = doneChallenges(run, info);
    if (!ids.length) return popcount3(mastery) * MASTERY_XP;   // legacy mastery (no challenge ids)
    let xp = 0;
    for (const id of ids) xp += CHALLENGE_XP[challengeById(id).tier] ?? 0;
    return xp + (ids.length >= CHALLENGE_COUNT ? CHALLENGE_SET_XP : 0);
}

function runChallenges(run, info) {
    if (run.mode !== 'libre') return [];
    const done = doneChallenges(run, info);
    const list = Array.isArray(info.challenges) ? info.challenges.filter(entry => challengeById(entry?.id)).slice(0, CHALLENGE_COUNT)
        : done.map(id => ({ id, done: true }));
    return list.map(entry => {
        const def = challengeById(entry.id);
        const isDone = done.includes(def.id);
        const target = def.goal.target;
        return { id: def.id, label: def.label, type: def.type, tier: def.tier, done: isDone,
            progress: isDone ? target : Math.max(0, Math.min(target, Math.floor(Number(entry.progress) || 0))), target,
            xp: CHALLENGE_XP[def.tier] ?? 0 };
    });
}

function commitLifetime(save, run, info, report, seconds) {
    const lifetime = save.lifetime;
    lifetime.libreRuns++;
    lifetime.stormRuns++;
    lifetime.stormSeconds = Math.round((lifetime.stormSeconds + seconds) * 10) / 10;
    if (seconds > lifetime.longestStorm) lifetime.longestStorm = Math.round(seconds * 10) / 10;
    if (report.reason === 'storm') lifetime.stormCatches++;
    lifetime.perfects += Math.max(0, Math.floor(Number(info.perfects) || 0));
    const done = report.challenges.filter(entry => entry.done).length;
    lifetime.challenges += done;
    if (done >= CHALLENGE_COUNT) lifetime.challengeSets++;
    const score = Math.max(0, Math.floor(Number(info.score) || 0));
    if (score > lifetime.bestScore) lifetime.bestScore = score;
}

function recordView(record) {
    if (!record) return null;
    return { score: record.score, distance: record.distance, seconds: record.seconds, combo: record.combo,
        comboPoints: record.comboPoints, trick: record.trick ? { ...record.trick } : null, medal: record.medal,
        medalName: MEDAL_NAMES[record.medal] || null, seed: record.seed, ghost: record.ghost === true,
        ghostDistance: record.ghostDistance, runs: record.runs };
}

// Bridge command after the ghost trace of the record run was stored.
export function markGhost(model, levelId, seed) {
    const record = model.save.records?.[levelId];
    if (!record || !(seed > 0) || record.seed !== (seed >>> 0)) return false;
    record.ghost = true;
    model.dirty = true;
    return true;
}

export function levelRecord(model, levelId) {
    return recordView(model.save.records?.[levelId] ?? null);
}

// Ends the run: run XP (distance capped, mastery, best combo), stats, bests,
// meta achievements, unlocks, idle counters and new mission draws.
export function finishRun(model, summary = {}) {
    const run = model.run;
    if (!run) return null;
    const save = model.save;
    const info = summary ?? {};
    const reason = info.reason ?? 'quit';
    if (run.mode === 'voyage' && reason === 'arrival' && run.chapter && chapterById(run.chapter)?.ending) {
        // Safety net: the final arrival completes the last chapter even if its `chapter:end` was missed.
        const before = epilogueAvailable(model);
        if (onChapterEnd(model, run, { chapterId: run.chapter, t: Number.isFinite(info.t) ? info.t : run.lastT,
            x: Number.isFinite(info.x) ? info.x : run.maxX })) epilogueEffect(model, run, before, null);
    }
    const distance = Math.max(0, Math.floor(Math.max(Number(info.distance) || 0, run.maxX)));
    const seconds = Math.max(0, Number(info.seconds) || 0, run.lastT - run.startT);
    const report = {
        mode: run.mode, levelId: run.levelId, chapterId: run.chapterId, reason,
        distance, seconds, score: Number(info.score) || 0, coins: Number(info.coins) || 0,
        best: save.libre.best[run.levelId] ?? 0, newBest: false, bestMultiplier: 0, mastery: 0,
        xp: { ...run.xp, total: 0 }, xpBefore: run.xpBefore, xpAfter: run.xpBefore,
        levelBefore: run.levelBefore, levelAfter: run.levelBefore, levelUp: false, stars: save.profile.stars,
        missions: [], completedMissions: [], achievements: [], memories: [], unlocks: [], biomes: [], newMissions: [],
        chapter: null, chapters: [], nextChapter: null, arrival: false, ending: false, epilogue: false,
        // Flow V4 (Libre): records {score, distance, seconds, combo, comboPoints, trick}, medal, challenges, seed.
        records: null, medal: null, challenges: [], seed: 0, recordRun: false, anyRecord: false, ghost: false
    };
    if (run.inert) {
        // Zen: nothing is awarded. Only the hidden cumulative time is tracked.
        save.stats.zenSeconds = Math.min(1e12, save.stats.zenSeconds + seconds);
        model.dirty = true;
        checkMetaAchievements(model);   // A16 « Silence » (0 XP), revealed later in the Carnet
        model.run = null;
        report.xpAfter = save.profile.xp;
        report.levelAfter = save.profile.level;
        return report;
    }
    const bestMultiplier = Math.min(5, Math.max(run.bestMultiplier, Number(info.bestBank?.multiplier) || 0));
    const mastery = (run.mastery | (Number(info.mastery) || 0)) & MASTERY_ALL;
    addXp(model, Math.min(DISTANCE_XP_CAP, Math.floor(distance / DISTANCE_XP_METERS)), 'distance');
    if (run.mode === 'libre') addXp(model, challengeXp(run, info, mastery), 'mastery');
    addXp(model, comboXp(bestMultiplier), 'combo');

    const stats = save.stats;
    stats.runs++;
    stats.distance = Math.min(1e12, stats.distance + distance);
    stats.playSeconds = Math.min(1e12, stats.playSeconds + seconds);
    stats.flips += run.flips;
    stats.wipeouts += run.wipeouts;
    stats.bestComboMultiplier = Math.max(stats.bestComboMultiplier, bestMultiplier);
    if (run.mode === 'libre' && run.levelId) {
        const previous = save.libre.best[run.levelId] ?? 0;
        if (distance > previous) {
            save.libre.best[run.levelId] = distance;
            report.newBest = previous > 0;
        }
        report.best = Math.max(previous, distance);
        if (bestMultiplier > (save.libre.bestCombo[run.levelId] ?? 0)) save.libre.bestCombo[run.levelId] = bestMultiplier;
        if (mastery === MASTERY_ALL) save.libre.masteryAll[run.levelId] = true;
        // Flow V4: records, medal and their skill XP (never raw score).
        commitRecords(model, run, info, { distance, seconds, bestMultiplier }, report);
    }
    // Flow V4: run challenges (Libre) and run-level lifetime stats.
    report.challenges = runChallenges(run, info);
    if (run.mode === 'libre') commitLifetime(save, run, info, report, seconds);
    report.seed = Number.isFinite(Number(info.seed)) ? Number(info.seed) >>> 0 : 0;
    for (const id of run.visited) save.story.chapters[id].runs++;

    for (const running of run.missions) {
        const entry = save.missions.active[running.slot];
        if (!entry || running.done) continue;
        const inScope = !running.mission.biome || run.levels.includes(running.mission.biome);
        if (!inScope) continue;
        entry.idleRuns = running.st.progress > running.startProgress ? 0 : entry.idleRuns + 1;
        entry.best = Math.max(entry.best, running.st.progress);
    }
    report.missions = missionCards(model);
    settle(model);
    report.completedMissions = [...run.completed];
    report.achievements = [...run.achievements];
    report.memories = [...run.memories];
    report.unlocks = [...run.unlocks];
    report.biomes = [...run.biomes];
    report.chapter = run.chapters.at(-1)?.chapterId ?? null;
    if (run.mode === 'voyage') {
        report.chapters = run.chapters.map(entry => ({ ...entry }));
        report.nextChapter = resumeChapter(model);
        report.arrival = reason === 'arrival';
        report.ending = run.ending;
        report.epilogue = run.epilogue;
    }
    report.bestMultiplier = bestMultiplier;
    report.mastery = mastery;
    report.xp = { ...run.xp, total: save.profile.xp - run.xpBefore };
    model.run = null;
    report.newMissions = drawMissions(model);
    report.xpAfter = save.profile.xp;
    report.levelAfter = save.profile.level;
    report.levelUp = report.levelAfter > report.levelBefore;
    report.stars = save.profile.stars;
    model.dirty = true;
    return report;
}

// ---------------------------------------------------------------- menu commands
// Retro achievements (A09 from legacy bests), unlocks, gated missions, draws.
export function reconcile(model) {
    const effects = [];
    const missions = model.save.missions;
    if (!model.run) {
        const before = missions.active.length;
        missions.active = missions.active.filter(entry => {
            const mission = missionById(entry.id);
            return mission && (entry.done || (featuresAllow(mission.requires, model.features)
                && (!mission.biome || model.save.unlocks.biomes.includes(mission.biome) || biomeMet(model, biomeById(mission.biome)))));
        });
        if (missions.active.length !== before) model.dirty = true;
    }
    effects.push(...settle(model));
    if (!model.run) for (const id of drawMissions(model)) effects.push({ kind: 'mission', id });
    return effects;
}

export function setOption(model, key, value) {
    if (model.run && key === 'openAll') return false;
    if (key === 'openAll') {
        if (value !== true) return false;   // unlocks are never removed
        model.save.unlocks.openAll = true;
        model.dirty = true;
        reconcile(model);
        return true;
    }
    if (!OPTION_KEYS.has(key) || typeof value !== 'boolean') return false;
    model.save.options[key] = value;
    model.dirty = true;
    return true;
}

export function openAllHorizons(model) {
    return setOption(model, 'openAll', true);
}

export function setName(model, name) {
    const value = typeof name === 'string' ? name.trim().slice(0, 24) : '';
    model.save.profile.name = value || 'Voyageur';
    model.dirty = true;
    return model.save.profile.name;
}

// « Nouveau voyage »: resets story only. XP, cosmetics, achievements, biomes
// and claimed first-time rewards are kept (no double XP on replay).
export function resetStory(model) {
    if (model.run) return false;
    const story = model.save.story;
    for (const chapter of CHAPTERS) {
        // Best times are records (like Libre bests): kept.
        const bestSeconds = story.chapters[chapter.id]?.bestSeconds ?? 0;
        story.chapters[chapter.id] = { done: false, memories: new Array(chapter.memories).fill(false), runs: 0, bestSeconds };
    }
    story.endingSeen = false;
    story.epilogueSeen = false;
    model.dirty = true;
    return true;
}

// Chapter select + story texts for the UI (plain JSON, rebuilt on demand).
export function storySnapshot(model) {
    const save = model.save;
    const story = save.story;
    const memories = countMemories(save);
    const available = epilogueAvailable(model);
    return {
        enabled: model.features.voyage,
        heroine: STORY.heroine,
        premise: [...STORY.premise],
        chapters: CHAPTERS.map(c => {
            const state = story.chapters[c.id];
            const found = state.memories.filter(Boolean).length;
            return { id: c.id, numeral: c.numeral, title: c.title, levelId: c.levelId, biomeName: biomeById(c.levelId)?.name ?? null,
                time: c.time, acts: c.acts, introduces: [...c.introduces], arrival: c.arrival, ending: c.ending === true,
                unlocked: isChapterUnlocked(model, c.id), completed: state.done, done: state.done,
                memoriesFound: found, memoriesTotal: c.memories, memories: found, memoryCount: c.memories,
                memorySlots: [...state.memories], bestSeconds: state.bestSeconds > 0 ? state.bestSeconds : null, runs: state.runs,
                firstXp: story.claimed.includes(c.id) ? 0 : c.firstXp };
        }),
        resume: resumeChapter(model),
        complete: CHAPTERS.every(c => story.chapters[c.id].done),
        endingSeen: story.endingSeen,
        ending: STORY.ending,
        epilogue: { available, seen: story.epilogueSeen, text: available ? STORY.epilogue : null },
        memories, memoryTotal: MEMORY_TOTAL
    };
}

export function metaSnapshot(model) {
    const save = model.save;
    const progress = levelProgress(save.profile.xp);
    return {
        profile: { name: save.profile.name, xp: save.profile.xp, level: progress.level, into: progress.into,
            needed: progress.needed, stars: progress.stars, capped: progress.capped, title: titleFor(progress.level, progress.stars) },
        missions: missionCards(model),
        biomes: biomeList(model),
        equipped: { ...save.cosmetics.equipped },
        unseen: save.cosmetics.unseen.length,
        story: storySnapshot(model),
        achievements: { unlocked: Object.keys(save.achievements).length,
            total: ACHIEVEMENTS.filter(a => featuresAllow(a.requires, model.features)).length },
        options: { ...save.options, openAll: save.unlocks.openAll },
        // Flow V4: medal thresholds, lifetime stats, star rewards (past level 20).
        medals: MEDALS.map(medal => ({ tier: medal.tier, id: medal.id, name: medal.name, score: medal.score })),
        lifetime: { ...save.lifetime },
        starRewards: starRewards().map(entry => ({ ...entry, reached: save.profile.stars >= entry.stars })),
        inRun: model.run !== null
    };
}

export { achievementById, missionById, cosmeticById, chapterById };
