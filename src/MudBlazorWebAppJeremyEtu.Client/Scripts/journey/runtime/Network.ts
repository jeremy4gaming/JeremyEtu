// SignalR presence (not authoritative): join per level, broadcast the local
// rider, mirror remote riders. Everything degrades silently to offline play.
import * as THREE from 'three/webgpu';
import * as signalR from '@microsoft/signalr';
import { createRider } from '../Rider.ts';
import type { Material, Mesh, Object3D } from 'three/webgpu';
import type { JourneyState } from './State.ts';

export interface RemotePlayer {
    connectionId: string;
    playerName?: string;
    levelId: string;
    x: number;
    y: number;
    rotation: number;
    isPaused?: boolean;
    isLevelComplete?: boolean;
}
export interface RemoteRider {
    group: Object3D;
    x: number;
    y: number;
    rotation: number;
}
export interface LevelPresence {
    levelId: string;
    playerCount: number;
}

export async function connect(state: JourneyState) {
    if (!state.connection) {
        const connection = new signalR.HubConnectionBuilder()
            .withUrl('/hubs/immersive')
            .withStatefulReconnect()
            .withAutomaticReconnect()
            .build();
        state.connection = connection;
        connection.on('ReceivePlayers', (players: RemotePlayer[] | null) => {
            clearRemotes(state);
            for (const player of players || []) upsertRemote(state, player);
        });
        connection.on('ReceivePlayerJoined', (player: RemotePlayer) => upsertRemote(state, player));
        connection.on('ReceivePlayerUpdated', (player: RemotePlayer) => upsertRemote(state, player));
        connection.on('ReceivePlayerLeft', (id: string) => removeRemote(state, id));
        connection.on('ReceiveLevelPresence', (presence: LevelPresence[] | null) => {
            state.online = Math.max(
                1,
                (presence || []).find((item) => item.levelId === `journey-${state.level?.id}`)?.playerCount || 1
            );
        });
        connection.onreconnected(() => {
            void join(state);
        });
        connection.onclose(() => {
            clearRemotes(state);
            state.online = 1;
        });
        try {
            await connection.start();
        } catch {
            state.connection = null;
            connection.stop().catch(() => {});
            return;
        }
    }
    await join(state);
}

export async function join(state: JourneyState) {
    const connection = state.connection;
    if (!connection || connection.state !== signalR.HubConnectionState.Connected || !state.level) return;
    try {
        await connection.invoke('JoinLevel', `journey-${state.level.id}`, state.playerName, '#ffe6b6');
        await connection.invoke('RequestLevelPresence');
        broadcast(state);
    } catch {
        /* Continue playing offline. */
    }
}

export function broadcast(state: JourneyState) {
    const connection = state.connection;
    if (!connection || connection.state !== signalR.HubConnectionState.Connected || !state.level) return;
    connection
        .send('UpdatePlayer', {
            connectionId: '',
            playerName: state.playerName,
            levelId: `journey-${state.level.id}`,
            x: state.x,
            y: state.y,
            rotation: state.rider?.rotation.z || 0,
            isAlive: true,
            isPaused: !state.playing,
            isLevelComplete: state.finished,
            mode: 'journey',
            progress: Math.min(100, Math.floor(state.x / 10)),
            attempts: 0,
            color: '#ffe6b6',
            updatedAtUtc: new Date().toISOString(),
        })
        .catch(() => {});
}

function upsertRemote(state: JourneyState, player: RemotePlayer) {
    if (!state.scene || !state.level || !state.assets || player.levelId !== `journey-${state.level.id}`) return;
    let remote = state.remote.get(player.connectionId);
    if (!remote) {
        const group = createRider('#c6eff7', state.assets.rider);
        group.position.set(player.x, player.y + 0.12, 1.1);
        group.scale.setScalar(1.24);
        state.scene.add(group);
        remote = { group, x: player.x, y: player.y, rotation: 0 };
        state.remote.set(player.connectionId, remote);
    }
    remote.x = player.x;
    remote.y = player.y;
    remote.rotation = player.rotation;
    remote.group.visible = !player.isPaused && !player.isLevelComplete;
    state.online = 1 + state.remote.size;
}

function removeRemote(state: JourneyState, id: string) {
    const remote = state.remote.get(id);
    if (remote?.group) {
        remote.group.traverse((object) => {
            if (object.userData['ownedMaterial']) ((object as Mesh).material as Material).dispose();
        });
        state.scene?.remove(remote.group);
    }
    state.remote.delete(id);
    state.online = 1 + state.remote.size;
}

export function clearRemotes(state: JourneyState) {
    for (const id of [...state.remote.keys()]) removeRemote(state, id);
}

// Per rendered frame: ease remote riders toward their last broadcast pose.
// Flow V4: also drives the local ghost of the best run (runtime/Ghost.js,
// installed by the orchestrator as state.ghostUpdate; recording + playback).
export function updateRemotes(state: JourneyState, delta: number) {
    state.ghostUpdate?.(state, delta);
    for (const remote of state.remote.values()) {
        if (!remote.group) continue;
        remote.group.position.x = THREE.MathUtils.lerp(remote.group.position.x, remote.x, Math.min(1, delta * 9));
        remote.group.position.y = THREE.MathUtils.lerp(remote.group.position.y, remote.y, Math.min(1, delta * 9));
        remote.group.rotation.z = THREE.MathUtils.lerp(
            remote.group.rotation.z,
            remote.rotation,
            Math.min(1, delta * 8)
        );
        remote.group.userData['animate']?.(
            state.environment?.shared.time.value ?? 0,
            state.speed,
            Math.abs(remote.rotation) < 0.8,
            0,
            0,
            delta
        );
    }
}

export async function disconnect(state: JourneyState) {
    const connection = state.connection;
    if (connection) {
        state.connection = null;
        await connection.stop().catch(() => {});
    }
}
