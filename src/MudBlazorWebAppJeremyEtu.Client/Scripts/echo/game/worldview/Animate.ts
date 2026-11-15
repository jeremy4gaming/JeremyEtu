import type { SimState } from '../Simulation.ts';
import { cycleOn } from '../simulation/Core.ts';
import { platformTop } from '../Levels.ts';
import type { World } from './Build.ts';
import { required } from '../../../shared/required.ts';

export function animateTerrain(world: World, state: SimState, reduced: boolean) {
    for (const item of world.terrain) {
        const platform = item.platform;
        if (platform.motion) {
            item.object.position.y = platformTop(platform, state.time);
            item.edge.position.y = item.object.position.y + 0.01;
        }
        if (platform.orbit) {
            // Une plateforme en orbite se déplace en x comme en y : le dessin suit le rectangle de collision.
            item.object.position.x = platform.x + platform.w / 2;
            item.object.position.y = platform.y + platform.h;
            item.edge.position.y = item.object.position.y + 0.01;
        }
        if (platform.chased !== undefined) item.object.visible = !platform.broken;
        if (platform.when || platform.blink) item.object.visible = !platform.off;
        if (platform.crumble) {
            // A stepped-on plank trembles, then drops out of sight until it grows back.
            const trembling = platform.armed && !platform.broken && !reduced;
            const base = platformTop(platform, state.time);
            item.object.visible = item.edge.visible = !platform.broken;
            item.object.position.y = base + (trembling ? Math.sin(state.time * 90) * 0.04 : 0);
            item.edge.position.y = item.object.position.y + 0.01;
        }
    }
}

export function animateSprings(world: World, state: SimState) {
    for (const item of world.springs) {
        const age = state.time - (item.spring.at ?? -9);
        const springSquash = age < 0.3 ? Math.sin((age / 0.3) * Math.PI) : 0;
        item.cap.scale.y = 0.36 * (1 - springSquash * 0.5) + (age < 0.15 ? 0.08 : 0);
        item.cap.position.y = 0.42 - springSquash * 0.12;
    }
}

// La liane tenue pivote avec le joueur ; les autres reviennent doucement à la verticale.
export function animateRopes(world: World, state: SimState) {
    const swing = state.player.swing;
    for (const item of world.ropes) {
        const target = swing && swing.id === item.rope.id ? swing.angle : 0;
        item.angle += (target - item.angle) * (target === 0 ? 0.08 : 0.6);
        item.group.rotation.z = item.angle;
    }
}

export function animateUpdrafts(world: World, state: SimState, dt: number, reduced: boolean) {
    for (const item of world.updrafts) {
        const draft = item.draft;
        // Un vent (sans portance) file à l'horizontale dans son sens, et ne se montre que pendant sa rafale.
        if (draft.push && !draft.lift) {
            item.map.offset.y += dt * 1.6 * Math.sign(draft.push);
            item.column.visible = !draft.gust || cycleOn(draft.gust, state.time);
        } else item.map.offset.y -= dt * 0.9;
        item.column.material.opacity = 0.7 + (reduced ? 0 : Math.sin(state.time * 2 + draft.x) * 0.12);
    }
}

export function animateShots(world: World, state: SimState) {
    for (let index = 0; index < world.shots.length; index++) {
        const shot = state.shots[index];
        const sprites = required(world.shots[index], 'world.shots[index]');
        sprites.seed.visible = !!shot && shot.kind !== 'wave';
        sprites.wave.visible = !!shot && shot.kind === 'wave';
        if (!shot) continue;
        const target = shot.kind === 'wave' ? sprites.wave : sprites.seed;
        target.position.set(shot.x, shot.y, 3.9);
        if (shot.kind === 'wave') target.scale.x = 2.1 * Math.sign(shot.vx || 1);
        else {
            target.rotation.z = shot.kind === 'bolt' ? 0 : state.time * 9;
            // La foudre est un long trait vertical ; la glace et la graine gardent leur forme.
            target.scale.set(shot.kind === 'bolt' ? 0.4 : 0.8, shot.kind === 'bolt' ? shot.h : 0.8, 1);
        }
    }
}

export function animateHalos(world: World, state: SimState, reduced: boolean) {
    for (const item of world.frames) {
        item.halo.material.opacity =
            item.portal.id === state.nearPortal ? 0.09 + (reduced ? 0 : Math.sin(state.time * 2) * 0.025) : 0.015;
    }
}

export function animatePickups(world: World, state: SimState, reduced: boolean) {
    for (const item of world.pickups) {
        item.object.visible = !item.pickup.collected;
        item.object.rotation.y = reduced ? 0.2 : state.time * 1.3;
        item.object.position.y = item.pickup.y + (reduced ? 0 : Math.sin(state.time * 2 + item.pickup.x) * 0.055);
    }
}
