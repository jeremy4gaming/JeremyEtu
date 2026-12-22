// Présence Immersive : joueurs distants affichés dans la scène et liste des joueurs du niveau.
// Le jeu fournit la connexion et la scène ; ce module ne fait que maintenir les représentations.

import * as THREE from 'three/webgpu';
import { createRemotePlayer, disposeMesh, updateRemoteAppearance, updateRemoteLabel } from './meshes.ts';
import type { PresenceData, RemotePlayer } from './meshes.ts';

export type RemotePlayers = Map<string, RemotePlayer>;

export function upsertRemote(
    remotePlayers: RemotePlayers,
    scene: THREE.Scene | null | undefined,
    player: PresenceData | null | undefined,
    localConnectionId: string | null | undefined
) {
    if (!player?.connectionId || player.connectionId === localConnectionId) {
        return;
    }

    let remote = remotePlayers.get(player.connectionId);
    if (!remote) {
        remote = createRemotePlayer(player);
        remotePlayers.set(player.connectionId, remote);
        scene?.add(remote.group);
    }

    const previousColor = remote.presence?.color;
    remote.presence = player;
    remote.target.set(Number(player.x) || 0, Number(player.y) || 0, 0);
    remote.rotation = Number(player.rotation) || 0;
    remote.group.visible = player.isAlive !== false && player.mode !== 'editor';
    if (previousColor !== player.color) {
        updateRemoteAppearance(remote, player.color);
    }
    updateRemoteLabel(remote, player.playerName || 'Invité');
}

export function removeRemote(
    remotePlayers: RemotePlayers,
    scene: THREE.Scene | null | undefined,
    connectionId: string
) {
    const remote = remotePlayers.get(connectionId);
    if (!remote) {
        return;
    }

    scene?.remove(remote.group);
    remote.group.traverse((child) => {
        const node = child as THREE.Object3D & { isMesh?: boolean; isSprite?: boolean };
        if (node.isMesh || node.isSprite) {
            disposeMesh(node);
        }
    });
    remotePlayers.delete(connectionId);
}

export function clearRemotes(remotePlayers: RemotePlayers, scene: THREE.Scene | null | undefined) {
    for (const connectionId of [...remotePlayers.keys()]) {
        removeRemote(remotePlayers, scene, connectionId);
    }
}

export function updateRemotes(remotePlayers: RemotePlayers, delta: number) {
    for (const remote of remotePlayers.values()) {
        remote.group.position.lerp(remote.target, Math.min(1, delta * 14));
        remote.group.rotation.z = THREE.MathUtils.lerp(
            remote.group.rotation.z,
            remote.rotation,
            Math.min(1, delta * 14)
        );
    }
}

interface LevelPresenceItem {
    levelId?: string;
    LevelId?: string;
    playerCount?: unknown;
    PlayerCount?: unknown;
}

export function levelPresenceCounts(presence: unknown): Record<string, number> {
    const counts: Record<string, number> = {};
    if (Array.isArray(presence)) {
        for (const item of presence as (LevelPresenceItem | null | undefined)[]) {
            const levelId = item?.levelId || item?.LevelId;
            if (!levelId || !item) {
                continue;
            }

            counts[levelId] = Number(item.playerCount ?? item.PlayerCount ?? 0) || 0;
        }
    }
    return counts;
}

export function sortedOnlinePlayers(localPlayer: PresenceData & { isLocal?: boolean }, remotePlayers: RemotePlayers) {
    const players: (PresenceData & { isLocal?: boolean })[] = [localPlayer];
    for (const remote of remotePlayers.values()) {
        players.push({ ...remote.presence, isLocal: false });
    }
    return players.sort((left, right) => (right.progress || 0) - (left.progress || 0));
}
