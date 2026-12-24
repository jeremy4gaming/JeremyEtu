// The hub where the players of the two games see each other: `Features/Presence` on the server, name for name.
import { HubConnectionBuilder, HubConnectionState, type HubConnection } from '@microsoft/signalr';

/** `PlayerPresenceDto`: every value has been checked by the server. */
export interface PlayerPresence {
    connectionId: string;
    playerName: string;
    levelId: string;
    x: number;
    y: number;
    rotation: number;
    isAlive: boolean;
    isPaused: boolean;
    isLevelComplete: boolean;
    progress: number;
    attempts: number;
    color: string;
}

/** What a player tells the others: the server knows who speaks. */
export type LocalPresence = Omit<PlayerPresence, 'connectionId'>;

/** `LevelPresenceDto`. */
export interface LevelPresence {
    levelId: string;
    playerCount: number;
}

/** `IImmersiveGameClient`. */
export interface PresenceMessages {
    ReceivePlayers(players: readonly PlayerPresence[]): void;
    ReceivePlayerJoined(player: PlayerPresence): void;
    ReceivePlayerUpdated(player: PlayerPresence): void;
    ReceivePlayerLeft(connectionId: string): void;
    ReceiveLevelPresence(levels: readonly LevelPresence[]): void;
}

/** A connection to the hub, not started yet. */
export function presenceHub(messages: PresenceMessages) {
    const connection = new HubConnectionBuilder()
        .withUrl('/hubs/immersive')
        .withStatefulReconnect()
        .withAutomaticReconnect()
        .build();
    for (const [name, receive] of Object.entries(messages)) connection.on(name, receive);
    return connection;
}

export const isConnected = (connection: HubConnection | null): connection is HubConnection =>
    connection?.state === HubConnectionState.Connected;

/** Never started, or given up on after several tries to come back. */
export const isClosed = (connection: HubConnection) => connection.state === HubConnectionState.Disconnected;
