import { canvasTexture, context2d, leaf, makeCanvas, path, random } from './Canvas.ts';

// Une liane : deux brins torsadés, des feuilles et quelques nœuds, peinte de haut (attache) en bas (poignée fleurie).
// L'image fait 96 px de large pour 64 px par mètre de liane ; elle est plaquée sur un plan qui pivote avec le balancier.
export function vinePainting(lengthMetres: number) {
    const width = 96;
    const height = Math.max(128, Math.round(lengthMetres * 64));
    const image = makeCanvas(width, height);
    const ctx = context2d(image);
    const rng = random(Math.round(lengthMetres * 977) + 31);
    const centre = width / 2;
    const sway = (y: number, phase: number) => centre + Math.sin(y / 34 + phase) * 7;
    // Deux brins qui s'enroulent l'un autour de l'autre : le plus sombre derrière.
    for (const [phase, colour, edge, thick] of [
        [Math.PI, '#3f5a1e', '#22330f', 9],
        [0, '#6f9a2c', '#34511a', 8],
    ] as const) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = edge;
        ctx.lineWidth = thick + 3;
        ctx.beginPath();
        for (let y = 0; y <= height - 26; y += 4) ctx.lineTo(sway(y, phase), y);
        ctx.stroke();
        ctx.strokeStyle = colour;
        ctx.lineWidth = thick;
        ctx.beginPath();
        for (let y = 0; y <= height - 26; y += 4) ctx.lineTo(sway(y, phase), y);
        ctx.stroke();
        // Un filet de lumière sur le brin de devant.
        if (phase === 0) {
            ctx.strokeStyle = '#c9e86a';
            ctx.globalAlpha = 0.55;
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let y = 0; y <= height - 26; y += 4) ctx.lineTo(sway(y, phase) - 2, y);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
    }
    // Feuilles par paires, de plus en plus petites vers le bas.
    for (let y = 26; y < height - 50; y += 38 + rng() * 22) {
        const side = rng() > 0.5 ? 1 : -1;
        const size = 20 + rng() * 12;
        leaf(ctx, sway(y, 0) + side * 3, y, size, side * (1.9 + rng() * 0.5), '#8fd13a', '#3c7a1c', 0.42);
        if (rng() > 0.45)
            leaf(
                ctx,
                sway(y, 0) - side * 3,
                y + 8,
                size * 0.7,
                -side * (2.1 + rng() * 0.4),
                '#b6ee4a',
                '#4f8f1f',
                0.42
            );
    }
    // La poignée : un bouton de fleur doré, là où le joueur s'accroche.
    const gy = height - 20;
    const glow = ctx.createRadialGradient(centre, gy, 2, centre, gy, 22);
    glow.addColorStop(0, '#fff6c8');
    glow.addColorStop(0.45, '#ffcf5a');
    glow.addColorStop(1, '#ffcf5a00');
    ctx.fillStyle = glow;
    ctx.fillRect(centre - 24, gy - 24, 48, 48);
    for (let index = 0; index < 6; index++) {
        const angle = (index / 6) * Math.PI * 2;
        leaf(ctx, centre, gy, 15, angle, '#ffd76a', '#e08a2a', 0.5);
    }
    ctx.fillStyle = '#8a4a16';
    ctx.beginPath();
    ctx.arc(centre, gy, 5, 0, Math.PI * 2);
    ctx.fill();
    return canvasTexture(image);
}

// Une porte de salle secrète : l'entrée d'un tronc creux. Écorce, intérieur sombre, lueur chaude au fond,
// lierre sur le linteau. 256 × 384 px pour une porte d'environ 2 × 3 m.
export function doorPainting() {
    const image = makeCanvas(256, 384);
    const ctx = context2d(image);
    const rng = random(8123);
    // Écorce : une arche large, plus sombre sur les bords.
    const bark = ctx.createLinearGradient(0, 0, 256, 0);
    bark.addColorStop(0, '#4a2c16');
    bark.addColorStop(0.5, '#8a5a2c');
    bark.addColorStop(1, '#4a2c16');
    path(
        ctx,
        [
            [14, 384],
            [8, 200, 30, 40, 128, 14],
            [226, 40, 248, 200, 242, 384],
        ],
        bark,
        '#2b170a',
        6
    );
    // Veines de l'écorce.
    ctx.strokeStyle = '#3a2110';
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 3;
    for (let index = 0; index < 9; index++) {
        const x = 24 + rng() * 208;
        ctx.beginPath();
        ctx.moveTo(x, 60 + rng() * 60);
        ctx.bezierCurveTo(x + 10, 170, x - 12, 260, x + 4, 380);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // L'ouverture : noire sur les bords, chaude au fond.
    const hollow = ctx.createRadialGradient(128, 300, 10, 128, 240, 150);
    hollow.addColorStop(0, '#ffe9a8');
    hollow.addColorStop(0.28, '#f0a04a');
    hollow.addColorStop(0.62, '#4a2414');
    hollow.addColorStop(1, '#170c08');
    path(
        ctx,
        [
            [62, 384],
            [56, 230, 76, 110, 128, 92],
            [180, 110, 200, 230, 194, 384],
        ],
        hollow,
        '#1c0e06',
        7
    );
    // Lucioles dans l'ouverture.
    for (let index = 0; index < 9; index++) {
        ctx.fillStyle = '#fff6c8';
        ctx.globalAlpha = 0.5 + rng() * 0.5;
        ctx.beginPath();
        ctx.arc(84 + rng() * 88, 170 + rng() * 180, 1.5 + rng() * 2.5, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Lierre sur le linteau et champignons au pied.
    for (let index = 0; index < 16; index++) {
        const t = index / 15;
        const x = 30 + t * 196;
        const y = 70 - Math.sin(t * Math.PI) * 46 + rng() * 10;
        leaf(ctx, x, y, 22 + rng() * 10, (rng() - 0.5) * 2.4 + Math.PI, '#9bd93e', '#3c7a1c', 0.45);
    }
    for (const [x, r] of [
        [34, 12],
        [52, 8],
        [214, 11],
    ] as const) {
        ctx.fillStyle = '#fff1d2';
        ctx.fillRect(x - 2, 372 - r, 4, r);
        ctx.fillStyle = '#ff8f6a';
        ctx.beginPath();
        ctx.ellipse(x, 372 - r, r, r * 0.6, 0, Math.PI, 0);
        ctx.fill();
    }
    return canvasTexture(image);
}
