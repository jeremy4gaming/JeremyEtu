import type { JourneyLevel, JourneyState } from './State.ts';

// Level discovery and loading: server API when available, static manifest otherwise.
export async function fetchJson(url: string): Promise<unknown> {
    let response: Response;
    try {
        response = await fetch(url);
    } catch {
        throw new Error(`Connexion impossible : ${url}`);
    }
    if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
    if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error(`${url} n’a pas renvoyé du JSON. Lancez le projet serveur ou vérifiez les niveaux statiques.`);
    }
    return response.json();
}

// Sets state.usesServerApi, which also decides level URLs and multiplayer presence.
export async function loadLevels(state: JourneyState): Promise<Partial<JourneyLevel>[]> {
    let response: Response | undefined;
    try {
        response = await fetch('/api/journey/levels');
    } catch {
        // The standalone WebAssembly client can run without the game server.
    }
    if (response?.ok && response.headers.get('content-type')?.includes('application/json')) {
        const levels = await response.json();
        state.usesServerApi = true;
        return levels;
    }
    state.usesServerApi = false;
    // Standalone client: discover levels from the static manifest (generated from the server App_Data by tools/sync-journey-levels.ts).
    const manifest = await fetchJson('/journey-levels/index.json') as { levels?: string[] } | null;
    if (!Array.isArray(manifest?.levels) || manifest.levels.length === 0) {
        throw new Error('Le manifeste des niveaux statiques est vide ou invalide.');
    }
    const levels = await Promise.all(manifest.levels.map((id: string) => fetchJson(`/journey-levels/${encodeURIComponent(id)}.json`)));
    return (levels as Partial<JourneyLevel>[]).map(({ id, name, subtitle, biome, difficulty, accentColor }) =>
        ({ id, name, subtitle, biome, difficulty, accentColor })) as Partial<JourneyLevel>[];
}

export function levelUrl(state: JourneyState, id: string) {
    return state.usesServerApi
        ? `/api/journey/levels/${encodeURIComponent(id)}`
        : `/journey-levels/${encodeURIComponent(id)}.json`;
}

// Minimal schema check applied before a level replaces the current scene.
export function isCompleteLevel(level: JourneyLevel) {
    return !(!level.terrain?.length || !level.pickups || !Number.isFinite(level.length) || level.length <= 0);
}

// Voyage (R2b): full level documents for a sequence, fetched once per distinct id
// (same URLs as selectLevel). Returns Map<id, level> for Sequence.createSequence.
export async function loadLevelsById(state: JourneyState, ids: string[]): Promise<Map<string, JourneyLevel>> {
    const unique = [...new Set(ids)];
    const levels = await Promise.all(unique.map(async id => {
        const level = await fetchJson(levelUrl(state, id)) as JourneyLevel | null;
        if (!level || level.id !== id || !isCompleteLevel(level)) {
            throw new Error(`Les données du biome « ${id} » sont incomplètes.`);
        }
        return level;
    }));
    return new Map(unique.map((id, index) => [id, levels[index]]));
}
