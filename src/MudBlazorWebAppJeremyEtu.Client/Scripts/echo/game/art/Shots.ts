import * as THREE from 'three/webgpu';
import { canvasTexture, context2d, makeCanvas, path, random } from './Canvas.ts';

// A seed (round, thorned) and a ground wave (a low crescent). Both face right; the view mirrors them.
export function shotPainting(kind: string) {
    const wave = kind === 'wave';
    const image = makeCanvas(wave ? 192 : 64, wave ? 64 : 64);
    const ctx = context2d(image);
    if (wave) {
        const crest = ctx.createLinearGradient(0, 0, 192, 0);
        crest.addColorStop(0, '#fff0b800');
        crest.addColorStop(0.6, '#ffd77aaa');
        crest.addColorStop(1, '#fff6d6ff');
        path(
            ctx,
            [
                [0, 60],
                [60, 56, 120, 30, 186, 6],
                [190, 34, 170, 56, 120, 62],
                [60, 64, 20, 63, 0, 60],
            ],
            crest,
            '#8a4b3c',
            3
        );
    } else {
        const glow = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
        glow.addColorStop(0, '#fff3c0');
        glow.addColorStop(0.5, '#f5a470');
        glow.addColorStop(1, '#f5a47000');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, 64, 64);
        for (let index = 0; index < 8; index++) {
            const angle = (index * Math.PI) / 4;
            ctx.strokeStyle = '#7a3f4b';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(32 + Math.cos(angle) * 11, 32 + Math.sin(angle) * 11);
            ctx.lineTo(32 + Math.cos(angle) * 21, 32 + Math.sin(angle) * 21);
            ctx.stroke();
        }
        ctx.fillStyle = '#c8605a';
        ctx.beginPath();
        ctx.arc(32, 32, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe19b';
        ctx.beginPath();
        ctx.arc(28, 28, 4, 0, Math.PI * 2);
        ctx.fill();
    }
    return canvasTexture(image);
}

// Soft vertical streaks for an updraft; scrolled by the view to read as rising air. Each streak is a soft ellipse
// drawn three times (wrapped a tile up and down) so the texture tiles without a seam, and the edges fade out.
export function draftPainting() {
    const height = 256;
    const image = makeCanvas(64, height);
    const ctx = context2d(image);
    const rng = random(4417);
    for (let index = 0; index < 11; index++) {
        const x = 8 + rng() * 48;
        const y = rng() * height;
        const length = 50 + rng() * 90;
        const width = 2.5 + rng() * 4.5;
        const alpha = 0.35 + rng() * 0.5;
        for (const wrap of [-height, 0, height]) {
            ctx.save();
            ctx.translate(x, y + wrap);
            ctx.scale(width, length / 2);
            const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            glow.addColorStop(0, `rgba(236,255,246,${alpha})`);
            glow.addColorStop(0.55, `rgba(236,255,246,${alpha * 0.35})`);
            glow.addColorStop(1, 'rgba(236,255,246,0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(0, 0, 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
    }
    const map = canvasTexture(image);
    map.wrapT = THREE.RepeatWrapping;
    map.wrapS = THREE.RepeatWrapping;
    return map;
}
