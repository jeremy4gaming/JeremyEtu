import * as THREE from 'three/webgpu';

// Shared painting helpers: canvases, the seeded generator and the simple path and leaf shapes.
export const makeCanvas = (width: number, height: number) => {
    const image = document.createElement('canvas');
    image.width = width;
    image.height = height;
    return image;
};
export const random = (seed: number) => {
    let value = seed >>> 0;
    return () => {
        value ^= value << 13;
        value ^= value >>> 17;
        value ^= value << 5;
        return (value >>> 0) / 4294967296;
    };
};
export function canvasTexture(image: HTMLCanvasElement) {
    const map = new THREE.CanvasTexture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 2;
    return map;
}

export function context2d(image: HTMLCanvasElement) {
    const ctx = image.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return ctx;
}

export type PathCommand =
    [number, number] | [number, number, number, number] | [number, number, number, number, number, number];

export function path(
    ctx: CanvasRenderingContext2D,
    points: PathCommand[],
    fill: string | CanvasGradient,
    stroke: string | null = null,
    width = 1
) {
    ctx.beginPath();
    for (const command of points) {
        if (command.length === 2) ctx.lineTo(...command);
        else if (command.length === 4) ctx.quadraticCurveTo(...command);
        else if (command.length === 6) ctx.bezierCurveTo(...command);
    }
    ctx.closePath();
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
    }
}

export function leaf(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    length: number,
    angle: number,
    color: string,
    edge: string,
    broad = 0.38
) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const gradient = ctx.createLinearGradient(-length * broad, 0, length * broad, -length);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.7, edge);
    gradient.addColorStop(1, color);
    path(
        ctx,
        [
            [0, 0],
            [-length * broad, -length * 0.3, -length * broad * 0.7, -length * 0.8, 0, -length],
            [length * broad * 0.8, -length * 0.8, length * broad, -length * 0.28, 0, 0],
        ],
        gradient
    );
    ctx.strokeStyle = edge;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = Math.max(0.6, length / 100);
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.quadraticCurveTo(3, -length * 0.5, 0, -length * 0.93);
    ctx.stroke();
    for (let index = 1; index < 5; index++) {
        ctx.beginPath();
        ctx.moveTo(0, (-length * index) / 6);
        ctx.lineTo(length * broad * 0.7, (-length * (index + 0.8)) / 6);
        ctx.stroke();
    }
    ctx.restore();
}
