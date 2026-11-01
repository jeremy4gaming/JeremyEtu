import * as THREE from 'three';

// Entirely original illustration assets generated locally. The game uses
// painted planes and sculpted terrain, not screenshots or extracted sprites.
export interface WorldPalette {
    sky: string;
    mist: string;
    dark: string;
    bark: string;
    green: string;
    leaf: string;
    light: string;
    ground: string;
    edge: string;
}

export const WORLD_PALETTES: Readonly<Record<string, WorldPalette>> = Object.freeze({
    galerie: {
        sky: '#172b2c',
        mist: '#59715b',
        dark: '#1e302b',
        bark: '#61442d',
        green: '#708c42',
        leaf: '#a7b66a',
        light: '#ffe5a0',
        ground: '#503d2b',
        edge: '#b1bc70',
    },
    jardins: {
        sky: '#174c64',
        mist: '#4da6a0',
        dark: '#133d40',
        bark: '#4c7652',
        green: '#3c7958',
        leaf: '#a7c65d',
        light: '#ffe49b',
        ground: '#245448',
        edge: '#a6ca67',
    },
    marees: {
        sky: '#28657a',
        mist: '#8db9a4',
        dark: '#254b4c',
        bark: '#865334',
        green: '#498774',
        leaf: '#c1ca82',
        light: '#ffd8a0',
        ground: '#685139',
        edge: '#bece8c',
    },
    orage: {
        sky: '#1b294b',
        mist: '#777aa0',
        dark: '#292b48',
        bark: '#536787',
        green: '#5b8f98',
        leaf: '#a3d5c3',
        light: '#ffdf9d',
        ground: '#405471',
        edge: '#bddad1',
    },
});

