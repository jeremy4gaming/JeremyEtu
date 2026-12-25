// The other players of the course. Without them, the robots race: nothing here ever holds the game back.
import { isClosed, isConnected, presenceHub } from '../../shared/presence-hub.ts';
import { reportIgnoredError } from '../report.ts';
import { courseId, state } from './context.ts';
import { clearRemotePlayers, getPlayerName, localPresence, removeRemotePlayer, upsertRemotePlayer } from './players.ts';
import { pushState } from './sync.ts';

export function initializeRealtime() {
    const connection = presenceHub({
        ReceivePlayers(players) {
            clearRemotePlayers();
            for (const player of players) upsertRemotePlayer(player);
        },
        ReceivePlayerJoined: upsertRemotePlayer,
        ReceivePlayerUpdated: upsertRemotePlayer,
        ReceivePlayerLeft: removeRemotePlayer,
        ReceiveLevelPresence(levels) {
            state.level.presence = Object.fromEntries(levels.map(({ levelId, playerCount }) => [levelId, playerCount]));
            pushState();
        },
    });
    connection.onreconnected(() => void joinRealtimeLevel());
    connection.onclose(() => {
        clearRemotePlayers();
        // The server stayed out of reach: the next course chosen tries again.
        if (state.presence.connection === connection) loseTheOthers();
    });
    state.presence.connection = connection;
    return joinRealtimeLevel();
}

/** Meets the players of the course on screen, after connecting if need be. */
export async function joinRealtimeLevel() {
    const { connection } = state.presence;
    const levelId = courseId();
    if (!connection || !levelId) return;

    try {
        if (isClosed(connection)) {
            await connection.start();
            // The page was left in the meantime.
            if (state.presence.connection !== connection) return await connection.stop();
        }
        if (!isConnected(connection)) return;
        if (state.notice === 'multiplayer') state.notice = null;
        // The server answers with the players of the course, and the number of players of each one.
        await connection.invoke('JoinLevel', levelId, getPlayerName(), state.presence.color);
        broadcastLocalPresence(true);
    } catch (error) {
        reportIgnoredError('realtime.join', error);
        if (state.presence.connection === connection) loseTheOthers();
    }
}

function loseTheOthers() {
    state.notice = 'multiplayer';
    state.level.presence = {};
    pushState();
}

export function broadcastLocalPresence(force = false) {
    const { connection, lastBroadcastAt, broadcastIntervalMs } = state.presence;
    const now = performance.now();
    if (!isConnected(connection) || !courseId() || (!force && now - lastBroadcastAt < broadcastIntervalMs)) return;
    state.presence.lastBroadcastAt = now;
    // A lost message is replaced by the next one; a lost connection has its own event.
    connection.send('UpdatePlayer', localPresence()).catch((error) => reportIgnoredError('realtime.send', error));
}

export function stopRealtime() {
    clearRemotePlayers();
    const { connection } = state.presence;
    state.presence.connection = null;
    connection?.stop().catch((error) => reportIgnoredError('realtime.stop', error));
}
