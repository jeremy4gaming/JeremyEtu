import type { JourneyLevel } from './State.ts';
import { required } from '../../shared/required.ts';

// Level discovery and loading: levels live in the server database and are served by the API.
export async function fetchJson(url: string): Promise<unknown> {
    let response: Response;
    try {
        response = await fetch(url);
    } catch {
        throw new Error(`Connexion impossible : ${url}`);
    }
    if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
    if (!response.headers.get('content-type')?.includes('application/json')) {
        throw new Error(`${url} n’a pas renvoyé du JSON. Lancez le projet serveur.`);
    }
    return response.json();
}

export async function loadLevels(): Promise<Partial<JourneyLevel>[]> {
    return (await fetchJson('/api/journey/levels')) as Partial<JourneyLevel>[];
}

export function levelUrl(id: string) {
    return `/api/journey/levels/${encodeURIComponent(id)}`;
}

// Minimal schema check applied before a level replaces the current scene.
export function isCompleteLevel(level: JourneyLevel) {
    return !(!level.terrain?.length || !level.pickups || !Number.isFinite(level.length) || level.length <= 0);
}

// Voyage (R2b): full level documents for a sequence, fetched once per distinct id
// (same URLs as selectLevel). Returns Map<id, level> for Sequence.createSequence.
export async function loadLevelsById(ids: string[]): Promise<Map<string, JourneyLevel>> {
    const unique = [...new Set(ids)];
    const levels = await Promise.all(
        unique.map(async (id) => {
            const level = (await fetchJson(levelUrl(id))) as JourneyLevel | null;
            if (!level || level.id !== id || !isCompleteLevel(level)) {
                throw new Error(`Les données du biome « ${id} » sont incomplètes.`);
            }
            return level;
        })
    );
    return new Map(unique.map((id, index) => [id, required(levels[index], 'levels[index]')]));
}
