import type * as THREE from 'three/webgpu';
import { drawSile } from '../Art.ts';
import { MOVES } from '../Simulation.ts';
import type { Level, SimState } from '../Simulation.ts';
import type { World } from './Build.ts';
import type { ViewState } from './Types.ts';
import { CAMERA, cameraGoal, easeZoom } from './CameraRules.ts';

type Player = SimState['player'];

// How far above the footing the camera sits: a course shows more of what is overhead.
export function frameLift(view: ViewState, level: Level) {
    if (view.height > view.width) return view.viewH * 0.07;
    return level.kind === 'hub' ? 2.2 : view.viewH * 0.2;
}

// The picture stays calm through a hop and only pans once the player really climbs or drops.
function trackFooting(view: ViewState, p: SimState['player']) {
    if (p.grounded || p.wallRun) view.footY = p.y;
    else view.footY = Math.min(Math.max(view.footY, p.y - 3.2), p.y + 0.6);
}

// La taille effective du cadrage est la taille de base multipliée par le zoom ; la projection suit.
export function applyZoom(view: ViewState, camera: THREE.OrthographicCamera) {
    view.viewW = view.baseW * view.zoom;
    view.viewH = view.baseH * view.zoom;
    view.appliedZoom = view.zoom;
    camera.left = -view.viewW / 2;
    camera.right = view.viewW / 2;
    camera.top = view.viewH / 2;
    camera.bottom = -view.viewH / 2;
    camera.updateProjectionMatrix();
}

const groundFloors = new WeakMap<Level, number>();
// Hauteur du sol le plus bas du niveau, calculée une fois : c'est le plancher de la caméra.
function lowestGround(level: Level) {
    let floor = groundFloors.get(level);
    if (floor === undefined) {
        floor = 0;
        for (const item of level.platforms)
            if (item.kind === 'ground') floor = Math.min(floor, item.y + item.h + Math.min(0, item.rise ?? 0));
        groundFloors.set(level, floor);
    }
    return floor;
}

// Dans une salle secrète la caméra reste entre les murs de la salle (centrée si la salle est plus étroite que la vue).
function roomCameraX(level: Level, state: SimState, viewW: number, follow: number) {
    const room = state.room ? level.rooms?.find((item) => item.id === state.room) : undefined;
    if (!room) return null;
    if (room.to - room.from <= viewW) return (room.from + room.to) / 2;
    return Math.max(room.from + viewW / 2, Math.min(room.to - viewW / 2, follow));
}

export function followCamera(
    view: ViewState,
    camera: THREE.OrthographicCamera,
    level: Level,
    state: SimState,
    dt: number
) {
    const p = state.player;
    view.fallTime = p.vy < -CAMERA.fallSpeed ? view.fallTime + dt : 0;
    const goal = cameraGoal(state, view.fallTime);
    view.zoom = easeZoom(view.zoom, goal.zoom, goal.blend, dt, view.reduced);
    if (Math.abs(view.zoom - view.appliedZoom) > 0.001) applyZoom(view, camera);
    const { viewW, reduced } = view;
    const follow = goal.focusX ?? p.x + viewW * goal.lead + Math.max(-1, Math.min(1, p.vx / 10)) * 0.65;
    const desiredX =
        roomCameraX(level, state, viewW, follow) ??
        Math.max(
            viewW * 0.32 - 5,
            Math.min(Number.isFinite(level.length) ? level.length - viewW * 0.35 : Infinity, follow)
        );
    const minY = frameLift(view, level);
    trackFooting(view, p);
    // La caméra suit le joueur vers le bas jusqu'au point le plus bas du sol (ravines, puits), jamais en dessous.
    const desiredY = goal.lockY ?? Math.max(Math.min(0, lowestGround(level)) + minY, view.footY + minY) + goal.lift;
    const blend = reduced ? 1 : 1 - Math.exp(-dt * 5.8);
    view.cameraX += (desiredX - view.cameraX) * blend;
    view.cameraY += (desiredY - view.cameraY) * blend;
    view.shake = reduced ? 0 : Math.max(0, view.shake - dt * 2.8);
    view.shakePhase += dt * 55;
    const jitterX = view.shake > 0 ? Math.sin(view.shakePhase * 2.9) * view.shake * 0.22 : 0;
    const jitterY = view.shake > 0 ? Math.cos(view.shakePhase * 3.7) * view.shake * 0.18 : 0;
    camera.position.set(view.cameraX + jitterX, view.cameraY + jitterY, 36);
    camera.lookAt(view.cameraX + jitterX, view.cameraY + jitterY, 0);
}

