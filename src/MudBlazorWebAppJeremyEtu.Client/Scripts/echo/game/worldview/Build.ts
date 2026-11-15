import * as THREE from 'three/webgpu';
import { portraitPainting } from '../Art.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createPropKit } from '../PropKit.ts';
import type { Level } from '../Simulation.ts';
import type { Progress } from '../Progress.ts';
import { MODELS, picturesFor } from './Assets.ts';
import { buildCreatures, animWisp, buildWispView } from './Creatures.ts';
import { createBuildContext, type BuildContext } from './Context.ts';
import { buildHero, buildMarkers, buildShots } from './Hero.ts';
import { buildDoors, buildJets, buildRopes, buildSprings, buildThorns, buildUpdrafts } from './Hazards.ts';
import { buildChaseWall, buildGates, buildLanterns } from './Mechanisms.ts';
import { buildClimbMarks } from './MechKit.ts';
import { buildCheckpoints, buildGoal, buildPickups, buildPortals } from './Props.ts';
import { buildScenery } from './Scenery.ts';
import { buildTerrain } from './Terrain.ts';
import { buildWaters } from './Water.ts';
import { buildFringe } from './Fringe.ts';
import type { HubPortal, WorldReuse } from './Types.ts';

// reuse: the previous world's backdrop and hero, kept when only the streamed terrain changes (endless course),
// so a rebuild never re-uploads a picture or restarts the hero's animation.
export function createWorld(level: Level, reuse: WorldReuse | null = null, progress: Progress | null = null) {
    const root = new THREE.Group();
    const ctx = createBuildContext(level, root);
    const scenic = buildScenery(ctx, level, picturesFor(level.theme), reuse);
    const mechs = MODELS['mechs'] ?? null;
    const { skin, terrain } = buildTerrain(ctx, level, scenic, mechs);
    const kit = MODELS['props']
        ? createPropKit(MODELS['props'], level, root, {
              portalTexture: (portal) => ctx.ownMap(portraitPainting((portal as HubPortal).art)),
          })
        : null;
    const frames = buildPortals(ctx, level, kit, progress);
    const pickups = buildPickups(ctx, level, kit);
    const gateWalls = buildGates(ctx, level, mechs);
    const lanterns = buildLanterns(ctx, level);
    const chaseWall = buildChaseWall(ctx, level, mechs);
    const creatures = buildCreatures(ctx, level);
    const shots = buildShots(ctx);
    const springs = buildSprings(ctx, level, kit);
    const ropes = buildRopes(ctx, level);
    buildDoors(ctx, level);
    const updrafts = buildUpdrafts(ctx, level);
    const waters = buildWaters(ctx, level);
    const fringe = buildFringe(ctx, level);
    const jets = buildJets(ctx, level, mechs);
    const climbMarks = mechs ? buildClimbMarks(mechs, level, root) : [];
    buildThorns(ctx, level, kit);
    const checkpointFlags = buildCheckpoints(ctx, level, kit);
    buildGoal(ctx, level, kit);
    const { hero, heroActor, heroImage, heroMap } = buildHero(ctx, level, reuse);
    const { shadow, wave, glow } = buildMarkers(ctx, level);
    root.updateMatrixWorld(true);
    mergeStaticMeshes(ctx);
    return {
        root,
        palette: ctx.palette,
        scenery: scenic.scenery,
        backdrop2d: scenic.backdrop2d,
        terrain2d: scenic.terrain2d,
        kit,
        wispIds: creatures.wispIds,
        buildWisp: (foe: { x: number; y: number }, parent: THREE.Object3D) => buildWispView(ctx, foe, parent),
        animWisp,
        jets,
        climbMarks,
        gateWalls,
        lanterns,
        chaseWall,
        hero,
        heroActor,
        heroImage,
        heroMap,
        shadow,
        glow,
        wave,
        foreground: scenic.foreground,
        foregroundMap: scenic.foregroundMap,
        backgrounds: scenic.backgrounds,
        terrain,
        frames,
        pickups,
        foes: creatures.foes,
        shots,
        springs,
        ropes,
        updrafts,
        waters,
        fringe,
        checkpointFlags,
        dispose(keepShared = false) {
            skin?.dispose();
            scenic.scenery?.dispose();
            if (!keepShared) {
                scenic.backdrop2d?.dispose();
                heroActor?.dispose();
            }
            scenic.terrain2d?.dispose();
            kit?.dispose();
            for (const actor of creatures.actors) actor.dispose();
            disposeContext(ctx);
            root.clear();
        },
    };
}

export type World = ReturnType<typeof createWorld>;

function disposeContext(ctx: BuildContext) {
    for (const geo of ctx.geometries) geo.dispose();
    for (const material of ctx.materials) material.dispose();
    for (const map of ctx.maps) map.dispose();
}

// Static meshes that share a material are merged into one draw call; dynamic objects are left alone.
function mergeStaticMeshes(ctx: BuildContext) {
    const buckets = new Map<THREE.Material, THREE.Mesh[]>();
    ctx.root.traverse((node) => {
        const object = node as THREE.Mesh;
        if (
            !object.isMesh ||
            object.userData['dynamic'] ||
            Array.isArray(object.material) ||
            object.material.transparent
        )
            return;
        for (let parent = object.parent; parent; parent = parent.parent) if (parent.userData['dynamic']) return;
        let bucket = buckets.get(object.material);
        if (!bucket) {
            bucket = [];
            buckets.set(object.material, bucket);
        }
        bucket.push(object);
    });
    for (const [material, objects] of buckets) {
        if (objects.length < 3) continue;
        const parts = objects.map((object) =>
            (object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone()).applyMatrix4(
                object.matrixWorld
            )
        );
        const merged = mergeGeometries(parts);
        for (const part of parts) part.dispose();
        if (!merged) continue;
        ctx.mesh(ctx.ownGeometry(merged), material, 0, 0, 0);
        for (const object of objects) object.removeFromParent();
    }
}
