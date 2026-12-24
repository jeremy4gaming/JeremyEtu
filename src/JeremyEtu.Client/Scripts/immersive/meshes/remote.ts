import * as THREE from 'three/webgpu';
import type { PlayerPresence } from '../../shared/presence-hub.ts';
import { createCharacter, paintCharacter } from './character.ts';
import { disposeMesh } from './dispose.ts';
import { createLabel } from './label.ts';
import type { RemotePlayer } from './types.ts';

const LONGEST_LABEL = 18;

/** Another player: a translucent cube just behind the local one, under their name. */
export function createRemotePlayer(presence: PlayerPresence): RemotePlayer {
    const { group: character, body } = createCharacter(presence.color, { opacity: 0.6 });
    const label = createPlayerLabel(presence);
    const group = new THREE.Group();
    group.add(character, label);
    group.position.set(presence.x, presence.y, -0.2);
    return { group, character, body, label, presence };
}

/** Keeps the last state received: the position is eased towards it at every image. */
export function showPresence(remote: RemotePlayer, presence: PlayerPresence) {
    const { color, playerName } = remote.presence;
    remote.presence = presence;
    remote.group.visible = presence.isAlive;
    if (color === presence.color && playerName === presence.playerName) return;
    paintCharacter(remote.body, presence.color);
    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(presence);
    remote.group.add(remote.label);
}

export function createNameLabel(name: string, color: THREE.Color) {
    const label = createLabel(name, color);
    label.position.y = 1.35;
    return label;
}

function createPlayerLabel({ playerName, color }: PlayerPresence) {
    const name = playerName.length <= LONGEST_LABEL ? playerName : `${playerName.slice(0, LONGEST_LABEL - 1)}…`;
    return createNameLabel(name, new THREE.Color(color));
}
