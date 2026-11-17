import * as THREE from 'three/webgpu';
import { canvasTexture, context2d, makeCanvas } from '../art/Canvas.ts';
import type { Level, SimState, Water } from '../Simulation.ts';
import { waterTop } from '../simulation/Water.ts';
import type { BuildContext } from './Context.ts';

// L'eau : un fond sombre derrière le décor, un voile translucide devant le héros (on le voit nager dedans) et une
// crête d'écume peinte qui suit la marée. Les trois plans sont redimensionnés à chaque image d'après waterTop.
const TINTS: Record<string, { deep: string; veil: string; foam: string }> = {
    marees: { deep: '#0b3a4a', veil: '#2a9bb0', foam: '#d8fbff' },
    orage: { deep: '#101c3a', veil: '#4a6fd0', foam: '#e2ecff' },
    jardins: { deep: '#123a2a', veil: '#3aa07a', foam: '#e6ffe8' },
};

// Une crête d'écume : une vague claire et quelques bulles, répétée sur la largeur de l'eau.
function foamPainting(colour: string) {
    const image = makeCanvas(256, 64);
    const ctx = context2d(image);
    ctx.fillStyle = colour;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, 64);
    for (let x = 0; x <= 256; x += 4) ctx.lineTo(x, 22 + Math.sin((x / 256) * Math.PI * 4) * 7);
    ctx.lineTo(256, 64);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillRect(0, 34, 256, 30);
    ctx.globalAlpha = 0.8;
    for (const [x, y, r] of [
        [30, 40, 4],
        [92, 46, 3],
        [150, 38, 5],
        [210, 48, 3],
    ] as const) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    const map = canvasTexture(image);
    map.wrapS = THREE.RepeatWrapping;
    return map;
}

export interface WaterView {
    water: Water;
    deep: THREE.Mesh;
    veil: THREE.Mesh;
    foam: THREE.Mesh;
    map: THREE.Texture;
}

// Une poursuite verticale (`axis: 'y'`) est une crue : une eau sans fond propre dont la surface est le danger.
// Elle est dessinée comme une eau ordinaire de 40 m de haut, visible seulement pendant sa poursuite.
const FLOOD_DEPTH = 40;
function floodWaters(level: Level): Water[] {
    return (level.chases ?? [])
        .filter((chase) => chase.axis === 'y')
        .map((chase) => ({
            id: `flood:${chase.id}`,
            x: chase.from - 6,
            y: -FLOOD_DEPTH,
            w: chase.to - chase.from + 12,
            h: 0,
        }));
}

export function buildWaters(ctx: BuildContext, level: Level): WaterView[] {
    const waters = [...(level.waters ?? []), ...floodWaters(level)];
    if (!waters.length) return [];
    const tint = TINTS[level.theme] ?? TINTS['marees']!;
    const deepMaterial = ctx.basic(tint.deep, { transparent: true, opacity: 0.92, depthWrite: false });
    const veilMaterial = ctx.basic(tint.veil, { transparent: true, opacity: 0.42, depthWrite: false });
    return waters.map((water) => {
        const map = ctx.ownMap(foamPainting(tint.foam));
        map.repeat.set(Math.max(1, Math.round(water.w / 3)), 1);
        const foamMaterial = ctx.basic('#ffffff', { map, transparent: true, depthWrite: false });
        const x = water.x + water.w / 2;
        const deep = ctx.mesh(ctx.plane, deepMaterial, x, water.y, 0.4, water.w, 1, 1);
        const veil = ctx.mesh(ctx.plane, veilMaterial, x, water.y, 4.6, water.w, 1, 1);
        const foam = ctx.mesh(ctx.plane, foamMaterial, x, water.y, 4.65, water.w, 0.55, 1);
        for (const part of [deep, veil, foam]) part.userData['dynamic'] = true;
        return { water, deep, veil, foam, map };
    });
}

export function animateWaters(views: WaterView[], state: SimState, dt: number, reduced: boolean) {
    for (const item of views) {
        const flood = item.water.id.startsWith('flood:');
        const live = !flood || state.chase?.id === item.water.id.slice(6);
        item.deep.visible = item.veil.visible = item.foam.visible = live;
        if (flood && !live) continue;
        const top = flood && state.chase ? state.chase.x : waterTop(item.water, state);
        const floor = flood ? top - FLOOD_DEPTH : item.water.y;
        const height = Math.max(0.05, top - floor);
        // Une eau vidée (arène de boss au repos) disparaît au lieu de laisser un trait d'écume.
        if (!flood && top - floor < 0.06) {
            item.deep.visible = item.veil.visible = item.foam.visible = false;
            continue;
        }
        item.deep.scale.y = item.veil.scale.y = height;
        item.deep.position.y = item.veil.position.y = floor + height / 2;
        item.foam.position.y = top - 0.12 + (reduced ? 0 : Math.sin(state.time * 2.4 + item.water.x) * 0.05);
        if (!reduced) item.map.offset.x += dt * (0.08 + (item.water.flow?.x ?? 0) * 0.05);
    }
}
