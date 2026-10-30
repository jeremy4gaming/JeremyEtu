// @ts-check
// Level discovery and loading: server API when available, static manifest otherwise.
/**
 * @param {string} url
 * @returns {Promise<unknown>}
 */
export async function fetchJson(url) {
    /** @type {Response} */
    let response;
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
/**
 * @param {import('./State.js').JourneyState} state
 * @returns {Promise<Partial<import('./State.js').JourneyLevel>[]>}
 */
export async function loadLevels(state) {
    /** @type {Response | undefined} */
    let response;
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
    // Standalone client: discover levels from the static manifest (kept in sync by tests/journey-levels.test.mjs).
    const manifest = /** @type {{ levels?: string[] } | null} */ (await fetchJson('/journey-levels/index.json'));
    if (!Array.isArray(manifest?.levels) || manifest.levels.length === 0) {
        throw new Error('Le manifeste des niveaux statiques est vide ou invalide.');
    }
    const levels = await Promise.all(manifest.levels.map((/** @type {string} */ id) => fetchJson(`/journey-levels/${encodeURIComponent(id)}.json`)));
    return /** @type {Partial<import('./State.js').JourneyLevel>[]} */ (levels).map(({ id, name, subtitle, biome, difficulty, accentColor }) =>
        ({ id, name, subtitle, biome, difficulty, accentColor }));
}

/**
 * @param {import('./State.js').JourneyState} state
 * @param {string} id
 */
export function levelUrl(state, id) {
    return state.usesServerApi
        ? `/api/journey/levels/${encodeURIComponent(id)}`
        : `/journey-levels/${encodeURIComponent(id)}.json`;
}

// Minimal schema check applied before a level replaces the current scene.
/** @param {import('./State.js').JourneyLevel} level */
export function isCompleteLevel(level) {
    return !(!level.terrain?.length || !level.pickups || !Number.isFinite(level.length) || level.length <= 0);
}

// Voyage (R2b): full level documents for a sequence, fetched once per distinct id
// (same URLs as selectLevel). Returns Map<id, level> for Sequence.createSequence.
/**
 * @param {import('./State.js').JourneyState} state
 * @param {string[]} ids
 * @returns {Promise<Map<string, import('./State.js').JourneyLevel>>}
 */
export async function loadLevelsById(state, ids) {
    const unique = [...new Set(ids)];
    const levels = await Promise.all(unique.map(async id => {
        const level = /** @type {import('./State.js').JourneyLevel | null} */ (await fetchJson(levelUrl(state, id)));
        if (!level || level.id !== id || !isCompleteLevel(level)) {
            throw new Error(`Les données du biome « ${id} » sont incomplètes.`);
        }
        return level;
    }));
    return new Map(unique.map((id, index) => [id, levels[index]]));
}
