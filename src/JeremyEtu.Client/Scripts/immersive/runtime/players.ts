import type { LocalPresence, PlayerPresence } from '../../shared/presence-hub.ts';
import { clearRemotes, removeRemote, updateRemotes, upsertRemote } from '../presence.ts';
import { courseId, state } from './context.ts';

export function localPresence(): LocalPresence {
    const { race, presence } = state;
    const { x, y, rotation } = race.now;
    return {
        playerName: getPlayerName(),
        levelId: courseId() ?? '',
        x,
        y,
        rotation,
        isAlive: race.phase !== 'crashed',
        isPaused: race.phase !== 'running',
        isLevelComplete: race.phase === 'finished',
        progress: race.progress,
        attempts: race.attempts,
        color: presence.color,
    };
}

export const getPlayerName = () => state.playerName || 'Invité';

/** The player, then the others: the page ranks them. */
export const getOnlinePlayers = () => [
    { ...localPresence(), isLocal: true },
    ...Array.from(state.presence.remotePlayers.values(), ({ presence }) => presence),
];

export const upsertRemotePlayer = (player: PlayerPresence) =>
    upsertRemote(state.presence.remotePlayers, state.view.picture?.scene, player);

export function updateRemotePlayers(delta: number) {
    const { open } = state.level;
    if (open) updateRemotes(state.presence.remotePlayers, open.course, delta);
}

export const removeRemotePlayer = (connectionId: string) => removeRemote(state.presence.remotePlayers, connectionId);

export const clearRemotePlayers = () => clearRemotes(state.presence.remotePlayers);
