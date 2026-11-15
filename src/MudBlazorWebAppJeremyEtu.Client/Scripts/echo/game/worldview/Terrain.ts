import * as THREE from 'three/webgpu';
import { platformTop } from '../Levels.ts';
import { createTerrainSkin } from '../TerrainSkin.ts';
import type { Level, Platform } from '../Simulation.ts';
import type { BuildContext } from './Context.ts';
import type { SceneryParts } from './Scenery.ts';
import type { TerrainView } from './Types.ts';
import { spawnMech } from './MechKit.ts';
import type { MechModel } from './MechKit.ts';
import { required } from '../../../shared/required.ts';

type SkinRig = ReturnType<typeof createTerrainSkin>;

interface TerrainEnv {
    skin: SkinRig | null;
    scenic: SceneryParts;
    terrain: TerrainView[];
    mechs: MechModel | null;
}

export function buildTerrain(
    ctx: BuildContext,
    level: Level,
    scenic: SceneryParts,
    mechs: MechModel | null = null
): { skin: SkinRig | null; terrain: TerrainView[] } {
    const skin = createSkin(ctx, level, scenic);
    const terrain: TerrainView[] = [];
    const env: TerrainEnv = { skin, scenic, terrain, mechs };
    for (const platform of level.platforms) buildPlatform(ctx, platform, env);
    return { skin, terrain };
}

// Ground rectangles are drawn as one soft hill skin (collision unchanged); ledges and planks keep their pictures.
function createSkin(ctx: BuildContext, level: Level, scenic: SceneryParts): SkinRig | null {
    // Les Jardins gardent leur peau de collines ; Marées et Orage gardent leurs tuiles peintes, sauf si le niveau a des pentes.
    const sloped = level.platforms.some((item) => item.rise);
    if (
        !scenic.terrain2d ||
        !scenic.backdrop2d ||
        (level.theme !== 'jardins' && !sloped) ||
        typeof document === 'undefined'
    )
        return null;
    try {
        const skin = createTerrainSkin(level.platforms, { theme: level.theme, tile: scenic.terrain2d.groundTile() });
        ctx.root.add(skin.root);
        return skin;
    } catch {
        return null;
    }
}

function buildPlatform(ctx: BuildContext, platform: Platform, env: TerrainEnv) {
    const top = platformTop(platform, 0);
    if (env.skin?.owns(platform)) {
        env.terrain.push({ platform, object: new THREE.Object3D(), edge: new THREE.Object3D() });
        return;
    }
    const roof = env.mechs ? placeRoof(platform, top, env.mechs, ctx.root) : null;
    // A roof model replaces the painted plank; without the model the roof is drawn as the plank it collides as.
    env.terrain.push(roof ?? placePlatform(ctx, roofAsPlank(platform), top, env.scenic));
    if (platform.runnable && !env.mechs) addHandholds(ctx, platform, top);
    if (env.scenic.terrain2d || env.scenic.scenery || platform.motion || platform.crumble) return;
    addGrass(ctx, platform, top);
}

const ROOF_TILE: Readonly<Record<string, string>> = { pipe: 'PipeTile', glass: 'GlassTile' };
const TILE_LENGTH = 2;

const roofAsPlank = (platform: Platform): Platform =>
    platform.kind in ROOF_TILE ? { ...platform, kind: 'plank' } : platform;

// Low roofs (the copper pipe of the tides, the glass of the storm) are rows of modelled tiles.
function placeRoof(platform: Platform, top: number, mechs: MechModel, root: THREE.Group): TerrainView | null {
    const name = ROOF_TILE[platform.kind];
    if (!name) return null;
    const holder = new THREE.Group();
    holder.position.set(platform.x, top, 1.4);
    const count = Math.max(1, Math.round(platform.w / TILE_LENGTH));
    for (let index = 0; index < count; index++) {
        const tile = spawnMech(mechs, name, { thickness: 0.012 });
        if (!tile) return null;
        tile.scale.set(platform.w / count / TILE_LENGTH, 1, 1.6);
        tile.position.x = ((index + 0.5) * platform.w) / count;
        holder.add(tile);
    }
    root.add(holder);
    return { platform, object: holder, edge: new THREE.Object3D() };
}

