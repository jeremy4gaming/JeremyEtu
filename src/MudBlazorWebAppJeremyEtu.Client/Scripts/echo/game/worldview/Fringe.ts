import * as THREE from 'three/webgpu';
import { canvasTexture, context2d, makeCanvas, random } from '../art/Canvas.ts';
import type { Level } from '../Simulation.ts';
import type { BuildContext } from './Context.ts';
import type { ViewState } from './Types.ts';

// L'avant-plan : une frange de silhouettes sombres et floues au bas de l'écran (herbes et feuilles, roseaux et
// pieux, aiguilles de cristal), devant l'action et plus rapide qu'elle. Elle cadre l'image et creuse la profondeur
// sans jamais cacher la ligne de marche : seules quelques pointes montent haut, et rarement.
const TILE_METRES = 26;
const FRINGE: Record<string, { ink: string; kind: 'leaves' | 'reeds' | 'crystals' }> = {
    jardins: { ink: '#0b1d15', kind: 'leaves' },
    marees: { ink: '#08191f', kind: 'reeds' },
    orage: { ink: '#0a0d24', kind: 'crystals' },
};

type Ink = { ctx: CanvasRenderingContext2D; rng: () => number; w: number; h: number };

function blade({ ctx, rng, h }: Ink, x: number, tall: number, lean: number, width: number) {
    ctx.beginPath();
    ctx.moveTo(x - width, h);
    ctx.quadraticCurveTo(x + lean * 0.4, h - tall * 0.6, x + lean, h - tall);
    ctx.quadraticCurveTo(x + lean * 0.5 + width * 0.3, h - tall * 0.55, x + width, h);
    ctx.fill();
    if (rng() > 0.7) blade({ ctx, rng, h, w: 0 }, x + width * 2, tall * 0.6, -lean * 0.8, width * 0.8);
}

function leaf({ ctx, h }: Ink, x: number, size: number, tilt: number) {
    ctx.save();
    ctx.translate(x, h - size * 0.3);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.55, -size * 0.45, 0, -size);
    ctx.quadraticCurveTo(-size * 0.55, -size * 0.45, 0, 0);
    ctx.fill();
    ctx.restore();
}

function spike({ ctx, h }: Ink, x: number, tall: number, width: number, lean: number) {
    ctx.beginPath();
    ctx.moveTo(x - width, h);
    ctx.lineTo(x + lean, h - tall);
    ctx.lineTo(x + width, h);
    ctx.fill();
}

function drawKind(ink: Ink, kind: 'leaves' | 'reeds' | 'crystals') {
    const { rng, w, h } = ink;
    // Un talus continu en bas, puis des éléments clairsemés qui montent ; les plus hauts sont rares.
    ink.ctx.fillRect(0, h * 0.8, w, h);
    for (let x = 0; x < w; x += 6 + rng() * 10) {
        const tall = h * (0.22 + rng() * 0.28) * (rng() > 0.9 ? 1.9 : 1);
        if (kind === 'crystals') spike(ink, x, tall, 6 + rng() * 10, (rng() - 0.5) * 30);
        else blade(ink, x, tall, (rng() - 0.5) * 50, 3 + rng() * 4);
    }
    for (let x = 40; x < w - 40; x += 90 + rng() * 200) {
        if (kind === 'leaves')
            for (let k = 0; k < 4; k++) leaf(ink, x + k * 34, h * (0.55 + rng() * 0.35), (k - 1.5) * 0.45);
        else if (kind === 'reeds')
            ink.ctx.fillRect(x, h * (0.1 + rng() * 0.2), 10 + rng() * 6, h); // un pieu de ponton
        else spike(ink, x, h * (0.7 + rng() * 0.25), 18, (rng() - 0.5) * 40);
    }
}

function fringePainting(theme: string) {
    const look = FRINGE[theme] ?? FRINGE['jardins']!;
    const w = 2048;
    const h = 256;
    const image = makeCanvas(w, h);
    const ctx = context2d(image);
    ctx.filter = 'blur(3px)';
    ctx.fillStyle = look.ink;
    drawKind({ ctx, rng: random(theme.length * 131 + 7), w, h }, look.kind);
    const map = canvasTexture(image);
    map.wrapS = THREE.RepeatWrapping;
    return map;
}

export interface FringeView {
    mesh: THREE.Mesh;
    map: THREE.Texture;
}

export function buildFringe(ctx: BuildContext, level: Level): FringeView | null {
    if (!FRINGE[level.theme] || level.kind === 'hub') return null;
    const map = ctx.ownMap(fringePainting(level.theme));
    const material = ctx.basic('#ffffff', { map, transparent: true, depthWrite: false, opacity: 0.8 });
    const mesh = ctx.mesh(ctx.plane, material, 0, 0, 7, 1, 1, 1);
    mesh.userData['dynamic'] = true;
    mesh.renderOrder = 40;
    return { mesh, map };
}

// Collée au bas du cadre, elle défile 1,4 fois plus vite que le décor jouable : elle est plus près de l'œil.
export function animateFringe(fringe: FringeView | null, view: ViewState) {
    if (!fringe) return;
    const height = view.viewH * 0.2;
    fringe.mesh.scale.set(view.viewW * 1.02, height, 1);
    fringe.mesh.position.set(view.cameraX, view.cameraY - view.viewH / 2 + height / 2 - view.viewH * 0.02, 7);
    fringe.map.repeat.x = view.viewW / TILE_METRES;
    fringe.map.offset.x = ((view.cameraX * 1.4) / TILE_METRES) % 1;
}
