// The name that the other players and the ranking show. Empty until the player chooses one.
import { reportIgnoredError } from '../report.ts';
import { state } from './context.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { sendState } from './sync.ts';

const STORAGE_KEY = 'immersive-name';
/** The server cuts there too (Features/PlayerName.cs). */
const LONGEST = 32;

const tidy = (name: string | null) => (name ?? '').trim().slice(0, LONGEST);

export function restorePlayerName() {
    try {
        state.playerName = tidy(localStorage.getItem(STORAGE_KEY));
    } catch (error) {
        reportIgnoredError('name.restore', error);
    }
}

export async function setPlayerName(name: string) {
    state.playerName = tidy(name);
    try {
        localStorage.setItem(STORAGE_KEY, state.playerName);
    } catch (error) {
        reportIgnoredError('name.save', error);
    }
    broadcastLocalPresence(true);
    await sendState();
}
