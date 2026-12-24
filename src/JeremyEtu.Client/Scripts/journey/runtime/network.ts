// The other riders of the landscape. Without them, the ride goes on alone: nothing here ever holds the game back.
import * as THREE from 'three/webgpu';
import type { HubConnection } from '@microsoft/signalr';
import { isMesh } from '../../shared/meshes.ts';
import { isClosed, isConnected, presenceHub } from '../../shared/presence-hub.ts';
import type { LocalPresence, PlayerPresence } from '../../shared/presence-hub.ts';
import { createRider, type Rider } from '../rider.ts';
import type { JourneyState } from './state.ts';
import { terrainHeight } from './track.ts';

/** The last state received, and what of it is on screen. */
export interface RemoteRider {
    group: Rider;
    presence: PlayerPresence;
    height: number;
}

const SCARF = '#ffe6b6';
/** Below this height, a rider is on the sand. */
const ON_THE_GROUND = 0.3;

const room = (levelId: string) => `journey-${levelId}`;
const isRiding = ({ isPaused, isLevelComplete }: PlayerPresence) => !isPaused && !isLevelComplete;

/** Meets the riders of the landscape. Called for each landscape: a server out of reach is tried again. */
export async function connect(state: JourneyState) {
    const connection = (state.connection ??= openHub(state));
    try {
        if (isClosed(connection)) await connection.start();
        await join(state);
    } catch {
        // The ride goes on alone.
    }
}

function openHub(state: JourneyState): HubConnection {
    const connection = presenceHub({
        ReceivePlayers(players) {
            clearRemotes(state);
            for (const player of players) upsertRemote(state, player);
        },
        ReceivePlayerJoined: (player) => upsertRemote(state, player),
        ReceivePlayerUpdated: (player) => upsertRemote(state, player),
        ReceivePlayerLeft: (id) => removeRemote(state, id),
        // The riders counted are the ones on screen.
        ReceiveLevelPresence() {},
    });
    connection.onreconnected(() => void join(state).catch(() => {}));
    connection.onclose(() => clearRemotes(state));
    return connection;
}

async function join(state: JourneyState) {
    const { connection, level } = state;
    if (!level || !isConnected(connection)) return;
    await connection.invoke('JoinLevel', room(level.id), state.playerName, SCARF);
    broadcast(state);
}

/** Each run has its own dunes: a rider tells their height above the ground, for the others to put them on theirs. */
export function broadcast(state: JourneyState) {
    const { connection, level, x } = state;
    if (!level || !isConnected(connection)) return;
    const presence: LocalPresence = {
        playerName: state.playerName,
        levelId: room(level.id),
        x,
        y: state.y - terrainHeight(state, x),
        rotation: state.rider?.rotation.z ?? 0,
        isAlive: true,
        isPaused: !state.playing,
        isLevelComplete: state.finished,
        progress: 0,
        attempts: 0,
        color: SCARF,
    };
    connection.send('UpdatePlayer', presence).catch(() => {});
}

function upsertRemote(state: JourneyState, presence: PlayerPresence) {
    if (!state.scene || !state.level || !state.assets || presence.levelId !== room(state.level.id)) return;
    let remote = state.remote.get(presence.connectionId);
    if (!remote) {
        const group = createRider('#c6eff7', state.assets.rider);
        group.scale.setScalar(1.24);
        group.position.set(presence.x, 0, 1.1);
        state.scene.add(group);
        remote = { group, presence, height: presence.y };
        state.remote.set(presence.connectionId, remote);
    }
    remote.presence = presence;
    remote.group.visible = isRiding(presence);
}

function removeRemote(state: JourneyState, id: string) {
    const remote = state.remote.get(id);
    if (!remote) return;
    remote.group.traverse((object) => {
        if (isMesh(object) && object.userData['ownedMaterial']) (object.material as THREE.Material).dispose();
    });
    state.scene?.remove(remote.group);
    state.remote.delete(id);
}

export function clearRemotes(state: JourneyState) {
    for (const id of state.remote.keys()) removeRemote(state, id);
}

/** The player and the others on their way. */
export const ridersOnTheWay = (state: JourneyState) =>
    1 + Array.from(state.remote.values()).filter(({ presence }) => isRiding(presence)).length;

/** Eases the other riders towards the last position received. */
export function updateRemotes(state: JourneyState, delta: number) {
    const { damp } = THREE.MathUtils;
    const time = state.environment?.shared.time.value ?? 0;
    for (const remote of state.remote.values()) {
        const { group, presence } = remote;
        remote.height = damp(remote.height, presence.y, 9, delta);
        group.position.x = damp(group.position.x, presence.x, 9, delta);
        group.position.y = terrainHeight(state, group.position.x) + remote.height + 0.12;
        group.rotation.z = damp(group.rotation.z, presence.rotation, 8, delta);
        group.userData.animate(time, state.speed, remote.height < ON_THE_GROUND, 0, 0, delta);
    }
}

export async function disconnect(state: JourneyState) {
    const { connection } = state;
    state.connection = null;
    await connection?.stop().catch(() => {});
}
