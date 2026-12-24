// The other players of the course, as cubes in the scene.
import * as THREE from 'three/webgpu';
import type { PlayerPresence } from '../shared/presence-hub.ts';
import { createRemotePlayer, disposeMesh, showPresence } from './meshes.ts';
import type { RemotePlayer } from './meshes.ts';

export type RemotePlayers = Map<string, RemotePlayer>;

export function upsertRemote(remotePlayers: RemotePlayers, scene: THREE.Scene | null, player: PlayerPresence) {
    let remote = remotePlayers.get(player.connectionId);
    if (!remote) {
        remote = createRemotePlayer(player);
        remotePlayers.set(player.connectionId, remote);
        scene?.add(remote.group);
    }
    showPresence(remote, player);
}

export function removeRemote(remotePlayers: RemotePlayers, scene: THREE.Scene | null, connectionId: string) {
    const remote = remotePlayers.get(connectionId);
    if (!remote) return;
    scene?.remove(remote.group);
    disposeMesh(remote.group);
    remotePlayers.delete(connectionId);
}

export function clearRemotes(remotePlayers: RemotePlayers, scene: THREE.Scene | null) {
    for (const connectionId of remotePlayers.keys()) removeRemote(remotePlayers, scene, connectionId);
}

export function updateRemotes(remotePlayers: RemotePlayers, delta: number) {
    const { damp } = THREE.MathUtils;
    for (const { group, character, presence } of remotePlayers.values()) {
        group.position.x = damp(group.position.x, presence.x, 14, delta);
        group.position.y = damp(group.position.y, presence.y, 14, delta);
        character.rotation.z = damp(character.rotation.z, presence.rotation, 14, delta);
    }
}

/** Another player running right now: neither waiting in the menu, nor paused, nor out. */
export const hasActiveRival = (remotePlayers: RemotePlayers) =>
    Array.from(remotePlayers.values()).some(
        ({ presence }) => presence.isAlive && !presence.isPaused && !presence.isLevelComplete
    );
