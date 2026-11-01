import { canvasTexture, context2d, leaf, makeCanvas, path } from './Canvas.ts';

function drawRonceur(ctx: CanvasRenderingContext2D) {
    for (const direction of [-1, 1]) {
        ctx.strokeStyle = '#394c4c';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(80 + direction * 23, 143);
        ctx.lineTo(80 + direction * 27, 169);
        ctx.stroke();
        ctx.fillStyle = '#283a43';
        ctx.beginPath();
        ctx.ellipse(80 + direction * 29, 176, 16, 8, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    const shell = ctx.createRadialGradient(59, 94, 2, 84, 118, 60);
    shell.addColorStop(0, '#6d8990');
    shell.addColorStop(1, '#203342');
    ctx.fillStyle = shell;
    ctx.beginPath();
    ctx.ellipse(80, 121, 53, 45, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const direction of [-1, 0, 1])
        leaf(ctx, 80 + direction * 12, 88, 67, direction * -0.48, '#924d4c', '#f7a574', 0.3);
    path(
        ctx,
        [
            [39, 123],
            [56, 82, 99, 83, 122, 124],
            [103, 146, 62, 152, 39, 123],
        ],
        '#233744'
    );
    for (const direction of [-1, 1]) {
        ctx.fillStyle = '#ffe19b';
        ctx.beginPath();
        ctx.ellipse(80 + direction * 17, 117, 9, 11, direction * -0.17, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#32404a';
        ctx.beginPath();
        ctx.ellipse(80 + direction * 17, 120, 3, 6, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.strokeStyle = '#95b2a6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(58, 142);
    ctx.quadraticCurveTo(80, 136, 103, 142);
    ctx.stroke();
}

// Carapace: the Ronceur's silhouette behind a domed, studded guard plate, so that
// "this one cannot be hit with a quick punch" reads before touching it.
function drawCarapace(ctx: CanvasRenderingContext2D) {
    for (const direction of [-1, 1]) {
        ctx.strokeStyle = '#32444a';
        ctx.lineWidth = 11;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(80 + direction * 25, 146);
        ctx.lineTo(80 + direction * 29, 170);
        ctx.stroke();
        ctx.fillStyle = '#243540';
        ctx.beginPath();
        ctx.ellipse(80 + direction * 31, 177, 17, 8, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = '#263a46';
    ctx.beginPath();
    ctx.ellipse(80, 126, 58, 42, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const direction of [-1, 1]) {
        ctx.fillStyle = '#ffe19b';
        ctx.beginPath();
        ctx.ellipse(80 + direction * 18, 132, 8, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a3944';
        ctx.beginPath();
        ctx.ellipse(80 + direction * 18, 134, 3, 5, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    const plate = ctx.createLinearGradient(30, 40, 130, 130);
    plate.addColorStop(0, '#b4c7c0');
    plate.addColorStop(0.45, '#6f8f93');
    plate.addColorStop(1, '#2d4852');
    path(
        ctx,
        [
            [17, 118],
            [20, 58, 80, 22, 140, 58],
            [143, 118, 120, 108, 80, 110],
            [40, 108, 17, 118],
        ],
        plate,
        '#d8c27c',
        5
    );
    ctx.strokeStyle = '#1f3640';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(80, 28);
    ctx.quadraticCurveTo(80, 70, 80, 108);
    ctx.moveTo(34, 62);
    ctx.quadraticCurveTo(80, 82, 126, 62);
    ctx.stroke();
    ctx.fillStyle = '#ffd678';
    const pearls: [number, number][] = [
        [30, 106],
        [52, 98],
        [80, 95],
        [108, 98],
        [130, 106],
    ];
    for (const [x, y] of pearls) {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
    }
    for (const direction of [-1, 0, 1])
        leaf(ctx, 80 + direction * 17, 36, 34, direction * -0.5, '#6a4c58', '#e59a78', 0.28);
}

// Tireur: a seed-pod plant whose trumpet points to the right; the view mirrors it toward the player.
function drawTireur(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = '#2f5d4a';
    ctx.lineWidth = 15;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(72, 188);
    ctx.bezierCurveTo(60, 160, 86, 146, 70, 118);
    ctx.stroke();
    for (const direction of [-1, 1])
        leaf(ctx, 72 + direction * 6, 178, 46, direction * 1.15, '#3f7a56', '#b5d37a', 0.38);
    const bulb = ctx.createRadialGradient(58, 82, 4, 70, 98, 50);
    bulb.addColorStop(0, '#f3a78a');
    bulb.addColorStop(0.6, '#c85d57');
    bulb.addColorStop(1, '#6d2f45');
    ctx.fillStyle = bulb;
    ctx.beginPath();
    ctx.ellipse(70, 100, 41, 44, 0, 0, Math.PI * 2);
    ctx.fill();
    path(
        ctx,
        [
            [92, 70],
            [138, 56, 150, 62, 150, 78],
            [150, 118, 140, 130, 92, 124],
        ],
        '#8c3e4d',
        '#3a2233',
        3
    );
    ctx.fillStyle = '#251622';
    ctx.beginPath();
    ctx.ellipse(146, 96, 9, 25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f0c08b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(146, 96, 9, 25, 0, 0, Math.PI * 2);
    ctx.stroke();
    const motes: [number, number][] = [
        [44, 92],
        [62, 86],
    ];
    for (const [x, y] of motes) {
        ctx.fillStyle = '#ffe19b';
        ctx.beginPath();
        ctx.ellipse(x, y, 8, 10, 0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2b2430';
        ctx.beginPath();
        ctx.ellipse(x + 2, y + 2, 3, 6, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    for (let index = 0; index < 5; index++) {
        const angle = -2.3 + index * 0.5;
        ctx.strokeStyle = '#f2c78a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(70 + Math.cos(angle) * 40, 100 + Math.sin(angle) * 42);
        ctx.lineTo(70 + Math.cos(angle) * 54, 100 + Math.sin(angle) * 56);
        ctx.stroke();
    }
}

// Luciole: a thorned flier with translucent wings; it hovers, so it needs no legs.
function drawLuciole(ctx: CanvasRenderingContext2D) {
    for (const direction of [-1, 1]) {
        ctx.save();
        ctx.translate(80 + direction * 16, 62);
        ctx.rotate(direction * 0.6);
        const wing = ctx.createLinearGradient(0, 0, direction * 50, -20);
        wing.addColorStop(0, '#d7f3e688');
        wing.addColorStop(1, '#8fd1cf33');
        ctx.fillStyle = wing;
        ctx.strokeStyle = '#d6efe3';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(direction * 26, -6, 34, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }
    const glow = ctx.createRadialGradient(80, 98, 4, 80, 98, 58);
    glow.addColorStop(0, '#ffe39688');
    glow.addColorStop(1, '#ffe39600');
    ctx.fillStyle = glow;
    ctx.fillRect(10, 30, 140, 140);
    const body = ctx.createRadialGradient(68, 88, 2, 80, 100, 36);
    body.addColorStop(0, '#ffe7a4');
    body.addColorStop(0.55, '#e0985c');
    body.addColorStop(1, '#6e3d4a');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(80, 100, 30, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let index = 0; index < 7; index++) {
        const angle = Math.PI * (0.15 + index * 0.12);
        ctx.strokeStyle = '#7a3f4b';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(80 + Math.cos(angle) * 30, 100 + Math.sin(angle) * 33);
        ctx.lineTo(80 + Math.cos(angle) * 43, 100 + Math.sin(angle) * 47);
        ctx.stroke();
    }
    ctx.fillStyle = '#fff6d2';
    ctx.beginPath();
    ctx.ellipse(80, 94, 16, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c2833';
    ctx.beginPath();
    ctx.ellipse(83, 97, 7, 10, 0, 0, Math.PI * 2);
    ctx.fill();
}

function drawGardienLegs(ctx: CanvasRenderingContext2D) {
    for (const direction of [-1, 1]) {
        ctx.strokeStyle = '#2e2a22';
        ctx.lineWidth = 34;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(160 + direction * 54, 318);
        ctx.bezierCurveTo(160 + direction * 70, 350, 160 + direction * 82, 362, 160 + direction * 96, 372);
        ctx.stroke();
        ctx.fillStyle = '#2a261f';
        ctx.beginPath();
        ctx.ellipse(160 + direction * 100, 376, 38, 14, 0, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawGardienTrunk(ctx: CanvasRenderingContext2D) {
    const bark = ctx.createLinearGradient(70, 90, 250, 330);
    bark.addColorStop(0, '#7d6140');
    bark.addColorStop(0.5, '#56412c');
    bark.addColorStop(1, '#2d2419');
    path(
        ctx,
        [
            [84, 330],
            [58, 230, 66, 140, 106, 92],
            [160, 70, 214, 92, 232, 140],
            [262, 230, 238, 292, 224, 330],
            [190, 348, 120, 348, 84, 330],
        ],
        bark,
        '#1f1912',
        5
    );
    ctx.strokeStyle = '#1e170f';
    ctx.lineWidth = 3;
    const cracks: [number, number, number, number][] = [
        [120, 130, 108, 230],
        [168, 112, 176, 250],
        [212, 140, 222, 238],
        [90, 256, 142, 290],
    ];
    for (const [x, y, x2, y2] of cracks) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo((x + x2) / 2 + 12, (y + y2) / 2, x2, y2);
        ctx.stroke();
    }
    ctx.fillStyle = '#6f9a4e';
    ctx.globalAlpha = 0.85;
    const moss: [number, number, number][] = [
        [96, 150, 16],
        [226, 176, 20],
        [150, 318, 22],
        [200, 120, 12],
    ];
    for (const [x, y, r] of moss) {
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.3, r, 0.3, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
}

function drawGardienArms(ctx: CanvasRenderingContext2D, lift: number) {
    for (const direction of [-1, 1]) {
        const reach = lift ? -118 : 22;
        const x = 160 + direction * 112;
        const y = 204 + reach;
        ctx.strokeStyle = '#5d4630';
        ctx.lineWidth = 36;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(160 + direction * 76, 170);
        ctx.quadraticCurveTo(160 + direction * 128, 182 + reach / 2, x, y);
        ctx.stroke();
        ctx.fillStyle = '#4a3825';
        ctx.strokeStyle = '#1f1912';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(x, y + 10, 34, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        for (let finger = -1; finger <= 1; finger++) {
            ctx.strokeStyle = '#6a4f34';
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(x + finger * 12, y + 24);
            ctx.lineTo(x + finger * 18, y + 48);
            ctx.stroke();
        }
    }
}

function drawGardienCrown(ctx: CanvasRenderingContext2D) {
    const crown: [number, number, number, number][] = [
        [104, 100, -0.9, 74],
        [136, 76, -0.35, 86],
        [182, 74, 0.3, 90],
        [214, 98, 0.85, 72],
    ];
    for (const [x, y, angle, length] of crown) leaf(ctx, x, y + 14, length, angle, '#4d7f45', '#b6d56a', 0.3);
    ctx.fillStyle = '#3a2d1f';
    ctx.beginPath();
    ctx.ellipse(160, 126, 58, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1f1912';
    ctx.lineWidth = 4;
    ctx.stroke();
}

function drawGardienEyes(ctx: CanvasRenderingContext2D, pose: string) {
    const dazed = pose === 'stun';
    for (const direction of [-1, 1]) {
        const x = 160 + direction * 24;
        if (dazed) {
            ctx.strokeStyle = '#d6b970';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(x - 12, 126);
            ctx.lineTo(x + 12, 132);
            ctx.stroke();
        } else {
            ctx.fillStyle = pose === 'raise' ? '#fff0b2' : '#ffc965';
            ctx.beginPath();
            ctx.ellipse(x, 124, 13, pose === 'raise' ? 16 : 11, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#2a1f14';
            ctx.beginPath();
            ctx.ellipse(x, 126, 4, 8, 0, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawDazeMarks(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = '#ffe19b';
    const marks: [number, number][] = [
        [104, 62],
        [160, 42],
        [216, 62],
    ];
    for (const [x, y] of marks) {
        path(
            ctx,
            [
                [x, y - 11],
                [x + 5, y],
                [x, y + 11],
                [x - 5, y],
            ],
            '#ffe19b'
        );
    }
}

// Gardien-racine: a bark golem. Three poses carry the fight: walking, arms raised (telegraph) and dazed.
function drawGardien(ctx: CanvasRenderingContext2D, pose: string) {
    const lift = pose === 'raise' ? -1 : 0;
    const dazed = pose === 'stun';
    ctx.save();
    if (dazed) {
        ctx.translate(160, 380);
        ctx.rotate(0.07);
        ctx.translate(-160, -380);
    }
    drawGardienLegs(ctx);
    drawGardienTrunk(ctx);
    drawGardienArms(ctx, lift);
    drawGardienCrown(ctx);
    drawGardienEyes(ctx, pose);
    if (dazed) drawDazeMarks(ctx);
    ctx.restore();
}

export function foePainting(kind = 'ronceur', pose = 'idle') {
    const big = kind === 'gardien';
    const image = makeCanvas(big ? 320 : 160, big ? 384 : kind === 'luciole' ? 160 : 192);
    const ctx = context2d(image);
    if (kind === 'carapace') drawCarapace(ctx);
    else if (kind === 'tireur') drawTireur(ctx);
    else if (kind === 'luciole') drawLuciole(ctx);
    else if (big) drawGardien(ctx, pose);
    else drawRonceur(ctx);
    return canvasTexture(image);
}
