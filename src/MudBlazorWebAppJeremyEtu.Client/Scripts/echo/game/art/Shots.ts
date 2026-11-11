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

// Soft vertical streaks for an updraft; scrolled by the view to read as rising air.
export function draftPainting() {
    const image = makeCanvas(64, 256);
    const ctx = context2d(image);
    const rng = random(4417);
    for (let index = 0; index < 9; index++) {
        const x = 6 + rng() * 52;
        const y = rng() * 220;
        const length = 60 + rng() * 120;
        const streak = ctx.createLinearGradient(0, y, 0, y + length);
        streak.addColorStop(0, '#e9fff200');
        streak.addColorStop(0.5, '#e9fff2cc');
        streak.addColorStop(1, '#e9fff200');
        ctx.fillStyle = streak;
        ctx.fillRect(x, y, 2 + rng() * 4, length);
    }
    const map = canvasTexture(image);
    map.wrapT = THREE.RepeatWrapping;
    map.wrapS = THREE.RepeatWrapping;
    return map;
}
