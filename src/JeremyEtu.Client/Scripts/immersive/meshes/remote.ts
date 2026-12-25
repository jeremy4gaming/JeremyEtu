import type { PlayerPresence } from '../../shared/presence-hub.ts';
import { createFigure, paintFigure } from './figure.ts';
import type { Figure } from './figure.ts';
import { disposeMesh } from './dispose.ts';
import { createNameLabel } from './label.ts';
import type { Sprite } from 'three/webgpu';

/** Another player: a translucent runner just behind the local one, under their name. */
export interface RemotePlayer extends Figure {
    label: Sprite;
    /** What they last said. */
    presence: PlayerPresence;
}

const LONGEST_LABEL = 18;

export function createRemotePlayer(presence: PlayerPresence): RemotePlayer {
    const figure = createFigure(presence.color, { opacity: 0.6 });
    const label = labelOf(presence);
    figure.group.add(label);
    figure.group.position.set(presence.x, presence.y, -0.2);
    return { ...figure, label, presence };
}

/** Keeps the last state received: the position is eased towards it at every image. */
export function showPresence(remote: RemotePlayer, presence: PlayerPresence) {
    const { color, playerName } = remote.presence;
    remote.presence = presence;
    remote.group.visible = presence.isAlive;
    if (color === presence.color && playerName === presence.playerName) return;
    paintFigure(remote, presence.color);
    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = labelOf(presence);
    remote.group.add(remote.label);
}

function labelOf({ playerName, color }: PlayerPresence) {
    const name = playerName.length <= LONGEST_LABEL ? playerName : `${playerName.slice(0, LONGEST_LABEL - 1)}…`;
    return createNameLabel(name, color);
}
