import * as THREE from 'three/webgpu';
import { WORLD } from '../config.ts';
import { trimLabel } from '../util.ts';
import { disposeMesh } from './dispose.ts';
import type { PresenceData, RemotePlayer } from './types.ts';

export function createRemotePlayer(player: PresenceData): RemotePlayer {
    const color = new THREE.Color(player.color || '#22d3ee');
    const group = new THREE.Group();
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(WORLD.playerSize, WORLD.playerSize, WORLD.playerSize),
        new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.75,
            transparent: true,
            opacity: 0.42,
        })
    );
    const outline = new THREE.Mesh(
        new THREE.BoxGeometry(WORLD.playerSize * 1.08, WORLD.playerSize * 1.08, WORLD.playerSize * 1.08),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, wireframe: true })
    );
    const label = createPlayerLabel(player.playerName || 'Invite', color);

    group.add(outline, body, label);
    group.position.set(Number(player.x) || 0, Number(player.y) || 0, -0.2);
    return {
        group,
        body,
        label,
        labelText: trimLabel(player.playerName || 'Invite'),
        presence: player,
        target: group.position.clone(),
        rotation: Number(player.rotation) || 0,
    };
}

export function updateRemoteAppearance(remote: RemotePlayer, colorValue: THREE.ColorRepresentation | undefined) {
    const color = new THREE.Color(colorValue || '#22d3ee');
    remote.body?.material?.color?.copy(color);
    remote.body?.material?.emissive?.copy(color);
    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(remote.labelText, color);
    remote.group.add(remote.label);
}

function createPlayerLabel(name: unknown, color: THREE.Color) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas context unavailable');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(15, 23, 42, 0.72)';
    context.strokeStyle = `#${color.getHexString()}`;
    context.lineWidth = 4;
    context.roundRect(8, 10, 240, 48, 14);
    context.fill();
    context.stroke();
    context.fillStyle = '#f8fafc';
    context.font = '600 24px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(trimLabel(name), 128, 35, 214);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
    sprite.position.set(0, 1.35, 0);
    sprite.scale.set(2.4, 0.68, 1);
    return sprite;
}

export function updateRemoteLabel(remote: RemotePlayer, name: unknown) {
    const labelText = trimLabel(name);
    if (remote.labelText === labelText) {
        return;
    }

    remote.group.remove(remote.label);
    disposeMesh(remote.label);
    remote.label = createPlayerLabel(labelText, new THREE.Color(remote.presence.color || '#22d3ee'));
    remote.labelText = labelText;
    remote.group.add(remote.label);
}
