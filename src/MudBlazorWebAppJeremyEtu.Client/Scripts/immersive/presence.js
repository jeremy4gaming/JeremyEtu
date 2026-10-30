// @ts-check
// Présence Immersive : joueurs distants affichés dans la scène et liste des joueurs du niveau.
// Le jeu fournit la connexion et la scène ; ce module ne fait que maintenir les représentations.

import * as THREE from 'three';
import { createRemotePlayer, disposeMesh, updateRemoteAppearance, updateRemoteLabel } from './meshes.js';

/**
 * @typedef {import('./meshes.js').PresenceData} PresenceData
 * @typedef {import('./meshes.js').RemotePlayer} RemotePlayer
 * @typedef {Map<string, RemotePlayer>} RemotePlayers
 */

/**
 * @param {RemotePlayers} remotePlayers
 * @param {THREE.Scene | null | undefined} scene
 * @param {PresenceData | null | undefined} player
 * @param {string | null | undefined} localConnectionId
 */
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

/**
 * @param {RemotePlayers} remotePlayers
 * @param {THREE.Scene | null | undefined} scene
 * @param {string} connectionId
 */
export function removeRemote(remotePlayers, scene, connectionId) {
    const remote = remotePlayers.get(connectionId);
    if (!remote) {
        return;
    }

    scene?.remove(remote.group);
    remote.group.traverse(child => {
        const node = /** @type {THREE.Object3D & { isMesh?: boolean, isSprite?: boolean }} */ (child);
        if (node.isMesh || node.isSprite) {
            disposeMesh(node);
        }
    });
    remotePlayers.delete(connectionId);
}

/**
 * @param {RemotePlayers} remotePlayers
 * @param {THREE.Scene | null | undefined} scene
 */
export function clearRemotes(remotePlayers, scene) {
    for (const connectionId of [...remotePlayers.keys()]) {
        removeRemote(remotePlayers, scene, connectionId);
    }
}

/**
 * @param {RemotePlayers} remotePlayers
 * @param {number} delta
 */
export function updateRemotes(remotePlayers, delta) {
    for (const remote of remotePlayers.values()) {
        remote.group.position.lerp(remote.target, Math.min(1, delta * 14));
        remote.group.rotation.z = THREE.MathUtils.lerp(remote.group.rotation.z, remote.rotation, Math.min(1, delta * 14));
    }
}

/**
 * @param {unknown} presence
 * @returns {Record<string, number>}
 */
export function levelPresenceCounts(presence) {
    /** @type {Record<string, number>} */
    const counts = {};
    if (Array.isArray(presence)) {
        for (const item of /** @type {({ levelId?: string, LevelId?: string, playerCount?: unknown, PlayerCount?: unknown } | null | undefined)[]} */ (presence)) {
            const levelId = item?.levelId || item?.LevelId;
            if (!levelId || !item) {
                continue;
            }

            counts[levelId] = Number(item.playerCount ?? item.PlayerCount ?? 0) || 0;
        }
    }
    return counts;
}

/**
 * @param {PresenceData & { isLocal?: boolean }} localPlayer
 * @param {RemotePlayers} remotePlayers
 */
export function sortedOnlinePlayers(localPlayer, remotePlayers) {
    /** @type {(PresenceData & { isLocal?: boolean })[]} */
    const players = [localPlayer];
    for (const remote of remotePlayers.values()) {
        players.push({ ...remote.presence, isLocal: false });
    }
    return players.sort((left, right) => (right.progress || 0) - (left.progress || 0));
}
