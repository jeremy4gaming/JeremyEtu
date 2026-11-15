import * as THREE from 'three/webgpu';
import { backdrop, foregroundPainting } from '../Art.ts';
import { createBackdrop } from '../Backdrop2D.ts';
import { createScenery } from '../Scenery3D.ts';
import { createTerrainSprites } from '../TerrainSprites.ts';
import type { Level } from '../Simulation.ts';
import type { BuildContext } from './Context.ts';
import type { Backdrop2DView, BackgroundLayer, ThemePictures, WorldReuse } from './Types.ts';
import { required } from '../../../shared/required.ts';

type SceneryRig = ReturnType<typeof createScenery>;
type TerrainRig = ReturnType<typeof createTerrainSprites>;

export interface SceneryParts {
    backdrop2d: Backdrop2DView | null;
    terrain2d: TerrainRig | null;
    scenery: SceneryRig | null;
    sceneryEdge: THREE.Object3D;
    backgrounds: BackgroundLayer[];
    foreground: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    foregroundMap: THREE.Texture;
}

// Lit 3D terrain and layered scenery. If it cannot be built the painted version below is used.
export function buildScenery(
    ctx: BuildContext,
    level: Level,
    pictures: ThemePictures,
    reuse: WorldReuse | null
): SceneryParts {
    const backdrop2d = reuse?.backdrop2d ?? (pictures.backdrop ? createBackdrop(pictures.backdrop, level.theme) : null);
    const terrain2d = pictures.terrain ? createTerrainSprites(pictures.terrain) : null;
    const scenery = backdrop2d && terrain2d ? null : createSafeScenery(level, ctx.palette);
    if (backdrop2d) ctx.root.add(backdrop2d.root);
    if (scenery) {
        ctx.root.add(scenery.root);
        tuneScenery(scenery, !!backdrop2d);
    }
    const sceneryEdge = new THREE.Object3D();
    const backgrounds = !scenery && !backdrop2d ? paintedBackdrops(ctx, level) : [];
    const foregroundMap = ctx.ownMap(foregroundPainting(level.theme));
    const foreground = ctx.mesh(
        ctx.plane,
        ctx.basic('#ffffff', { map: foregroundMap, transparent: true, depthWrite: false, depthTest: false }),
        0,
        0,
        6.6,
        1,
        1,
        1
    );
    foreground.renderOrder = 20;
    foreground.userData['dynamic'] = true;
    foreground.visible = !scenery && !backdrop2d;
    return { backdrop2d, terrain2d, scenery, sceneryEdge, backgrounds, foreground, foregroundMap };
}

function createSafeScenery(level: Level, palette: BuildContext['palette']): SceneryRig | null {
    try {
        return createScenery(level, { theme: level.theme, palette, reduced: false });
    } catch {
        return null;
    }
}

function tuneScenery(scenery: SceneryRig, hasBackdrop: boolean) {
    if (hasBackdrop) {
        for (const layer of scenery.layers) layer.object.visible = false;
    }
    // Top foliage frames the sky; the bottom foliage is dropped because it hid the player's feet and the ground line.
    // Backdrop layers are pushed back so none of their foliage can poke in front of the terrain (z ≈ 2) or the actors.
    for (const layer of scenery.layers)
        if (layer.parallax < 1.2) {
            layer.object.updateMatrixWorld(true);
            const top = new THREE.Box3().setFromObject(layer.object).max.z;
            if (Number.isFinite(top) && top > 1.2) layer.object.position.z -= top - 1.2;
        }
    for (const layer of scenery.layers)
        if (layer.parallax >= 1.2)
            layer.object.traverse((node: THREE.Object3D) => {
                if (node.userData['anchor'] === 'top') node.scale.setScalar(0.5);
                else if (node.userData['anchor'] === 'bottom') node.visible = false;
            });
}

function paintedBackdrops(ctx: BuildContext, level: Level): BackgroundLayer[] {
    const layers: BackgroundLayer[] = [];
    for (let layer = 0; layer < 3; layer++) {
        const map = ctx.ownMap(backdrop(level.theme, layer));
        map.wrapS = THREE.RepeatWrapping;
        const material = ctx.basic('#ffffff', {
            map,
            transparent: layer > 0,
            depthWrite: false,
            opacity: layer === 2 ? 0.74 : 1,
        });
        const painting = ctx.mesh(ctx.plane, material, 0, 0, -30 + layer * 7, 1, 1, 1);
        painting.renderOrder = -10 + layer;
        layers.push({ painting, map, speed: required([0.09, 0.17, 0.27][layer], 'speeds[layer]') });
    }
    return layers;
}
