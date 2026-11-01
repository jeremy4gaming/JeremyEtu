import { isAlive, isFinished, isRaceRunning } from '../../immersive/race-phase.ts';
import {
    clearRemotes,
    removeRemote,
    sortedOnlinePlayers,
    updateRemotes,
    upsertRemote,
} from '../../immersive/presence.ts';
import type { PresenceData } from '../../immersive/meshes.ts';
import { state } from './context.ts';

export function presenceFields() {
    const race = state.race;
    return {
        playerName: getPlayerName(),
        levelId: state.level.id || '',
        x: race.physics.x,
        y: race.physics.y,
        rotation: race.rotationZ,
        isAlive: isAlive(race),
        isPaused: !isRaceRunning(race),
        isLevelComplete: isFinished(race),
        mode: race.mode,
        progress: race.progress,
        attempts: race.attempts,
        color: state.presence.color,
    };
}

export function getPlayerName() {
    return state.session.profile?.displayName || 'Invite';
}

export function getOnlinePlayers() {
    return sortedOnlinePlayers(
        {
            connectionId: state.presence.connection?.connectionId || 'local',
            ...presenceFields(),
            isLocal: true,
        },
        state.presence.remotePlayers
    );
}

export function upsertRemotePlayer(player: unknown) {
    upsertRemote(
        state.presence.remotePlayers,
        state.view.scene,
        player as PresenceData | null | undefined,
        state.presence.connection?.connectionId
    );
}

export function updateRemotePlayers(delta: number) {
    updateRemotes(state.presence.remotePlayers, delta);
}

export function removeRemotePlayer(connectionId: unknown) {
    removeRemote(state.presence.remotePlayers, state.view.scene, connectionId as string);
}

export function clearRemotePlayers() {
    clearRemotes(state.presence.remotePlayers, state.view.scene);
}