export function animateBackdrops(world: World, view: ViewState, state: SimState) {
    const { cameraX, cameraY, viewW, viewH, reduced } = view;
    world.backdrop2d?.update({ cameraX, cameraY, viewW, viewH, reduced, time: state.time });
    if (world.scenery) {
        for (const layer of world.scenery.layers) layer.object.position.x = cameraX * (1 - layer.parallax);
        world.scenery.update({ time: state.time, cameraX, cameraY, viewW, viewH, reduced });
    }
    for (const layer of world.backgrounds) {
        layer.painting.position.x = cameraX;
        layer.painting.position.y = cameraY;
        layer.painting.scale.set(viewW * 1.14, viewH * 1.15, 1);
        layer.map.offset.x = (cameraX * layer.speed) / 60;
    }
}

export function animateHero(world: World, view: ViewState, state: SimState, dt: number) {
    const p = state.player;
    const { reduced } = view;
    const { sx, sy } = heroSquash(p, reduced);
    if (world.heroActor) world.heroActor.update(p, dt, { reduced });
    else placeSpriteHero(world.hero, p, sx, sy, reduced);
    world.hero.visible = p.invulnerable <= 0 || reduced || Math.floor(state.time * 9) % 2 === 0;
    refreshHeroPicture(world, view, state);
    world.shadow.position.x = p.x;
    world.shadow.position.y = p.grounded ? p.y + 0.025 : state.checkpoint.y + 0.025;
    world.shadow.material.opacity = p.grounded ? 0.27 : 0.1;
}

// Squash on landing, stretch while moving fast vertically, a lean into the run: the feet stay anchored.
function heroSquash(p: Player, reduced: boolean) {
    const squash = reduced ? 0 : Math.min(1, p.landing / 0.14);
    const stretch = reduced || p.grounded ? 0 : Math.max(-0.1, Math.min(0.2, p.vy / 60));
    return { sx: 1 + squash * 0.16 - stretch * 0.55, sy: 1 - squash * 0.14 + stretch };
}

// The painted hero is redrawn only when its pose, attack, charge or landing state changes.
function refreshHeroPicture(world: World, view: ViewState, state: SimState) {
    const p = state.player;
    const { reduced } = view;
    const { heroImage, heroMap } = world;
    const pose = heroPose(p);
    const charge = p.charging && p.attack < 0 ? Math.min(1, p.charge / MOVES.chargeMin) : 0;
    const heavy = p.attackKind === 'heavy';
    const stamp = `${pose}/${Math.floor(state.time * 20)}/${p.attack >= 0 ? Math.floor(p.attack * 25) : -1}/${p.landing > 0}/${Math.round(charge * 8)}/${heavy}`;
    if (world.heroActor || !heroImage || !heroMap || stamp === view.poseFrame) return;
    drawSile(heroImage, pose, reduced && pose === 'idle' ? 0 : state.time, p.attack, p.landing, charge, heavy);
    heroMap.needsUpdate = true;
    view.poseFrame = stamp;
}

function placeSpriteHero(hero: THREE.Object3D, p: Player, sx: number, sy: number, reduced: boolean) {
    hero.position.set(p.x, p.y + 0.02 + sy, 4.1);
    hero.scale.set(1.93 * sx * p.facing, 2.5 * sy, 1);
    hero.rotation.z =
        reduced || p.wallRun
            ? 0
            : -Math.max(-1, Math.min(1, Math.abs(p.vx) / 10)) * 0.1 * p.facing * (p.grounded ? 1 : 0.5);
}

function heroPose(p: Player): string {
    if (p.pounding) return 'pound';
    if (p.wallRun) return 'wallrun';
    if (p.gliding) return 'glide';
    if (!p.grounded) return p.wall ? 'wall' : 'jump';
    return Math.abs(p.vx) > 0.4 ? 'run' : 'idle';
}

export function animateWave(world: World, view: ViewState, dt: number) {
    view.waveAge += dt;
    world.wave.visible = view.waveAge < 0.4;
    if (world.wave.visible) {
        const t = view.waveAge / 0.4;
        world.wave.scale.set(0.3 + view.waveRadius * t, 0.06 + 0.3 * (1 - t), 1);
        world.wave.material.opacity = (1 - t) * 0.85;
    }
}

// The foreground framing moves faster than the ground, for depth at the rim of the screen.
export function animateForeground(world: World, view: ViewState) {
    if (world.scenery) return;
    world.foreground.position.set(view.cameraX, view.cameraY, 6.6);
    world.foreground.scale.set(view.viewW * 1.14, view.viewH * 1.15, 1);
    world.foregroundMap.repeat.x = 1;
    world.foregroundMap.offset.x = (view.cameraX * 2.2) / 60;
}

export function animateHitGlow(world: World, view: ViewState, dt: number) {
    view.hitAge += dt;
    world.glow.visible = view.hitAge < 0.3;
    world.glow.material.opacity = Math.max(0, 1 - view.hitAge / 0.3) * 0.8;
    world.glow.scale.setScalar(1 + view.hitAge * 6);
}
