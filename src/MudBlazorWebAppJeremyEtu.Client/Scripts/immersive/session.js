// @ts-check
// Session Immersive : profil local et lecture de la session stockée.
// Le jeu décide quand écrire ou effacer le stockage ; ce module ne fait que les formats.

/** @param {string} displayName */
export function profileIdFor(displayName) {
    return displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'guest';
}

/** @param {string} displayName */
export function localProfile(displayName) {
    return {
        id: profileIdFor(displayName),
        displayName,
        bio: 'Session locale'
    };
}

/** @param {Pick<Storage, 'getItem'>} storage */
export function readStoredSession(storage) {
    const token = storage.getItem('immersive-token');
    const profile = storage.getItem('immersive-profile');
    return { token, profile: profile ? JSON.parse(profile) : null };
}
