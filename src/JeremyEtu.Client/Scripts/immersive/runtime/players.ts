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
        isAlive: race.phase !== 'crashed' && race.phase !== 'stopped',
        isPaused: race.phase !== 'running',
        isLevelComplete: race.phase === 'finished',
        progress: race.progress,
        attempts: race.attempts,
        color: presence.color,
    };
}

export const getPlayerName = () => state.playerName || 'Invité';

export function upsertRemotePlayer(player: PlayerPresence) {
    const { presence, race, view } = state;
    const before = presence.remotePlayers.get(player.connectionId)?.presence;
    if (race.phase === 'running' && player.isLevelComplete && before?.isLevelComplete === false) race.beatenBy += 1;
    upsertRemote(presence.remotePlayers, view.picture?.scene, player);
}

export function updateRemotePlayers(delta: number) {
    const { open } = state.level;
    if (open) updateRemotes(state.presence.remotePlayers, open.course, delta);
}

export const removeRemotePlayer = (connectionId: string) => removeRemote(state.presence.remotePlayers, connectionId);

export const clearRemotePlayers = () => clearRemotes(state.presence.remotePlayers);
