// @ts-check
// Connexion SignalR au hub Immersive : construction, liaison des événements et état.
// Le jeu décide quoi faire des messages ; ce module ne fait que les transporter.

import * as signalR from '@microsoft/signalr';

/**
 * @param {string} hubUrl
 * @param {{
 *   onPlayers: (players: unknown) => void,
 *   onPlayerJoined: (player: unknown) => void,
 *   onPlayerUpdated: (player: unknown) => void,
 *   onPlayerLeft: (connectionId: unknown) => void,
 *   onLevelPresence: (presence: unknown) => void,
 *   onReconnected: () => void,
 *   onClose: () => void
 * }} handlers
 */
export function createImmersiveConnection(hubUrl, handlers) {
    const connection = new signalR.HubConnectionBuilder()
        .withUrl(hubUrl)
        .withAutomaticReconnect()
        .build();

    connection.on('ReceivePlayers', players => handlers.onPlayers(players));
    connection.on('ReceivePlayerJoined', player => handlers.onPlayerJoined(player));
    connection.on('ReceivePlayerUpdated', player => handlers.onPlayerUpdated(player));
    connection.on('ReceivePlayerLeft', connectionId => handlers.onPlayerLeft(connectionId));
    connection.on('ReceiveLevelPresence', presence => handlers.onLevelPresence(presence));
    connection.onreconnected(() => handlers.onReconnected());
    connection.onclose(() => handlers.onClose());
    return connection;
}

/** @param {signalR.HubConnection | null | undefined} connection */
export function isConnected(connection) {
    return !!connection && connection.state === signalR.HubConnectionState.Connected;
}
