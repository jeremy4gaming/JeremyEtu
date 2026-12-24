import type { JourneyLevel } from './state.ts';

// Level discovery and loading: levels live in the server database and are served by the API.
export async function fetchJson(url: string): Promise<unknown> {
    let response: Response;
    try {
        response = await fetch(url);
    } catch {
        throw new Error('le serveur ne répond pas. Vérifie ta connexion.');
    }
    if (!response.ok) throw new Error(`le serveur a répondu par une erreur ${response.status}.`);
    if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('le serveur a renvoyé une réponse inattendue.');
    }
    return response.json();
}

/** What the menus show of a landscape: the scenes load the rest. */
export type LevelSummary = Pick<JourneyLevel, 'id' | 'name' | 'accentColor' | 'difficulty'> & { subtitle: string };

export const loadLevels = async () => (await fetchJson('/api/journey/levels')) as LevelSummary[];

/** What a scene cannot do without. */
export const isCompleteLevel = (level: Partial<JourneyLevel> | null): level is JourneyLevel =>
    !!level?.id && !!level.terrain?.length && !!level.pickups && Number(level.length) > 0;

export async function loadLevel(id: string): Promise<JourneyLevel> {
    const level = (await fetchJson(`/api/journey/levels/${encodeURIComponent(id)}`)) as Partial<JourneyLevel> | null;
    if (!isCompleteLevel(level) || level.id !== id)
        throw new Error(`Les données du paysage « ${id} » sont incomplètes.`);
    return level;
}

/** The landscapes of a Voyage, each one once. */
export async function loadLevelsById(ids: readonly string[]) {
    const levels = await Promise.all([...new Set(ids)].map(loadLevel));
    return new Map(levels.map((level) => [level.id, level]));
}
