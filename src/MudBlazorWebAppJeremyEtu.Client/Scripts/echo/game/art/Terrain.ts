import * as THREE from 'three/webgpu';
import { canvasTexture, context2d, leaf, makeCanvas, random } from './Canvas.ts';
import { WORLD_PALETTES } from './Palettes.ts';
import { required } from '../../../shared/required.ts';

export function terrainPainting(theme: string, width = 768) {
    const p = WORLD_PALETTES[theme] ?? required(WORLD_PALETTES['jardins'], 'WORLD_PALETTES.jardins');
    const image = makeCanvas(width, 384);
    const ctx = context2d(image);
    const rng = random(9827);
    const gradient = ctx.createLinearGradient(0, 0, 0, 384);
    gradient.addColorStop(0, p.ground);
    gradient.addColorStop(0.18, p.bark);
    gradient.addColorStop(0.8, p.dark);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, 384);
    for (let layer = 0; layer < 5; layer++) {
        const y = 55 + layer * 57;
        ctx.strokeStyle = layer % 2 ? '#b5be782f' : '#0a2a3b70';
        ctx.lineWidth = 2 + rng() * 6;
        ctx.beginPath();
        ctx.moveTo(-20, y);
        for (let x = 0; x < width + 40; x += 70)
            ctx.quadraticCurveTo(x + 32, y + (rng() - 0.5) * 36, x + 70, y + rng() * 20);
        ctx.stroke();
    }
    for (let index = 0; index < 2200; index++) {
        ctx.globalAlpha = 0.04 + rng() * 0.09;
        ctx.fillStyle = index % 3 ? p.light : p.dark;
        ctx.beginPath();
        ctx.ellipse(rng() * width, rng() * 384, rng() * 4 + 1, rng() * 2 + 0.5, rng(), 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
    const top = ctx.createLinearGradient(0, 0, 0, 50);
    top.addColorStop(0, p.edge);
    top.addColorStop(1, p.green);
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, 26);
    for (let x = width; x >= 0; x -= 22) ctx.quadraticCurveTo(x - 10, 20 + rng() * 40, x - 22, 26);
    ctx.closePath();
    ctx.fill();
    return canvasTexture(image);
}

// Foreground framing: big dark leaves along the lower and upper edges only, so depth is
// felt at the screen's rim while the playing field stays clear.
export function foregroundPainting(theme: string) {
    const p = WORLD_PALETTES[theme] ?? required(WORLD_PALETTES['jardins'], 'WORLD_PALETTES.jardins');
    const image = makeCanvas(1536, 864);
    const ctx = context2d(image);
    const rng = random(7741);
    ctx.globalAlpha = 0.9;
    for (let index = 0; index < 26; index++)
        leaf(
            ctx,
            rng() * 1536,
            880 + rng() * 40,
            120 + rng() * 160,
            (rng() - 0.5) * 1.5,
            p.dark,
            p.green,
            0.3 + rng() * 0.2
        );
    for (let index = 0; index < 14; index++)
        leaf(
            ctx,
            rng() * 1536,
            -20 - rng() * 30,
            120 + rng() * 140,
            Math.PI + (rng() - 0.5) * 1.4,
            p.dark,
            p.bark,
            0.35
        );
    ctx.globalAlpha = 0.5;
    for (let index = 0; index < 8; index++)
        leaf(ctx, rng() * 1536, 880, 60 + rng() * 90, (rng() - 0.5) * 1.1, p.green, p.leaf, 0.32);
    ctx.globalAlpha = 1;
    const map = canvasTexture(image);
    map.wrapS = THREE.RepeatWrapping;
    return map;
}
