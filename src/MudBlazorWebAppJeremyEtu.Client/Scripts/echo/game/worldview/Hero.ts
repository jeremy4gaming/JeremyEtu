import * as THREE from 'three/webgpu';
import { canvasTexture, drawSile, shotPainting, spriteCanvas } from '../Art.ts';
import { createSileActor } from '../SileActor.ts';
import type { Level } from '../Simulation.ts';
import { MODELS } from './Assets.ts';
import type { BuildContext } from './Context.ts';
import type { SileActorView, WorldReuse } from './Types.ts';

const SHOT_POOL = 14;

export function buildShots(ctx: BuildContext) {
    const seedMap = ctx.ownMap(shotPainting('seed'));
    const waveMap = ctx.ownMap(shotPainting('wave'));
    const shots: { seed: THREE.Mesh; wave: THREE.Mesh }[] = [];
    for (let index = 0; index < SHOT_POOL; index++) {
        const seed = ctx.mesh(
            ctx.plane,
            ctx.basic('#ffffff', { map: seedMap, transparent: true, depthWrite: false }),
            0,
            0,
            3.9,
            0.8,
            0.8,
            1
        );
        seed.userData['dynamic'] = true;
        seed.visible = false;
        const wave = ctx.mesh(
            ctx.plane,
            ctx.basic('#ffffff', { map: waveMap, transparent: true, depthWrite: false }),
            0,
            0,
            3.9,
            2.1,
            0.7,
            1
        );
        wave.userData['dynamic'] = true;
        wave.visible = false;
        shots.push({ seed, wave });
    }
    return shots;
}

export function buildHero(
    ctx: BuildContext,
    level: Level,
    reuse: WorldReuse | null
): {
    hero: THREE.Object3D;
    heroActor: SileActorView | null;
    heroImage: HTMLCanvasElement | null;
    heroMap: THREE.Texture | null;
} {
    const heroActor = reuse?.heroActor ?? (MODELS['sile'] ? createSileActor(MODELS['sile']) : null);
    if (heroActor) {
        const hero: THREE.Object3D = heroActor.root;
        hero.position.set(level.spawn.x, level.spawn.y, 4.1);
        ctx.root.add(hero);
        return { hero, heroActor, heroImage: null, heroMap: null };
    }
    const heroImage = spriteCanvas();
    drawSile(heroImage, 'idle', 0);
    const heroMap = ctx.ownMap(canvasTexture(heroImage));
    const hero = ctx.mesh(
        ctx.plane,
        ctx.basic('#ffffff', { map: heroMap, transparent: true, alphaTest: 0.025, depthWrite: false }),
        level.spawn.x,
        level.spawn.y + 1.02,
        4.1,
        1.93,
        2.5,
        1
    );
    hero.userData['dynamic'] = true;
    return { hero, heroActor: null, heroImage, heroMap };
}

export function buildMarkers(ctx: BuildContext, level: Level) {
    const shadow = ctx.mesh(
        ctx.geometry('shadow', () => new THREE.CircleGeometry(1, 28)),
        ctx.basic('#142c36', { transparent: true, opacity: 0.27, depthWrite: false }),
        level.spawn.x,
        level.spawn.y + 0.025,
        2.6,
        0.55,
        0.08,
        1
    );
    shadow.userData['dynamic'] = true;
    const wave = ctx.mesh(
        ctx.geometry('wave', () => new THREE.RingGeometry(0.9, 1, 48)),
        ctx.basic('#fff0b8', { transparent: true, opacity: 0, depthWrite: false }),
        0,
        0,
        4.9
    );
    wave.userData['dynamic'] = true;
    wave.visible = false;
    const glow = ctx.mesh(
        ctx.geometry('hit', () => new THREE.RingGeometry(0.22, 0.26, 26)),
        ctx.basic('#ffe6a0', { transparent: true, opacity: 0, depthWrite: false }),
        0,
        0,
        4.8
    );
    glow.userData['dynamic'] = true;
    return { shadow, wave, glow };
}
