import * as THREE from 'three';
import { hashString, makeRandom, TAU } from './MathUtil.ts';
import { required } from '../../../shared/required.ts';

export const context2d = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return ctx;
};
export const makeCanvas = (size: number, height = size): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = height;
    return canvas;
};

// Canvas -> RGBA DataTexture whose transparent texels keep a neutral colour, so mip-maps of alpha-tested
// leaves do not get a dark fringe. Rows are flipped so v = 0 is the bottom of the image.
export function bakeTexture(canvas: HTMLCanvasElement, fill = 224): THREE.DataTexture {
    const { width, height } = canvas;
    const src = context2d(canvas).getImageData(0, 0, width, height).data;
    const dst = new Uint8Array(src.length);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const s = (y * width + x) * 4;
            const d = ((height - 1 - y) * width + x) * 4;
            const solid = required(src[s + 3], 'src[s + 3]') > 0;
            dst[d] = solid ? required(src[s], 'src[s]') : fill;
            dst[d + 1] = solid ? required(src[s + 1], 'src[s + 1]') : fill;
            dst[d + 2] = solid ? required(src[s + 2], 'src[s + 2]') : fill;
            dst[d + 3] = required(src[s + 3], 'src[s + 3]');
        }
    const texture = new THREE.DataTexture(dst, width, height, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
}
export function canvasMap(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return texture;
}
// Tileable painterly detail multiplied onto vertex colours: soft mottling, brush strokes, specks, hairline cracks (+ masonry courses for the gallery).
export function paintTexture(theme: string, masonry = false): THREE.CanvasTexture {
    const size = 512;
    const canvas = makeCanvas(size);
    const ctx = context2d(canvas);
    const rng = makeRandom(hashString(`paint/${theme}`));
    ctx.fillStyle = '#e0dcd6';
    ctx.fillRect(0, 0, size, size);
    const wrap = (draw: () => void) => {
        for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) {
                ctx.save();
                ctx.translate(dx * size, dy * size);
                draw();
                ctx.restore();
            }
    };
    for (let i = 0; i < 64; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const r = 28 + rng() * 74;
        const dark = rng() < 0.55;
        wrap(() => {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, dark ? 'rgba(52,44,44,0.26)' : 'rgba(255,252,240,0.34)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 280; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const len = 16 + rng() * 54;
        const ang = (rng() - 0.5) * 0.8 + (rng() < 0.18 ? 1.5708 : 0);
        const dark = rng() < 0.5;
        ctx.strokeStyle = dark ? `rgba(34,30,30,${0.06 + rng() * 0.12})` : `rgba(255,255,248,${0.12 + rng() * 0.18})`;
        ctx.lineWidth = 2 + rng() * 7;
        wrap(() => {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(
                x + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 8,
                y + Math.sin(ang) * len * 0.5 + (rng() - 0.5) * 8,
                x + Math.cos(ang) * len,
                y + Math.sin(ang) * len
            );
            ctx.stroke();
        });
    }
    for (let i = 0; i < 2600; i++) {
        ctx.fillStyle =
            rng() < 0.5 ? `rgba(30,26,26,${0.07 + rng() * 0.16})` : `rgba(255,255,244,${0.1 + rng() * 0.22})`;
        ctx.beginPath();
        ctx.ellipse(rng() * size, rng() * size, 0.6 + rng() * 2.2, 0.5 + rng() * 1.4, rng() * 3, 0, TAU);
        ctx.fill();
    }
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 26; i++) {
        const x = rng() * size;
        const y = rng() * size;
        ctx.strokeStyle = `rgba(28,22,22,${0.16 + rng() * 0.2})`;
        const steps = Array.from({ length: 7 }, (): [number, number] => [(rng() - 0.35) * 14, rng() * 12]);
        wrap(() => {
            let px = x;
            let py = y;
            ctx.beginPath();
            ctx.moveTo(px, py);
            for (const [sx, sy] of steps) {
                px += sx;
                py += sy;
                ctx.lineTo(px, py);
            }
            ctx.stroke();
        });
    }
    if (masonry) {
        // 8 courses of 0.9 m by 1.8 m blocks over a 7.2 m tile, running bond, bevelled joints.
        for (let row = 0; row < 8; row++) {
            const y = row * 64;
            const shift = row % 2 ? 64 : 0;
            ctx.fillStyle = 'rgba(20,12,8,0.62)';
            ctx.fillRect(0, y - 1.5, size, 3.5);
            ctx.fillStyle = 'rgba(255,238,196,0.3)';
            ctx.fillRect(0, y + 2, size, 2);
            for (let block = 0; block < 4; block++) {
                const x = block * 128 + shift;
                ctx.fillStyle = 'rgba(20,12,8,0.6)';
                ctx.fillRect(x - 1.5, y, 3.5, 64);
                ctx.fillStyle = 'rgba(255,238,196,0.24)';
                ctx.fillRect(x + 2, y + 2, 2, 62);
            }
        }
    }
    return canvasMap(canvas, true);
}

