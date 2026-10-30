// @ts-check
// Campaign progress for Journey Next: best results and stars per level. Pure logic with an
// injected storage (localStorage in the game, a mock in tests), so a corrupt or denied
// storage always falls back to a usable in-memory progress. Nothing is ever locked:
// the gallery stays open, stars only reward replays.
//
// One star per finished level, one for all its memories, one for no checkpoint return.
export const PROGRESS_KEY = 'journey-next:progress:v1';

const blankBest = () => ({ score: 0, time: 0, memories: 0, deaths: 0, wins: 0, letters: '' });

function normalizeEntry(value) {
    if (!value || typeof value !== 'object') return { best: blankBest(), stars: 0 };
    const best = { ...blankBest(), ...value.best };
    return {
        best: {
            score: Math.max(0, Math.floor(Number(best.score) || 0)),
            time: Math.max(0, Number(best.time) || 0),
            memories: Math.max(0, Math.floor(Number(best.memories) || 0)),
            deaths: Math.max(0, Math.floor(Number(best.deaths) || 0)),
            wins: Math.max(0, Math.floor(Number(best.wins) || 0)),
            letters: String(best.letters ?? '').slice(0, 4)
        },
        stars: Math.max(0, Math.min(3, Math.floor(Number(value.stars) || 0)))
    };
}

export function blankProgress() { return { levels: {} }; }

export function loadProgress(storage) {
    try {
        const raw = JSON.parse(storage?.getItem(PROGRESS_KEY) ?? 'null');
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return blankProgress();
        const levels = {};
        for (const [id, entry] of Object.entries(raw.levels ?? {})) {
            if (typeof id === 'string' && id.length < 64) levels[id] = normalizeEntry(entry);
        }
        return { levels };
    } catch {
        return blankProgress();
    }
}

export function saveProgress(progress, storage) {
    try { storage?.setItem(PROGRESS_KEY, JSON.stringify(progress)); }
    catch { /* Private browsing: the session progress is enough. */ }
    return progress;
}

// Stars earned by one finished run: arrival, every memory, no return to a checkpoint.
export function starsForRun({ memories = 0, deaths = 0, memoryTotal = 3 } = {}) {
    return 1 + (memories >= Math.max(1, memoryTotal) ? 1 : 0) + (deaths <= 0 ? 1 : 0);
}

export function recordResult(progress, levelId, result = {}) {
    const entry = normalizeEntry(progress.levels[levelId]);
    const best = entry.best;
    const deaths = Math.max(0, Math.floor(Number(result.deaths) || 0));
    const firstWin = best.wins <= 0;
    best.wins++;
    best.score = Math.max(best.score, Math.max(0, Math.floor(Number(result.score) || 0)));
    const time = Number(result.time);
    if (Number.isFinite(time) && time > 0 && (best.time <= 0 || time < best.time)) best.time = time;
    best.memories = Math.max(best.memories, Math.max(0, Math.floor(Number(result.memories) || 0)));
    const run = Array.isArray(result.letters) ? result.letters.join('') : String(result.letters ?? '');
    if (run.length > best.letters.length) best.letters = run.slice(0, 4);
    best.deaths = firstWin ? deaths : Math.min(best.deaths, deaths);
    entry.stars = Math.max(entry.stars, starsForRun(result));
    progress.levels[levelId] = entry;
    return entry;
}

export function starsFor(progress, levelId) {
    return normalizeEntry(progress.levels[levelId]).stars;
}

export function totalStars(progress, levelIds = []) {
    return levelIds.reduce((sum, id) => sum + starsFor(progress, id), 0);
}

export function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '—';
    return `${Math.floor(seconds / 60)} min ${String(Math.floor(seconds % 60)).padStart(2, '0')} s`;
}

export const formatStars = count => '★'.repeat(count) + '☆'.repeat(Math.max(0, 3 - count));

// Time-trial medal for a finished run: thresholds are in seconds, the fastest medal wins.
export function medalFor(seconds, medals) {
    if (!medals || !Number.isFinite(seconds) || seconds <= 0) return null;
    if (seconds <= medals.gold) return 'or';
    if (seconds <= medals.silver) return 'argent';
    if (seconds <= medals.bronze) return 'bronze';
    return null;
}
