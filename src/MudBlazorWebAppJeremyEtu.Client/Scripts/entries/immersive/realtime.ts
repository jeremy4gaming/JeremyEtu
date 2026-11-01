import { createImmersiveConnection, isConnected } from '../../immersive/realtime.ts';
import { HUB_URL } from '../../immersive/config.ts';
import { levelPresenceCounts } from '../../immersive/presence.ts';
import { reportIgnoredError } from '../../immersive/util.ts';
import { pickPlayerColor } from './color.ts';
import { state } from './context.ts';
import {
    clearRemotePlayers,
    getPlayerName,
    presenceFields,
    removeRemotePlayer,
    upsertRemotePlayer,
} from './players.ts';
import { sendState } from './sync.ts';

export async function initializeRealtime() {
    state.presence.color = pickPlayerColor();
    const connection = createImmersiveConnection(HUB_URL, {
        onPlayers: (players) => {
            clearRemotePlayers();
            if (Array.isArray(players)) {
                for (const player of players) {
                    upsertRemotePlayer(player);
                }
            }
        },
        onPlayerJoined: (player) => upsertRemotePlayer(player),
        onPlayerUpdated: (player) => upsertRemotePlayer(player),
        onPlayerLeft: (connectionId) => removeRemotePlayer(connectionId),
        onLevelPresence: (presence) => updateLevelPresence(presence),
        onReconnected: () => {
            void joinRealtimeLevel(true).catch((error) => reportIgnoredError('realtime.reconnect', error));
        },
        onClose: () => clearRemotePlayers(),
    });
    state.presence.connection = connection;

    try {
        await connection.start();
        if (state.presence.connection !== connection) {
            await connection.stop();
            return;
        }
        await connection.invoke('RequestLevelPresence');
        await joinRealtimeLevel(true);
    } catch (error) {
        reportIgnoredError('realtime.restore', error);
        state.hud.message = 'Multijoueur indisponible';
        await sendState();
    }
}

export async function joinRealtimeLevel(forceBroadcast: boolean = false) {
    const connection = state.presence.connection;
    if (!connection || !isConnected(connection) || !state.level.id) {
        return;
    }

    try {
        await connection.invoke('JoinLevel', state.level.id, getPlayerName(), state.presence.color);
        broadcastLocalPresence(forceBroadcast);
    } catch (error) {
        reportIgnoredError('realtime.join', error);
        state.hud.message = 'Connexion multijoueur perdue';
        await sendState();
    }
}

export function broadcastLocalPresence(force: boolean = false) {
    const connection = state.presence.connection;
    if (!connection || !isConnected(connection) || !state.level.id) {
        return;
    }

    const now = performance.now();
    if (!force && now - state.presence.lastBroadcastAt < state.presence.broadcastIntervalMs) {
        return;
    }

    state.presence.lastBroadcastAt = now;
    connection
        .send('UpdatePlayer', {
            connectionId: '',
            ...presenceFields(),
            updatedAtUtc: new Date().toISOString(),
        })
        .catch(() => {
            state.hud.message = 'Synchronisation multijoueur interrompue';
            void sendState().catch((error) => reportIgnoredError('state.send', error));
        });
}

export function stopRealtime() {
    clearRemotePlayers();
    const connection = state.presence.connection;
    state.presence.connection = null;
    if (!connection) {
        return;
    }

    connection.stop().catch(() => {});
}

function updateLevelPresence(presence: unknown) {
    state.level.presence = levelPresenceCounts(presence);
    void sendState().catch((error) => reportIgnoredError('state.send', error));
}