// 2x2 atlas of grey leaf shapes (cell 0 broad leaf, 1 blade, 2 fern frond, 3 ivy), tinted by vertex colours. Cell origin is bottom-left.
export function leafAtlas() {
    const S = 512;
    const C = 256;
    const canvas = makeCanvas(S);
    const ctx = context2d(canvas);
    const draw = (cell: number, shape: () => void) => {
        ctx.save();
        ctx.translate((cell & 1) * C, (1 - (cell >> 1)) * C);
        ctx.beginPath();
        ctx.rect(0, 0, C, C);
        ctx.clip();
        ctx.beginPath();
        const g = ctx.createLinearGradient(0, C, 0, 0);
        g.addColorStop(0, '#bdbdbd');
        g.addColorStop(0.55, '#ececec');
        g.addColorStop(1, '#ffffff');
        ctx.fillStyle = g;
        shape();
        ctx.fill();
        ctx.strokeStyle = 'rgba(112,112,112,0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
    };
    const veins = (cell: number) => {
        ctx.save();
        ctx.translate((cell & 1) * C, (1 - (cell >> 1)) * C);
        ctx.strokeStyle = 'rgba(105,105,105,0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(128, 252);
        ctx.quadraticCurveTo(132, 130, 128, 12);
        ctx.stroke();
        ctx.lineWidth = 1.6;
        for (let i = 1; i < 6; i++) {
            const y = 252 - i * 38;
            ctx.beginPath();
            ctx.moveTo(128, y);
            ctx.quadraticCurveTo(128 + 26, y - 14, 128 + 52 - i * 4, y - 40);
            ctx.moveTo(128, y);
            ctx.quadraticCurveTo(128 - 26, y - 14, 128 - 52 + i * 4, y - 40);
            ctx.stroke();
        }
        ctx.restore();
    };
    draw(0, () => {
        ctx.moveTo(128, 252);
        ctx.bezierCurveTo(30, 205, 14, 100, 128, 6);
        ctx.bezierCurveTo(242, 100, 226, 205, 128, 252);
    });
    veins(0);
    draw(1, () => {
        ctx.moveTo(128, 254);
        ctx.bezierCurveTo(88, 170, 100, 74, 134, 4);
        ctx.bezierCurveTo(158, 78, 168, 172, 128, 254);
    });
    draw(3, () => {
        ctx.moveTo(128, 252);
        ctx.bezierCurveTo(70, 242, 18, 192, 22, 128);
        ctx.bezierCurveTo(50, 152, 82, 152, 98, 130);
        ctx.bezierCurveTo(78, 90, 100, 40, 128, 6);
        ctx.bezierCurveTo(156, 40, 178, 90, 158, 130);
        ctx.bezierCurveTo(174, 152, 206, 152, 234, 128);
        ctx.bezierCurveTo(238, 192, 186, 242, 128, 252);
    });
    veins(3);
    // cell 2: fern frond (left column, top row)
    ctx.save();
    ctx.translate(0, 0);
    ctx.beginPath();
    ctx.rect(0, 0, C, C);
    ctx.clip();
    const stem = ctx.createLinearGradient(0, C, 0, 0);
    stem.addColorStop(0, '#b0b0b0');
    stem.addColorStop(1, '#ffffff');
    ctx.strokeStyle = '#a8a8a8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 254);
    ctx.quadraticCurveTo(124, 130, 128, 6);
    ctx.stroke();
    for (let k = 0; k < 17; k++) {
        const t = k / 17;
        const y = 244 - t * 232;
        const len = 112 * Math.pow(1 - t, 0.75) + 12;
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(128, y);
            ctx.rotate(side * (1.15 - t * 0.35));
            ctx.fillStyle = stem;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(len * 0.5, -10, len, 0);
            ctx.quadraticCurveTo(len * 0.5, 9, 0, 0);
            ctx.fill();
            ctx.restore();
        }
    }
    ctx.restore();
    return bakeTexture(canvas);
}

// Black background + white shapes, for additive blending.
export function dotTexture() {
    const canvas = makeCanvas(64);
    const ctx = context2d(canvas);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, '#c8c8c8');
    g.addColorStop(0.5, '#3a3a3a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return canvasMap(canvas);
}
export function shimmerTexture() {
    const size = 256;
    const canvas = makeCanvas(size);
    const ctx = context2d(canvas);
    const rng = makeRandom(4471);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const len = 10 + rng() * 34;
        ctx.strokeStyle = `rgba(255,255,255,${0.25 + rng() * 0.6})`;
        ctx.lineWidth = 0.8 + rng() * 1.8;
        for (const dx of [-size, 0, size])
            for (const dy of [-size, 0, size]) {
                ctx.beginPath();
                ctx.moveTo(x + dx, y + dy);
                ctx.quadraticCurveTo(x + dx + len / 2, y + dy - 3 - rng() * 3, x + dx + len, y + dy);
                ctx.stroke();
            }
    }
    return canvasMap(canvas, true);
}