function placePlatform(ctx: BuildContext, platform: Platform, top: number, scenic: SceneryParts): TerrainView {
    if (scenic.terrain2d)
        return placeSprite(ctx.root, scenic.terrain2d.platformMesh(platform), platform, top, scenic.sceneryEdge);
    if (scenic.scenery)
        return placeSprite(ctx.root, scenic.scenery.platformMesh(platform), platform, top, scenic.sceneryEdge);
    return paintedPlatform(ctx, platform, top);
}

function placeSprite(
    root: THREE.Group,
    object: THREE.Object3D,
    platform: Platform,
    top: number,
    edge: THREE.Object3D
): TerrainView {
    object.position.set(platform.x + platform.w / 2, top, 0);
    object.userData['dynamic'] = !!(
        platform.motion ||
        platform.crumble ||
        platform.orbit ||
        platform.blink ||
        platform.when
    );
    root.add(object);
    return { platform, object, edge };
}

function paintedPlatform(ctx: BuildContext, platform: Platform, top: number): TerrainView {
    const depth = platform.kind === 'ground' ? 6.5 : 1;
    const shape = new THREE.Shape();
    shape.moveTo(-platform.w / 2, 0);
    shape.lineTo(platform.w / 2, 0);
    shape.lineTo(platform.w / 2, -depth * 0.82);
    for (let x = platform.w / 2; x > -platform.w / 2; x -= 1.5)
        shape.quadraticCurveTo(
            x - 0.7,
            -depth - Math.sin(x * 2.4) * 0.15,
            Math.max(-platform.w / 2, x - 1.5),
            -depth * 0.87
        );
    shape.lineTo(-platform.w / 2, 0);
    const geo = ctx.ownGeometry(
        new THREE.ExtrudeGeometry(shape, {
            depth: 2,
            bevelEnabled: true,
            bevelSegments: 1,
            bevelSize: 0.06,
            bevelThickness: 0.08,
            steps: 1,
        })
    );
    const position = required(geo.attributes['position'], 'position attribute');
    const uv = required(geo.attributes['uv'], 'uv attribute');
    for (let index = 0; index < position.count; index++)
        uv.setXY(
            index,
            (position.getX(index) / platform.w + 0.5) * Math.max(1, platform.w / 10),
            1 + position.getY(index) / depth
        );
    const dynamic = !!(platform.motion || platform.crumble || platform.orbit || platform.blink || platform.when);
    const object = ctx.mesh(geo, [ctx.front, ctx.sides], platform.x + platform.w / 2, top, 0);
    object.userData['dynamic'] = dynamic;
    const edge = ctx.mesh(ctx.box, ctx.moss, platform.x + platform.w / 2, top + 0.01, 1.25, platform.w, 0.1, 2.4);
    edge.userData['dynamic'] = dynamic;
    return { platform, object, edge };
}

// Glowing handholds on both faces: a wall that can be run up must be recognisable before touching it.
function addHandholds(ctx: BuildContext, platform: Platform, top: number) {
    const face = Math.min(platform.h, platform.face ?? 6);
    const light = ctx.basic(ctx.palette.light);
    const rune = ctx.basic(ctx.palette.edge);
    for (const x of [platform.x - 0.03, platform.x + platform.w + 0.03]) {
        ctx.mesh(ctx.box, rune, x, top - face / 2, 2.2, 0.09, face, 0.05);
        for (let y = top - 0.6; y > top - face; y -= 0.9) ctx.mesh(ctx.sphere, light, x, y, 2.24, 0.15, 0.24, 0.1);
    }
}

// Roots/grass are behind the actor, while the exact top remains readable.
function addGrass(ctx: BuildContext, platform: Platform, top: number) {
    const count = Math.max(2, Math.min(14, Math.floor(platform.w / 2)));
    for (let index = 0; index < count; index++) {
        const x = platform.x + 0.5 + (index * (platform.w - 1)) / count;
        const blade = ctx.mesh(
            ctx.sphere,
            ctx.basic(index % 2 ? ctx.palette.green : ctx.palette.edge),
            x,
            top + 0.11,
            0.7,
            0.25,
            0.16 + Math.sin(index * 3) * 0.04,
            0.18
        );
        blade.rotation.z = Math.sin(index) * 0.4;
        if (index % 3 === 0)
            ctx.tube(
                [
                    [x, top - 0.04, 2.15],
                    [x + 0.22, top - 0.7, 2.2],
                    [x - 0.1, top - 1.4, 2.18],
                    [x + 0.3, top - 1.8, 2.1],
                ],
                0.036,
                ctx.moss
            );
    }
}
