// @ts-check
// Présence Immersive : joueurs distants affichés dans la scène et liste des joueurs du niveau.
// Le jeu fournit la connexion et la scène ; ce module ne fait que maintenir les représentations.

import * as THREE from 'three';
import { createRemotePlayer, disposeMesh, updateRemoteAppearance, updateRemoteLabel } from './meshes.js';

export function upsertRemote(remotePlayers, scene, player, localConnectionId) {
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
    updateRemoteLabel(remote, player.playerName || 'Invite');
}

export function removeRemote(remotePlayers, scene, connectionId) {
    const remote = remotePlayers.get(connectionId);
    if (!remote) {
        return;
    }

    scene?.remove(remote.group);
    remote.group.traverse(child => {
        if (child.isMesh || child.isSprite) {
            disposeMesh(child);
        }
    });
    remotePlayers.delete(connectionId);
}

export function clearRemotes(remotePlayers, scene) {
    for (const connectionId of [...remotePlayers.keys()]) {
        removeRemote(remotePlayers, scene, connectionId);
    }
}

export function updateRemotes(remotePlayers, delta) {
    for (const remote of remotePlayers.values()) {
        remote.group.position.lerp(remote.target, Math.min(1, delta * 14));
        remote.group.rotation.z = THREE.MathUtils.lerp(remote.group.rotation.z, remote.rotation, Math.min(1, delta * 14));
    }
}

export function levelPresenceCounts(presence) {
    const counts = {};
    if (Array.isArray(presence)) {
        for (const item of presence) {
            const levelId = item?.levelId || item?.LevelId;
            if (!levelId) {
                continue;
            }

            counts[levelId] = Number(item.playerCount ?? item.PlayerCount ?? 0) || 0;
        }
    }
    return counts;
}

export function sortedOnlinePlayers(localPlayer, remotePlayers) {
    const players = [localPlayer];
    for (const remote of remotePlayers.values()) {
        players.push({ ...remote.presence, isLocal: false });
    }
    return players.sort((left, right) => (right.progress || 0) - (left.progress || 0));
}
