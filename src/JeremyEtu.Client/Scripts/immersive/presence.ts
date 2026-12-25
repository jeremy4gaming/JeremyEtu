// The other players of the course, in the scene.
import * as THREE from 'three/webgpu';
import type { PlayerPresence } from '../shared/presence-hub.ts';
import { vehicleAt } from './course.ts';
import type { Course } from './gameplay.ts';
import { disposeMesh } from './meshes/dispose.ts';
import { poseFigure } from './meshes/figure.ts';
import { createRemotePlayer, showPresence } from './meshes/remote.ts';
import type { RemotePlayer } from './meshes/remote.ts';

export type RemotePlayers = Map<string, RemotePlayer>;

export function upsertRemote(remotePlayers: RemotePlayers, scene: THREE.Scene | undefined, player: PlayerPresence) {
    let remote = remotePlayers.get(player.connectionId);
    if (!remote) {
        remote = createRemotePlayer(player);
        remotePlayers.set(player.connectionId, remote);
        scene?.add(remote.group);
    }
    showPresence(remote, player);
}

export function removeRemote(remotePlayers: RemotePlayers, connectionId: string) {
    const remote = remotePlayers.get(connectionId);
    if (!remote) return;
    remote.group.removeFromParent();
    disposeMesh(remote.group);
    remotePlayers.delete(connectionId);
}

export function clearRemotes(remotePlayers: RemotePlayers) {
    for (const connectionId of remotePlayers.keys()) removeRemote(remotePlayers, connectionId);
}

/** How fast they join the last place received, per second. */
const CATCH_UP = 14;

/** The others only say where they are: the course tells what they ride there. */
export function updateRemotes(remotePlayers: RemotePlayers, course: Course, delta: number) {
    const ease = (from: number, to: number) => THREE.MathUtils.damp(from, to, CATCH_UP, delta);
    for (const remote of remotePlayers.values()) {
        const { group, body, presence } = remote;
        const x = ease(group.position.x, presence.x);
        const y = ease(group.position.y, presence.y);
        const rotation = ease(body.rotation.z, presence.rotation);
        poseFigure(remote, { x, y, rotation, grounded: false, ...vehicleAt(course, x) });
    }
}

/** Another player running right now: neither waiting in the menu, nor paused, nor out. */
export const hasActiveRival = (remotePlayers: RemotePlayers) =>
    Array.from(remotePlayers.values()).some(
        ({ presence }) => presence.isAlive && !presence.isPaused && !presence.isLevelComplete
    );
