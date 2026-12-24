// The name that the other players and the ranking show. Empty until the player chooses one.
import { normalizePlayerName, reportIgnoredError } from '../util.ts';
import { state } from './context.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { sendState } from './sync.ts';

const STORAGE_KEY = 'immersive-name';

export function restorePlayerName() {
    try {
        state.playerName = normalizePlayerName(localStorage.getItem(STORAGE_KEY));
    } catch (error) {
        reportIgnoredError('name.restore', error);
    }
}

export async function setPlayerName(name: unknown) {
    state.playerName = normalizePlayerName(name);
    try {
        localStorage.setItem(STORAGE_KEY, state.playerName);
    } catch (error) {
        reportIgnoredError('name.save', error);
    }
    broadcastLocalPresence(true);
    await sendState();
}
