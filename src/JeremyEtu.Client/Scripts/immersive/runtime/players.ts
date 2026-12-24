import type { LocalPresence, PlayerPresence } from '../../shared/presence-hub.ts';
import { isAlive, isFinished, isRaceRunning } from '../race-phase.ts';
import { clearRemotes, removeRemote, updateRemotes, upsertRemote } from '../presence.ts';
import { state } from './context.ts';

export function localPresence(): LocalPresence {
    const { race, level, presence } = state;
    return {
        playerName: getPlayerName(),
        levelId: level.id ?? '',
        x: race.physics.x,
        y: race.physics.y,
        rotation: race.rotationZ,
        isAlive: isAlive(race),
        isPaused: !isRaceRunning(race),
        isLevelComplete: isFinished(race),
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
    upsertRemote(state.presence.remotePlayers, state.view.scene, player);

export const updateRemotePlayers = (delta: number) => updateRemotes(state.presence.remotePlayers, delta);

export const removeRemotePlayer = (connectionId: string) =>
    removeRemote(state.presence.remotePlayers, state.view.scene, connectionId);

export const clearRemotePlayers = () => clearRemotes(state.presence.remotePlayers, state.view.scene);
