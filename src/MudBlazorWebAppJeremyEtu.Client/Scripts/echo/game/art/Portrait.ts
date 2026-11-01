import { canvasTexture, context2d, makeCanvas, path, random } from './Canvas.ts';
import { tree } from './Foliage.ts';
import { WORLD_PALETTES } from './Palettes.ts';
import { required } from '../../../shared/required.ts';

export function portraitPainting(experience: { theme: string; id: string; number: number | string }) {
    const p = required(WORLD_PALETTES[experience.theme], `WORLD_PALETTES[${experience.theme}]`);
    const image = makeCanvas(512, 448);
    const ctx = context2d(image);
    const sky = ctx.createLinearGradient(0, 0, 0, 448);
    sky.addColorStop(0, p.sky);
    sky.addColorStop(1, p.mist);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 512, 448);
    ctx.fillStyle = p.light;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(357, 101, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    const rng = random(831 + Number(experience.number));
    if (experience.id === 'marees') {
        ctx.strokeStyle = '#b49262';
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.arc(315, 220, 95, 0, Math.PI * 2);
        ctx.stroke();
        for (let index = 0; index < 8; index++) {
            const a = (index * Math.PI) / 4;
            ctx.beginPath();
            ctx.moveTo(315, 220);
            ctx.lineTo(315 + Math.cos(a) * 95, 220 + Math.sin(a) * 95);
            ctx.stroke();
        }
    } else if (experience.id === 'orage') {
        const spires: [number, number][] = [
            [70, 330],
            [165, 285],
            [275, 340],
        ];
        for (const [x, y] of spires)
            path(
                ctx,
                [
                    [x - 40, 448],
                    [x - 30, y],
                    [x + 8, y - 130],
                    [x + 30, y],
                    [x + 50, 448],
                ],
                '#789dba',
                '#b5d3cb',
                2
            );
    } else {
        tree(ctx, 35, 452, 490, 38, p, rng);
        tree(ctx, 499, 462, 410, 28, p, rng);
    }
    path(
        ctx,
        [
            [0, 344],
            [100, 310],
            [250, 341],
            [363, 284],
            [512, 326],
            [512, 448],
            [0, 448],
        ],
        p.ground
    );
    ctx.strokeStyle = p.edge;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(0, 344);
    ctx.bezierCurveTo(115, 280, 208, 390, 367, 291);
    ctx.lineTo(512, 326);
    ctx.stroke();
    if (experience.id === 'histoire') {
        path(
            ctx,
            [
                [308, 332],
                [320, 158],
                [343, 142],
                [370, 162],
                [385, 324],
            ],
            '#d4c99b',
            '#34473f',
            3
        );
        ctx.fillStyle = '#ffe8a9';
        ctx.fillRect(331, 164, 27, 38);
    }
    for (let index = 0; index < 7; index++) {
        const x = 120 + index * 35;
        const y = 275 - Math.sin((index / 6) * Math.PI) * 65;
        path(
            ctx,
            [
                [x, y - 11],
                [x + 6, y],
                [x, y + 11],
                [x - 6, y],
            ],
            '#ffe59f'
        );
    }
    const vignette = ctx.createRadialGradient(256, 210, 100, 256, 210, 320);
    vignette.addColorStop(0, '#14262700');
    vignette.addColorStop(1, '#142627aa');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, 512, 448);
    return canvasTexture(image);
}
