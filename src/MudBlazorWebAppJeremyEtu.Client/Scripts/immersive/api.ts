// Contrats HTTP de l'API /api/game utilisés par Immersive : construction des requêtes.
// Fonctions pures : l'appelant fournit les valeurs lues dans l'état et envoie la requête.

export function scoreAccuracy(attempts: number) {
    return Math.max(0, 100 - (attempts - 1) * 5);
}

export function buildScorePayload({
    profile,
    level,
    attempts,
    progress,
}: {
    profile?: { id?: string; displayName?: string } | null;
    level?: { metadata?: { id?: string; name?: string; difficulty?: number } } | null;
    attempts: number;
    progress: number;
}) {
    return {
        playerId: profile?.id || 'guest',
        playerName: profile?.displayName || 'Guest',
        levelId: level?.metadata?.id || 'unknown',
        levelName: level?.metadata?.name || 'Unknown',
        attempts,
        accuracy: scoreAccuracy(attempts),
        percentage: progress,
        stars: Math.max(1, level?.metadata?.difficulty || 1),
    };
}

export function authHeaders(token: string | null | undefined): Record<string, string> {
    return token ? { Authorization: `Bearer ${token}` } : {};
}