const makeCanvas = (width: number, height: number) => {
    const image = document.createElement('canvas');
    image.width = width;
    image.height = height;
    return image;
};
const random = (seed: number) => {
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

function context2d(image: HTMLCanvasElement) {
    const ctx = image.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return ctx;
}

export type PathCommand =
    [number, number] | [number, number, number, number] | [number, number, number, number, number, number];

function path(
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

function leaf(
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

function tree(
    ctx: CanvasRenderingContext2D,
    x: number,
    foot: number,
    height: number,
    width: number,
    p: WorldPalette,
    rng: () => number,
    near = false
) {
    const top = foot - height;
    const color = ctx.createLinearGradient(x - width, top, x + width, foot);
    color.addColorStop(0, p.dark);
    color.addColorStop(0.42, p.bark);
    color.addColorStop(0.69, p.green);
    color.addColorStop(1, p.dark);
    path(
        ctx,
        [
            [x - width * 1.8, foot + 20],
            [x - width * 0.6, foot - 35, x - width * 0.2, foot - 140, x - width * 0.7, foot - height * 0.42],
            [x - width * 1.4, foot - height * 0.7, x + width * 0.2, top + 70, x - width * 0.9, top],
            [x + width * 0.8, top],
            [x + width * 1.7, top + 135, x + width * 0.2, foot - height * 0.5, x + width * 0.6, foot - 130],
            [x + width * 0.7, foot - 65, x + width * 1.6, foot, x + width * 2.2, foot + 20],
        ],
        color
    );
    ctx.lineCap = 'round';
    for (let side = -1; side <= 1; side += 2) {
        ctx.strokeStyle = p.bark;
        ctx.lineWidth = width * 0.3;
        ctx.beginPath();
        ctx.moveTo(x, top + height * 0.3);
        ctx.bezierCurveTo(
            x + side * 95,
            top + height * 0.36,
            x + side * 185,
            top + height * 0.08,
            x + side * 260,
            top + height * 0.22
        );
        ctx.stroke();
        ctx.lineWidth = width * 0.12;
        ctx.strokeStyle = p.leaf;
        ctx.globalAlpha = 0.22;
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
    for (let index = 0; index < 24; index++) {
        ctx.globalAlpha = index % 3 ? 0.12 : 0.24;
        ctx.strokeStyle = index % 3 ? p.light : p.dark;
        ctx.lineWidth = 1 + rng() * 3;
        const px = x + (rng() - 0.5) * width * 1.5;
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.bezierCurveTo(px + 35, top + height * 0.3, px - 40, top + height * 0.6, px + 23, foot);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let index = 0; index < (near ? 120 : 85); index++) {
        const px = x + (rng() - 0.5) * 540;
        const py = top + rng() * 120 + 100;
        leaf(ctx, px, py, 45 + rng() * 85, (rng() - 0.5) * 3.4, index % 4 ? p.green : p.dark, p.leaf, 0.47);
    }
    for (let vine = 0; vine < 5; vine++) {
        const px = x + (vine - 2) * 62;
        const drop = 80 + rng() * 200;
        ctx.strokeStyle = p.green;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px, top + 155);
        ctx.bezierCurveTo(px + 15, top + 220, px - 20, top + drop + 140, px + 12, top + drop + 155);
        ctx.stroke();
        for (let index = 0; index < 6; index++)
            leaf(ctx, px + 4, top + 160 + (drop * index) / 6, 17 + rng() * 12, index % 2 ? 1.1 : -1.1, p.green, p.leaf);
    }
}

export function backdrop(theme: string, layer: number) {
    const p = WORLD_PALETTES[theme] ?? WORLD_PALETTES.jardins;
    const image = makeCanvas(1536, 864);
    const ctx = context2d(image);
    const rng = random(931 + layer * 733);
    if (layer === 0) {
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
    if (theme === 'galerie') {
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
    } else if (theme === 'marees') {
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
    } else if (theme === 'orage') {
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
    } else {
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
    if (layer === 1)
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
    for (let index = 0; index < 3000; index++) {
        ctx.fillStyle = index % 2 ? p.light : p.dark;
        ctx.globalAlpha = 0.025;
        ctx.fillRect(rng() * 1536, rng() * 864, 1 + rng() * 4, 1 + rng() * 3);
    }
    return canvasTexture(image);
}

export function terrainPainting(theme: string, width = 768) {
    const p = WORLD_PALETTES[theme] ?? WORLD_PALETTES.jardins;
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

export function portraitPainting(experience: { theme: string; id: string; number: number | string }) {
    const p = WORLD_PALETTES[experience.theme];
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
        for (const [x, y] of [
            [70, 330],
            [165, 285],
            [275, 340],
        ])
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

export function spriteCanvas() {
    return makeCanvas(224, 288);
}

export function drawSile(
    image: HTMLCanvasElement,
    pose: string,
    time: number,
    attack = -1,
    landing = 0,
    charge = 0,
    heavy = false
) {
    const ctx = context2d(image);
    ctx.clearRect(0, 0, 224, 288);
    ctx.save();
    const climbing = pose === 'wallrun';
    const running = pose === 'run' || climbing;
    const airborne = ['jump', 'glide', 'pound', 'wall', 'wallrun'].includes(pose);
    const stride = climbing ? Math.sin(time * 27) : running ? Math.sin(time * 19) : 0;
    const crouch = pose === 'crouch' || landing > 0;
    // Wall run: feet planted on the wall in front, torso leaning back and looking up.
    ctx.translate(climbing ? 142 : 112, 259);
    ctx.scale(crouch ? 1.07 : 1, crouch ? 0.86 : 1);
    ctx.rotate(climbing ? -0.5 : running ? -0.09 : pose === 'pound' ? 0.08 : 0);
    if (pose === 'glide') {
        ctx.strokeStyle = '#534f2b';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-30, -125);
        ctx.lineTo(-52, -217);
        ctx.moveTo(30, -125);
        ctx.lineTo(57, -217);
        ctx.stroke();
        for (const direction of [-1, 0, 1])
            leaf(ctx, direction * 24, -185, 91, direction * -0.95, '#567b45', '#d8db85', 0.46);
    }
    // Scarf, connected legs and arms: not Rayman's detached-limb silhouette.
    path(
        ctx,
        [
            [-14, -154],
            [-83, -163, -90, -141, -74, -135],
            [-42, -147, -25, -133, -12, -133],
        ],
        '#467f76',
        '#183d40',
        3
    );
    for (const direction of [-1, 1]) {
        ctx.strokeStyle = '#725537';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        const swing = stride * direction * 18;
        ctx.beginPath();
        ctx.moveTo(direction * 17, -43);
        ctx.lineTo(direction * 20 + swing, -14 - (airborne ? 9 : 0));
        ctx.stroke();
        ctx.fillStyle = '#283e42';
        ctx.beginPath();
        ctx.ellipse(
            direction * 22 + swing + 5,
            -5 - (airborne ? 10 : 0),
            18,
            8,
            stride * direction * 0.3,
            0,
            Math.PI * 2
        );
        ctx.fill();
    }
    const coat = ctx.createLinearGradient(-42, -160, 40, -37);
    coat.addColorStop(0, '#e0bc72');
    coat.addColorStop(0.4, '#ffdc8c');
    coat.addColorStop(1, '#927449');
    path(
        ctx,
        [
            [-33, -156],
            [-48, -101, -43, -49, -27, -37],
            [0, -23, 35, -38, 42, -49],
            [45, -94, 45, -129, 26, -156],
        ],
        coat,
        '#3a5141',
        3
    );
    ctx.strokeStyle = '#f7e4a9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1, -137);
    ctx.quadraticCurveTo(7, -86, -2, -46);
    ctx.stroke();
    const punch = attack >= 0 ? Math.sin(Math.min(1, attack / (heavy ? 0.52 : 0.34)) * Math.PI) : 0;
    for (const direction of [-1, 1]) {
        // While charging, the striking hand is drawn back; a heavy punch throws it farther.
        const handX = direction > 0 ? 45 - charge * 26 + punch * (heavy ? 50 : 38) : -45 - stride * 7;
        const handY = airborne ? -116 : -82 + stride * direction * 9 - punch * 26 + (direction > 0 ? charge * 12 : 0);
        ctx.strokeStyle = '#c8a160';
        ctx.lineWidth = 13;
        ctx.beginPath();
        ctx.moveTo(direction * 35, -129);
        ctx.quadraticCurveTo(direction * 49, -112, handX, handY);
        ctx.stroke();
        const hand = ctx.createRadialGradient(handX - 3, handY - 4, 1, handX, handY, 15);
        hand.addColorStop(0, '#fae7b6');
        hand.addColorStop(1, '#a88852');
        ctx.fillStyle = hand;
        ctx.beginPath();
        ctx.ellipse(handX, handY, 13 + punch * 4, 14, -0.2, 0, Math.PI * 2);
        ctx.fill();
        if (direction > 0 && charge > 0.08) {
            // A mint halo with a dark rim reads against the golden coat; it pulses once the strike is ready.
            const ready = charge >= 1;
            const radius = 20 + charge * 18 + (ready ? Math.sin(time * 30) * 3 : 0);
            const halo = ctx.createRadialGradient(handX, handY, 2, handX, handY, radius);
            halo.addColorStop(0, '#ffffff');
            halo.addColorStop(0.45, ready ? '#b8ffd8' : '#9fdcc0');
            halo.addColorStop(1, '#9fdcc000');
            ctx.save();
            ctx.globalAlpha = 0.45 + charge * 0.5;
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(handX, handY, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.35 + charge * 0.55;
            ctx.strokeStyle = ready ? '#1f7f66' : '#2f6a5a';
            ctx.lineWidth = ready ? 4 : 2.5;
            ctx.beginPath();
            ctx.arc(handX, handY, radius * 0.72, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
    }
    const face = ctx.createLinearGradient(-42, -230, 34, -156);
    face.addColorStop(0, '#fff3ce');
    face.addColorStop(1, '#c6ba83');
    ctx.fillStyle = face;
    ctx.strokeStyle = '#456451';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -192, 42, 43, 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const cap = ctx.createLinearGradient(-45, -252, 42, -204);
    cap.addColorStop(0, '#b7c478');
    cap.addColorStop(0.55, '#729852');
    cap.addColorStop(1, '#304f3e');
    path(
        ctx,
        [
            [-43, -206],
            [-59, -263, -2, -279, 37, -245],
            [56, -243, 74, -254, 86, -270],
            [83, -229, 54, -217, 34, -218],
            [4, -206, -22, -204, -43, -206],
        ],
        cap,
        '#314e3d',
        2
    );
    ctx.strokeStyle = '#d0d795';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-34, -232);
    ctx.bezierCurveTo(1, -256, 21, -229, 57, -243);
    ctx.stroke();
    const blink = time % 6 > 5.83;
    for (const direction of [-1, 1]) {
        const x = direction * 14;
        ctx.fillStyle = '#fffbdb';
        ctx.beginPath();
        ctx.ellipse(x, -191, 13, blink ? 3 : 17, direction * 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#233e42';
        ctx.beginPath();
        ctx.ellipse(x + 3, -188, 6, blink ? 2 : 9, 0, 0, Math.PI * 2);
        ctx.fill();
        if (!blink) {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(x + 5, -194, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.strokeStyle = '#54694a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-9, -169);
    ctx.quadraticCurveTo(3, -160, 18, -170);
    ctx.stroke();
    ctx.fillStyle = '#315e55';
    ctx.beginPath();
    ctx.ellipse(0, -146, 38, 9, -0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#80663c';
    ctx.fillRect(5, -112, 19, 29);
    ctx.fillStyle = '#ffeaaa';
    ctx.fillRect(9, -107, 11, 18);
    ctx.strokeStyle = '#d5c784';
    ctx.lineWidth = 2;
    ctx.strokeRect(5, -112, 19, 29);
    ctx.restore();
}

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
    for (const [x, y] of [
        [30, 106],
        [52, 98],
        [80, 95],
        [108, 98],
        [130, 106],
    ]) {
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
    for (const [x, y] of [
        [44, 92],
        [62, 86],
    ]) {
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
    for (const [x, y, x2, y2] of [
        [120, 130, 108, 230],
        [168, 112, 176, 250],
        [212, 140, 222, 238],
        [90, 256, 142, 290],
    ]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo((x + x2) / 2 + 12, (y + y2) / 2, x2, y2);
        ctx.stroke();
    }
    ctx.fillStyle = '#6f9a4e';
    ctx.globalAlpha = 0.85;
    for (const [x, y, r] of [
        [96, 150, 16],
        [226, 176, 20],
        [150, 318, 22],
        [200, 120, 12],
    ]) {
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.3, r, 0.3, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;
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
    const crown = [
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
    if (dazed) {
        ctx.fillStyle = '#ffe19b';
        for (const [x, y] of [
            [104, 62],
            [160, 42],
            [216, 62],
        ]) {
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

// Foreground framing: big dark leaves along the lower and upper edges only, so depth is
// felt at the screen's rim while the playing field stays clear.
export function foregroundPainting(theme: string) {
    const p = WORLD_PALETTES[theme] ?? WORLD_PALETTES.jardins;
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
