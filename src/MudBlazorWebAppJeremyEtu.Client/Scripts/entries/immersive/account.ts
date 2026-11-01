import {
    authFailureMessage,
    authSuccessMessage,
    persistAccount,
    persistLocalProfile,
    requestAuth,
} from '../../immersive/account.ts';
import { authHeaders } from '../../immersive/api.ts';
import { localProfile, readStoredSession } from '../../immersive/session.ts';
import { normalizePlayerName, reportIgnoredError } from '../../immersive/util.ts';
import { restoreEconomy } from './economy-store.ts';
import { state } from './context.ts';
import { broadcastLocalPresence, joinRealtimeLevel } from './realtime.ts';
import { sendState } from './sync.ts';

export function createAuthHeaders() {
    return authHeaders(state.session.token);
}

export async function restoreSession() {
    try {
        const session = readStoredSession(sessionStorage);
        state.session.token = session.token;
        state.session.profile = session.profile;
    } catch (error) {
        reportIgnoredError('session.restore', error);
        state.session.token = null;
        state.session.profile = null;
    }
    restoreEconomy();
}

export async function authenticate(payload: string) {
    const { mode, userName, password } = JSON.parse(payload);
    const auth = await requestAuth(mode, userName, password);
    if (!auth) {
        state.hud.message = authFailureMessage(mode);
        await sendState();
        return;
    }

    state.session.token = auth.token;
    state.session.profile = auth.profile;
    persistAccount(sessionStorage, auth.token, auth.profile);
    state.hud.message = authSuccessMessage(mode, auth.profile.displayName);
    await joinRealtimeLevel(true);
    await sendState();
}

export async function setPlayerName(name: unknown) {
    const displayName = normalizePlayerName(name);
    state.session.token = null;
    state.session.profile = localProfile(displayName);
    persistLocalProfile(sessionStorage, state.session.profile);
    state.hud.message = `Nom du joueur: ${displayName}`;
    await joinRealtimeLevel(true);
    broadcastLocalPresence(true);
    await sendState();
}
