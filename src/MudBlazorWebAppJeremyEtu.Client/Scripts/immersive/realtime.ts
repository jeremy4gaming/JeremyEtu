// Connexion SignalR au hub Immersive : construction, liaison des événements et état.
// Le jeu décide quoi faire des messages ; ce module ne fait que les transporter.

import * as signalR from '@microsoft/signalr';

export function createImmersiveConnection(
    hubUrl: string,
    handlers: {
        onPlayers: (players: unknown) => void;
        onPlayerJoined: (player: unknown) => void;
        onPlayerUpdated: (player: unknown) => void;
        onPlayerLeft: (connectionId: unknown) => void;
        onLevelPresence: (presence: unknown) => void;
        onReconnected: () => void;
        onClose: () => void;
    }
) {
    const connection = new signalR.HubConnectionBuilder()
        .withUrl(hubUrl)
        .withStatefulReconnect()
        .withAutomaticReconnect()
        .build();

    connection.on('ReceivePlayers', (players) => handlers.onPlayers(players));
    connection.on('ReceivePlayerJoined', (player) => handlers.onPlayerJoined(player));
    connection.on('ReceivePlayerUpdated', (player) => handlers.onPlayerUpdated(player));
    connection.on('ReceivePlayerLeft', (connectionId) => handlers.onPlayerLeft(connectionId));
    connection.on('ReceiveLevelPresence', (presence) => handlers.onLevelPresence(presence));
    connection.onreconnected(() => handlers.onReconnected());
    connection.onclose(() => handlers.onClose());
    return connection;
}

export function isConnected(connection: signalR.HubConnection | null | undefined) {
    return !!connection && connection.state === signalR.HubConnectionState.Connected;
}
