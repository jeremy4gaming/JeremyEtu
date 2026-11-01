import type * as THREE from 'three';
import type { SimState } from '../Simulation.ts';
import type { World } from './Build.ts';
import { animWisp } from './Creatures.ts';
import type { CageView, FoeView, GardienPoses, WispView } from './Types.ts';

type SimFoe = SimState['foes'][number];
type Launch = { dir: number; power: number };

interface FoeFrame {
    foe: SimFoe;
    state: SimState;
    dt: number;
    reduced: boolean;
    launch: Launch;
    life: number;
    age: number;
    hover: number;
}

const WISP_POOL_SLOTS = 12;

export function animateFoes(world: World, state: SimState, dt: number, reduced: boolean) {
    const enemies = new Map(state.foes.map((foe) => [foe.id, foe] as const));
    for (const item of world.foes) {
        const foe = enemies.get(item.id);
        if (!foe) {
            item.object.visible = false;
            item.alert.visible = false;
            continue;
        }
        const launch = foe.launch ?? { dir: 1, power: 0.45 };
        const life = 0.42 + launch.power * 0.3;
        const age = foe.alive ? 0 : state.time - foe.defeatedAt;
        item.object.visible = foe.alive || age < life;
        const hover = hoverOf(foe, state.time, age, life, launch.power);
        animateFoe(item, { foe, state, dt, reduced, launch, life, age, hover });
        const warning = foe.alive && (foe.telegraph > 0 || foe.phase === 'telegraph');
        item.alert.visible = warning;
        if (warning) item.alert.position.set(foe.x, foe.y + item.height + 0.4 + Math.sin(state.time * 16) * 0.06, 4.4);
    }
}

export function animateWispPool(world: World, pool: WispView[], root: THREE.Group, state: SimState, reduced: boolean) {
    let slot = 0;
    for (const foe of state.foes) {
        if (foe.kind !== 'wisp' || !foe.alive || world.wispIds.has(foe.id)) continue;
        if (slot >= WISP_POOL_SLOTS) break;
        let visual = pool[slot];
        if (!visual) {
            visual = world.buildWisp(foe, root);
            pool[slot] = visual;
        }
        animWisp(visual, foe.x, foe.y, state.time, reduced);
        visual.group.visible = true;
        slot++;
    }
    for (let index = slot; index < pool.length; index++) pool[index].group.visible = false;
}

function hoverOf(foe: SimFoe, time: number, age: number, life: number, power: number): number {
    if (foe.alive) return foe.kind === 'luciole' ? 0 : Math.sin(time * 4 + foe.x) * 0.04;
    return Math.sin((age / life) * Math.PI) * (0.9 + power * 1.8);
}

function animateFoe(item: FoeView, f: FoeFrame) {
    if (item.wisp) animateWispFoe(item.object, item.wisp, f);
    else if (item.cage) animateCage(item.cage, item.object, f);
    else if (item.actor) {
        // The 3D creature animates itself; only the defeat fly-away is added here.
        item.actor.update(f.foe, f.state, f.dt, { reduced: f.reduced });
        placeDefeated(item.object, f);
    } else animateSpriteFoe(item, f);
}

// Fluttering wings, bobbing body; caught wisps pop out of existence.
function animateWispFoe(object: THREE.Object3D, wisp: WispView, f: FoeFrame) {
    animWisp(wisp, f.foe.x, f.foe.y, f.state.time, f.reduced);
    object.visible = f.foe.alive;
}

function animateCage(cage: CageView, object: THREE.Object3D, f: FoeFrame) {
    const { state, reduced } = f;
    // Captive motes bob and sway; the opened cage flies apart like any other defeat.
    cage.motes.forEach((mote, index) => {
        mote.position.set(
            Math.sin(state.time * 2.1 + cage.seed + index * 2.1) * 0.24,
            0.85 + Math.sin(state.time * 2.7 + index * 1.3) * 0.22,
            Math.cos(state.time * 1.7 + index * 2.1) * 0.24
        );
    });
    object.rotation.y = reduced ? 0 : Math.sin(state.time * 0.8 + cage.seed) * 0.06;
    placeDefeated(object, f);
}

function placeDefeated(object: THREE.Object3D, f: FoeFrame) {
    const { foe, launch, age, life, hover } = f;
    if (foe.alive) {
        object.rotation.z = 0;
        object.scale.setScalar(1);
        return;
    }
    object.position.x += launch.dir * age * (3 + launch.power * 9);
    object.position.y += hover;
    object.rotation.z = -launch.dir * age * (2.7 + launch.power * 7);
    object.scale.setScalar(Math.max(0.08, 1 - age / life));
}

function animateSpriteFoe(item: FoeView, f: FoeFrame) {
    const { foe, state, reduced, launch, life, age, hover } = f;
    item.object.position.set(
        foe.x + (foe.alive ? 0 : launch.dir * age * (3 + launch.power * 9)),
        foe.y + item.lift + hover,
        3.6
    );
    item.object.rotation.z = foe.alive
        ? foe.exposed > 0
            ? Math.sin(state.time * 14) * 0.12
            : 0
        : -launch.dir * age * (2.7 + launch.power * 7);
    const mirror = foe.kind === 'tireur' ? foe.facing : 1;
    item.object.scale.set(
        item.width * mirror * (foe.alive ? 1 : Math.max(0.08, 1 - age / life)),
        item.height * (foe.phase === 'telegraph' && !reduced ? 1 + Math.sin(state.time * 30) * 0.03 : 1),
        1
    );
    if (item.poses && item.material) item.material.map = gardienPose(item.poses, foe.phase);
    // Tints carry state without needing sound: white guard flash, red hurt flash, amber warning, grey daze.
    if (item.material) item.material.color.set(foeTint(foe, state.time));
}

function gardienPose(poses: GardienPoses, phase: SimFoe['phase']) {
    if (phase === 'stun') return poses.stun;
    if (phase === 'telegraph') return poses.raise;
    return poses.idle;
}

function foeTint(foe: SimFoe, time: number): string {
    if (time - foe.guardAt < 0.14) return '#ffffff';
    if (time - foe.hurtAt < 0.2) return '#ff8d7a';
    if (foe.telegraph > 0 || foe.phase === 'telegraph') return '#ffd592';
    if (foe.exposed > 0) return '#b9bfe8';
    return '#ffffff';
}
