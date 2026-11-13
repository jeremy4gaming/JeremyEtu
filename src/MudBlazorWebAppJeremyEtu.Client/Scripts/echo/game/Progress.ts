// Campaign progress for Journey Next: best results and stars per level. Pure logic with an
// injected storage (localStorage in the game, a mock in tests), so a corrupt or denied
// storage always falls back to a usable in-memory progress. Nothing is ever locked:
// the gallery stays open, stars only reward replays.
//
// One star per finished level, one for all its memories, one for no checkpoint return.
const PROGRESS_KEY = 'journey-next:progress:v1';

interface BestResult {
    score: number;
    time: number;
    memories: number;
    deaths: number;
    wins: number;
    letters: string;
}
export interface ProgressEntry {
    best: BestResult;
    stars: number;
    // Identifiants des cages libérées (cumulés sur toutes les parties) et coupe d'éclats : 0 aucune, 1 bronze, 2 argent, 3 or.
    rescued: string[];
    cup: number;
}
export interface Progress {
    levels: Record<string, ProgressEntry>;
}
export interface RunResult {
    score?: number;
    time?: number;
    memories?: number;
    deaths?: number;
    memoryTotal?: number;
    letters?: string | string[];
    rescued?: string[];
    shards?: number;
    shardTotal?: number;
}
export interface Medals {
    gold: number;
    silver: number;
    bronze: number;
}

const blankBest = (): BestResult => ({ score: 0, time: 0, memories: 0, deaths: 0, wins: 0, letters: '' });

function normalizeEntry(value: unknown): ProgressEntry {
    if (!value || typeof value !== 'object') return { best: blankBest(), stars: 0, rescued: [], cup: 0 };
    const entry = value as { best?: Partial<BestResult>; stars?: unknown; rescued?: unknown; cup?: unknown };
    const best = { ...blankBest(), ...entry.best };
    return {
        best: {
            score: Math.max(0, Math.floor(Number(best.score) || 0)),
            time: Math.max(0, Number(best.time) || 0),
            memories: Math.max(0, Math.floor(Number(best.memories) || 0)),
            deaths: Math.max(0, Math.floor(Number(best.deaths) || 0)),
            wins: Math.max(0, Math.floor(Number(best.wins) || 0)),
            letters: String(best.letters ?? '').slice(0, 4),
        },
        stars: Math.max(0, Math.min(3, Math.floor(Number(entry.stars) || 0))),
        rescued: Array.isArray(entry.rescued)
            ? [...new Set(entry.rescued.filter((id): id is string => typeof id === 'string' && id.length < 64))]
            : [],
        cup: Math.max(0, Math.min(3, Math.floor(Number(entry.cup) || 0))),
    };
}

export function blankProgress(): Progress {
    return { levels: {} };
}

export function loadProgress(storage: Pick<Storage, 'getItem'> | null | undefined): Progress {
    try {
        const raw = JSON.parse(storage?.getItem(PROGRESS_KEY) ?? 'null');
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return blankProgress();
        const levels: Record<string, ProgressEntry> = {};
        for (const [id, entry] of Object.entries(raw.levels ?? {})) {
            if (typeof id === 'string' && id.length < 64) levels[id] = normalizeEntry(entry);
        }
        return { levels };
    } catch {
        return blankProgress();
    }
}

export function saveProgress(progress: Progress, storage: Pick<Storage, 'setItem'> | null | undefined) {
    try {
        storage?.setItem(PROGRESS_KEY, JSON.stringify(progress));
    } catch {
        /* Private browsing: the session progress is enough. */
    }
    return progress;
}

// Stars earned by one finished run: arrival, every memory, no return to a checkpoint.
export function starsForRun({ memories = 0, deaths = 0, memoryTotal = 3 }: RunResult = {}) {
    return 1 + (memories >= Math.max(1, memoryTotal) ? 1 : 0) + (deaths <= 0 ? 1 : 0);
}

// Prisonniers libérés (cumul) et meilleure coupe d'éclats.
function mergeCollection(entry: ProgressEntry, result: RunResult) {
    entry.rescued = [...new Set([...entry.rescued, ...(result.rescued ?? [])])];
    entry.cup = Math.max(entry.cup, cupFor(result.shards ?? 0, result.shardTotal ?? 0));
}

export function recordResult(progress: Progress, levelId: string, result: RunResult = {}) {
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
    mergeCollection(entry, result);
    progress.levels[levelId] = entry;
    return entry;
}

export function starsFor(progress: Progress, levelId: string) {
    return normalizeEntry(progress.levels[levelId]).stars;
}

export function totalStars(progress: Progress, levelIds: string[] = []) {
    return levelIds.reduce((sum, id) => sum + starsFor(progress, id), 0);
}

export function formatTime(seconds: number) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '—';
    return `${Math.floor(seconds / 60)} min ${String(Math.floor(seconds % 60)).padStart(2, '0')} s`;
}

export const formatStars = (count: number) => '★'.repeat(count) + '☆'.repeat(Math.max(0, 3 - count));

// Time-trial medal for a finished run: thresholds are in seconds, the fastest medal wins.
export function medalFor(seconds: number, medals: Medals | null | undefined) {
    if (!medals || !Number.isFinite(seconds) || seconds <= 0) return null;
    if (seconds <= medals.gold) return 'or';
    if (seconds <= medals.silver) return 'argent';
    if (seconds <= medals.bronze) return 'bronze';
    return null;
}

// Coupe d'éclats : bronze à 50 % des éclats du niveau, argent à 75 %, or à 95 %.
export function cupFor(shards: number, total: number) {
    if (!(total > 0)) return 0;
    const share = shards / total;
    return share >= 0.95 ? 3 : share >= 0.75 ? 2 : share >= 0.5 ? 1 : 0;
}

export const totalRescued = (progress: Progress) =>
    Object.values(progress.levels).reduce((sum, entry) => sum + normalizeEntry(entry).rescued.length, 0);

const finished = (progress: Progress, id: string) => normalizeEntry(progress.levels[id]).best.wins > 0;

// Déblocages : Marées après Jardins ; Orage après Marées et 8 prisonniers ; une cadence après le niveau de son monde.
// La galerie n'applique pas encore ces verrous (il manque la plaque drapée) : la règle est prête et testée.
export function isUnlocked(progress: Progress, id: string) {
    if (id === 'marees') return finished(progress, 'jardins');
    if (id === 'orage') return finished(progress, 'marees') && totalRescued(progress) >= 8;
    const cadence: Record<string, string> = {
        'cadence-aube': 'jardins',
        'cadence-cuivre': 'marees',
        'cadence-verre': 'orage',
    };
    const world = cadence[id];
    return world ? finished(progress, world) : true;
}
