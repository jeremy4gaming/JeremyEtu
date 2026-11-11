import { canvasTexture, context2d, leaf, makeCanvas, path, random } from './Canvas.ts';
import { tree } from './Foliage.ts';
import { WORLD_PALETTES } from './Palettes.ts';
import type { WorldPalette } from './Palettes.ts';
import { required } from '../../../shared/required.ts';

type Rng = () => number;

function paintSky(ctx: CanvasRenderingContext2D, p: WorldPalette, theme: string) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 864);
    gradient.addColorStop(0, p.sky);
    gradient.addColorStop(0.7, p.mist);
    gradient.addColorStop(1, p.dark);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1536, 864);
    const glow = ctx.createRadialGradient(1000, 280, 0, 1000, 280, 430);
    glow.addColorStop(0, theme === 'galerie' ? '#ffd7878c' : '#f7efb455');
    glow.addColorStop(1, '#ffffff00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1536, 864);
}

function paintGalerie(ctx: CanvasRenderingContext2D, p: WorldPalette, layer: number, rng: Rng) {
    ctx.fillStyle = '#25382d';
    ctx.globalAlpha = layer === 1 ? 0.65 : 0.3;
    for (let index = 0; index < 5; index++) {
        const x = index * 375 - 30;
        ctx.beginPath();
        ctx.moveTo(x, 864);
        ctx.lineTo(x, 330);
        ctx.bezierCurveTo(x, 75, x + 285, 20, x + 310, 315);
        ctx.lineTo(x + 330, 864);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#8b7144';
        ctx.lineWidth = 13;
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (layer > 0) for (const x of [-70, 460, 1200, 1620]) tree(ctx, x, 825, 850, 68, p, rng, layer === 2);
    for (let index = 0; index < 18; index++) {
        const x = index * 93 + 35;
        leaf(ctx, x, 840, 50 + rng() * 65, (rng() - 0.5) * 2.5, p.green, p.leaf);
    }
}

function paintMarees(ctx: CanvasRenderingContext2D, p: WorldPalette, layer: number, rng: Rng) {
    for (let index = 0; index < 6; index++) {
        const x = index * 307 - 80;
        const y = 645 + rng() * 60;
        ctx.strokeStyle = layer ? '#735744' : '#456f74';
        ctx.lineWidth = 22;
        ctx.beginPath();
        ctx.moveTo(x, 864);
        ctx.lineTo(x, y - 360);
        ctx.bezierCurveTo(x, y - 520, x + 230, y - 520, x + 230, y - 360);
        ctx.lineTo(x + 230, 864);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = p.light;
        ctx.globalAlpha = 0.23;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#b18a57';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.arc(x + 115, y - 180, 91, 0, Math.PI * 2);
        ctx.stroke();
        for (let spoke = 0; spoke < 10; spoke++) {
            const angle = (spoke * Math.PI) / 5;
            ctx.beginPath();
            ctx.moveTo(x + 115, y - 180);
            ctx.lineTo(x + 115 + Math.cos(angle) * 91, y - 180 + Math.sin(angle) * 91);
            ctx.stroke();
        }
        for (let reed = 0; reed < 11; reed++)
            leaf(ctx, x + reed * 21, 800, 80 + rng() * 70, (rng() - 0.5) * 1.4, p.green, p.leaf, 0.16);
    }
}

function paintOrage(ctx: CanvasRenderingContext2D, p: WorldPalette, rng: Rng) {
    for (let index = 0; index < 190; index++) {
        ctx.fillStyle = p.light;
        ctx.globalAlpha = 0.15 + rng() * 0.6;
        ctx.beginPath();
        ctx.arc(rng() * 1536, rng() * 720, 0.5 + rng() * 1.5, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let index = 0; index < 8; index++) {
        const x = index * 220 - 35;
        const peak = 250 + rng() * 350;
        const gradient = ctx.createLinearGradient(x - 100, 200, x + 100, 800);
        gradient.addColorStop(0, p.dark);
        gradient.addColorStop(0.5, p.mist);
        gradient.addColorStop(1, p.dark);
        path(
            ctx,
            [
                [x - 100, 860],
                [x - 60, 590],
                [x + 22, 800 - peak],
                [x + 55, 620],
                [x + 120, 860],
            ],
            gradient,
            '#add6c039',
            2
        );
    }
}

function paintForest(ctx: CanvasRenderingContext2D, p: WorldPalette, layer: number, rng: Rng) {
    ctx.globalAlpha = layer === 0 ? 0.33 : layer === 1 ? 0.78 : 0.9;
    const positions = layer === 2 ? [-180, 1650] : [-60, 260, 640, 1080, 1510];
    for (const x of positions)
        tree(ctx, x, 850, 730 + rng() * 200, layer === 2 ? 100 : 40 + rng() * 35, p, rng, layer === 2);
    ctx.globalAlpha = 1;
    for (let index = 0; index < 130; index++)
        leaf(
            ctx,
            rng() * 1536,
            820 + rng() * 50,
            50 + rng() * 100,
            (rng() - 0.5) * 3.5,
            layer === 2 ? p.dark : p.green,
            p.leaf
        );
}

function paintLightShafts(ctx: CanvasRenderingContext2D) {
    for (let index = 0; index < 4; index++) {
        const x = 160 + index * 400;
        const glow = ctx.createLinearGradient(x, 0, x + 130, 800);
        glow.addColorStop(0, '#fff6b918');
        glow.addColorStop(1, '#fff6b900');
        path(
            ctx,
            [
                [x, -10],
                [x + 30, -10],
                [x + 230, 850],
                [x + 90, 850],
            ],
            glow
        );
    }
}

function paintSpeckle(ctx: CanvasRenderingContext2D, p: WorldPalette, rng: Rng) {
    for (let index = 0; index < 3000; index++) {
        ctx.fillStyle = index % 2 ? p.light : p.dark;
        ctx.globalAlpha = 0.025;
        ctx.fillRect(rng() * 1536, rng() * 864, 1 + rng() * 4, 1 + rng() * 3);
    }
}

export function backdrop(theme: string, layer: number) {
    const p = WORLD_PALETTES[theme] ?? required(WORLD_PALETTES['jardins'], 'WORLD_PALETTES.jardins');
    const image = makeCanvas(1536, 864);
    const ctx = context2d(image);
    const rng = random(931 + layer * 733);
    if (layer === 0) paintSky(ctx, p, theme);
    if (theme === 'galerie') paintGalerie(ctx, p, layer, rng);
    else if (theme === 'marees') paintMarees(ctx, p, layer, rng);
    else if (theme === 'orage') paintOrage(ctx, p, rng);
    else paintForest(ctx, p, layer, rng);
    if (layer === 1) paintLightShafts(ctx);
    paintSpeckle(ctx, p, rng);
    return canvasTexture(image);
}
