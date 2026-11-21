// Petites pièces du rendu (View.ts) : couleurs, étiquettes et boîtes de la salle d'essai, force du tremblement de caméra,
// préférence « réduire les animations », choix du rendu des tons.

import * as THREE from 'three/webgpu';
import type { Solid } from './Room.ts';
import type { SimEvent, State } from './Sim.ts';

/** Couleurs de la salle d'essai et des repères. */
export const COLORS = {
    sky: 0x9fd3e6,
    fog: 0xcfe6e4,
    grass: 0x7cbf45,
    soil: 0x8a6440,
    rock: 0xb9a68c,
    rockTop: 0x93c25a,
    wood: 0xb07c4c,
    tunic: 0xd77042,
    tunicDark: 0x7a2e16,
    skin: 0xf2c9a0,
    eye: 0x2a1d16,
    leaf: 0x6fae32,
    target: 0xe2b04a,
    trail: 0x2f5fd0,
};

export function label(
    text: string,
    size: number,
    color = '#2b2118',
    background = 'rgba(250, 246, 236, 0.85)'
): THREE.Sprite {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const font = `700 64px system-ui, sans-serif`;
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width) + 48;
    canvas.width = width;
    canvas.height = 96;
    ctx.font = font;
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, 96, 28);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 24, 50);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
    sprite.scale.set((size * width) / 96, size, 1);
    return sprite;
}

export function solidMesh(solid: Solid, materials: Record<string, THREE.Material[]>): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(solid.w, solid.h, solid.d);
    const mesh = new THREE.Mesh(geometry, materials[solid.kind ?? 'rock']);
    mesh.position.set(solid.x + solid.w / 2, solid.y + solid.h / 2, solid.z + solid.d / 2);
    mesh.castShadow = solid.kind !== 'ground';
    mesh.receiveShadow = true;
    return mesh;
}

/** Force du tremblement de caméra pour un événement : grande chute, attaque plongeante, coup reçu. */
export function impact(e: SimEvent, state: State): number {
    if (e === 'poundLand') return 0.55;
    if (e === 'hurt') return 0.5;
    if (e === 'land') return Math.max(0, Math.min(0.5, (-state.landSpeed - 16) / 24));
    return 0;
}

/** Préférence du système « réduire les animations » : pas de tremblement. */
export const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Rendu des tons : « Neutral » (Khronos PBR Neutral), comparé sur la forêt à ACES (verts qui tirent vers le jaune,
 * ombres bouchées) et AgX (verts délavés, image terne) : il garde la couleur des matières et des verts francs, et le ciel
 * HDR reste doux. `?tons=aces|agx|neutre` permet de comparer.
 */
export function toneMapping(): THREE.ToneMapping {
    const wanted = new URLSearchParams(globalThis.location?.search ?? '').get('tons');
    if (wanted === 'aces') return THREE.ACESFilmicToneMapping;
    if (wanted === 'agx') return THREE.AgXToneMapping;
    return THREE.NeutralToneMapping;
}
