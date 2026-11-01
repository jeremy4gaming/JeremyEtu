// Session Immersive : profil local et lecture de la session stockée.
// Le jeu décide quand écrire ou effacer le stockage ; ce module ne fait que les formats.
import type { SessionProfile } from './state.ts';

export function profileIdFor(displayName: string) {
    return (
        displayName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'guest'
    );
}

export function localProfile(displayName: string) {
    return {
        id: profileIdFor(displayName),
        displayName,
        bio: 'Session locale',
    };
}

export function readStoredSession(storage: Pick<Storage, 'getItem'>): {
    token: string | null;
    profile: SessionProfile | null;
} {
    const token = storage.getItem('immersive-token');
    const profile = storage.getItem('immersive-profile');
    return { token, profile: profile ? JSON.parse(profile) : null };
}
