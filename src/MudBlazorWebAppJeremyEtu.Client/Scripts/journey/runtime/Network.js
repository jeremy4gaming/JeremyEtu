// @ts-check
// SignalR presence (not authoritative): join per level, broadcast the local
// rider, mirror remote riders. Everything degrades silently to offline play.
import * as THREE from 'three/webgpu';
import * as signalR from '@microsoft/signalr';
import { createRider } from '../Rider.js';

/**
 * @typedef {import('./State.js').JourneyState} JourneyState
 * @typedef {{ connectionId: string, playerName?: string, levelId: string, x: number, y: number, rotation: number,
 *   isPaused?: boolean, isLevelComplete?: boolean }} RemotePlayer
 * @typedef {{ group: import('three/webgpu').Object3D, x: number, y: number, rotation: number }} RemoteRider
 * @typedef {{ levelId: string, playerCount: number }} LevelPresence
 */

// JourneyState keeps these two fields opaque; this module is their only owner.
const connectionOf = (/** @type {JourneyState} */ state) => /** @type {import('@microsoft/signalr').HubConnection | null} */ (state.connection);
const remotesOf = (/** @type {JourneyState} */ state) => /** @type {Map<string, RemoteRider>} */ (state.remote);

/**
 * @param {JourneyState} state
 */
export async function connect(state) {
    if (!state.usesServerApi) return;
    if (!state.connection) {
        const connection = new signalR.HubConnectionBuilder().withUrl('/hubs/immersive').withAutomaticReconnect().build();
        state.connection = connection;
        connection.on('ReceivePlayers', /** @param {RemotePlayer[] | null} players */ players => {
            clearRemotes(state);
            for (const player of players || []) upsertRemote(state, player);
        });
        connection.on('ReceivePlayerJoined', /** @param {RemotePlayer} player */ player => upsertRemote(state, player));
        connection.on('ReceivePlayerUpdated', /** @param {RemotePlayer} player */ player => upsertRemote(state, player));
        connection.on('ReceivePlayerLeft', /** @param {string} id */ id => removeRemote(state, id));
        connection.on('ReceiveLevelPresence', /** @param {LevelPresence[] | null} presence */ presence => {
            state.online = Math.max(1, (presence || []).find(item => item.levelId === `journey-${state.level?.id}`)?.playerCount || 1);
        });
        connection.onreconnected(() => join(state));
        connection.onclose(() => { clearRemotes(state); state.online = 1; });
        try { await connection.start(); }
        catch { state.connection = null; connection.stop().catch(() => {}); return; }
    }
    await join(state);
}

/**
 * @param {JourneyState} state
 */
export async function join(state) {
    const connection = connectionOf(state);
    if (!connection || connection.state !== signalR.HubConnectionState.Connected || !state.level) return;
    try {
        await connection.invoke('JoinLevel', `journey-${state.level.id}`, state.playerName, '#ffe6b6');
        await connection.invoke('RequestLevelPresence');
        broadcast(state);
    } catch { /* Continue playing offline. */ }
}

/**
 * @param {JourneyState} state
 */
export function broadcast(state) {
    const connection = connectionOf(state);
    if (!connection || connection.state !== signalR.HubConnectionState.Connected || !state.level) return;
    connection.send('UpdatePlayer', {
        connectionId: '', playerName: state.playerName, levelId: `journey-${state.level.id}`,
        x: state.x, y: state.y, rotation: state.rider?.rotation.z || 0,
        isAlive: true, isPaused: !state.playing, isLevelComplete: state.finished,
        mode: 'journey', progress: Math.min(100, Math.floor(state.x / 10)),
        attempts: 0, color: '#ffe6b6', updatedAtUtc: new Date().toISOString()
    }).catch(() => {});
}

/**
 * @param {JourneyState} state
 * @param {RemotePlayer} player
 */
function upsertRemote(state, player) {
    if (!state.scene || !state.level || !state.assets || player.levelId !== `journey-${state.level.id}`) return;
    let remote = remotesOf(state).get(player.connectionId);
    if (!remote) {
        const group = createRider('#c6eff7', state.assets.rider);
        group.position.set(player.x, player.y + 0.12, 1.1);
        group.scale.setScalar(1.24);
        state.scene.add(group);
        remote = { group, x: player.x, y: player.y, rotation: 0 };
        remotesOf(state).set(player.connectionId, remote);
    }
    remote.x = player.x;
    remote.y = player.y;
    remote.rotation = player.rotation;
    remote.group.visible = !player.isPaused && !player.isLevelComplete;
    state.online = 1 + remotesOf(state).size;
}

/**
 * @param {JourneyState} state
 * @param {string} id
 */
function removeRemote(state, id) {
    const remote = remotesOf(state).get(id);
    if (remote?.group) {
        remote.group.traverse(object => { if (object.userData.ownedMaterial) /** @type {import('three/webgpu').Material} */ (/** @type {import('three/webgpu').Mesh} */ (object).material).dispose(); });
        state.scene?.remove(remote.group);
    }
    remotesOf(state).delete(id);
    state.online = 1 + remotesOf(state).size;
}

/**
 * @param {JourneyState} state
 */
export function clearRemotes(state) { for (const id of [...remotesOf(state).keys()]) removeRemote(state, id); }

// Per rendered frame: ease remote riders toward their last broadcast pose.
// Flow V4: also drives the local ghost of the best run (runtime/Ghost.js,
// installed by the orchestrator as state.ghostUpdate; recording + playback).
/**
 * @param {JourneyState} state
 * @param {number} delta
 */
export function updateRemotes(state, delta) {
    state.ghostUpdate?.(state, delta);
    for (const remote of remotesOf(state).values()) {
        if (!remote.group) continue;
        remote.group.position.x = THREE.MathUtils.lerp(remote.group.position.x, remote.x, Math.min(1, delta * 9));
        remote.group.position.y = THREE.MathUtils.lerp(remote.group.position.y, remote.y, Math.min(1, delta * 9));
        remote.group.rotation.z = THREE.MathUtils.lerp(remote.group.rotation.z, remote.rotation, Math.min(1, delta * 8));
        remote.group.userData.animate?.(state.environment?.shared.time.value ?? 0, state.speed,
            Math.abs(remote.rotation) < 0.8, 0, 0, delta);
    }
}

/**
 * @param {JourneyState} state
 */
export async function disconnect(state) {
    const connection = connectionOf(state);
    if (connection) {
        state.connection = null;
        await connection.stop().catch(() => {});
    }
}
