import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { WorldPalette } from './Art.ts';
import { WORLD_PALETTES } from './Art.ts';
import { Kit } from './scenery/Kit.ts';
import { createMaterials } from './scenery/Materials.ts';
import { mod } from './scenery/MathUtil.ts';
import { buildPlatformGeometries } from './scenery/PlatformBody.ts';
import type { ScenePlatform } from './scenery/Types.ts';
import { buildGalerie } from './scenery/themes/Galerie.ts';
import { buildJardins } from './scenery/themes/Jardins.ts';
import { buildMarees } from './scenery/themes/Marees.ts';
import { buildOrage } from './scenery/themes/Orage.ts';
import { required } from '../../shared/required.ts';

// Lit 3D terrain and layered scenery for the orthographic camera. Everything is built from code:
// merged vertex-coloured geometry, a few procedural canvas textures and small shader tweaks
// (wind sway and per-vertex glow) shared by a handful of materials.
const BASE_Y = 2.2; // camera Y while the hero stands on y = 0 ground

type ThemeId = 'jardins' | 'marees' | 'orage' | 'galerie';
const THEME_BUILDERS: Record<ThemeId, (K: Kit) => void> = {
    jardins: buildJardins,
    marees: buildMarees,
    orage: buildOrage,
    galerie: buildGalerie,
};
const FOG_FOR: Record<ThemeId, [string, number, number]> = {
    jardins: ['#4da6a0', 55, 150],
    marees: ['#8db9a4', 55, 150],
    orage: ['#777aa0', 55, 150],
    galerie: ['#59715b', 55, 150],
};
const SKY_FOR: Record<ThemeId, string> = {
    jardins: '#2c6f6c',
    marees: '#28657a',
    orage: '#1b294b',
    galerie: '#172b2c',
};
const isThemeId = (id: string): id is ThemeId => Object.hasOwn(THEME_BUILDERS, id);
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();

type Frame = { t: number; cameraX: number; cameraY: number; viewW: number; viewH: number };

function updateLayers(kit: Kit, f: Frame): void {
    for (const layer of kit.layers) {
        const u = f.cameraX * layer.parallax;
        layer.object.position.y = (1 - layer.py) * (f.cameraY - BASE_Y);
        const snapped = layer.period ? Math.round(u / layer.period) * layer.period : 0;
        const base = f.cameraY - layer.object.position.y;
        for (const group of layer.groups) {
            group.position.x = snapped;
            const anchor = group.userData['anchor'];
            if (anchor !== 'world') group.position.y = base + (anchor === 'top' ? f.viewH / 2 : -f.viewH / 2);
        }
        for (const mesh of layer.follow) {
            const data = mesh.userData;
            mesh.position.x = u + (data['sx'] ?? 0) * f.viewW + (data['dx'] ?? 0);
            mesh.position.y = (data['followY'] ? base : 0) + (data['sy'] ?? 0) * f.viewH + (data['dy'] ?? 0);
            if (data['fit']) mesh.scale.set(f.viewW * 1.25, f.viewH * 1.25, 1);
        }
    }
}

function updateMotes(kit: Kit, f: Frame): void {
    const { t, cameraX, cameraY } = f;
    const spanX = f.viewW * 1.3;
    const spanY = f.viewH * 1.2;
    for (const mote of kit.motes) {
        for (const [i, d] of mote.data.entries()) {
            const sx = mod(d.fx * spanX + t * d.vx - cameraX * mote.parallax, spanX) - spanX / 2;
            const sy =
                mod(d.fy * spanY + t * d.vy - (cameraY - BASE_Y) * mote.py + Math.sin(t * 0.6 + d.phase) * 0.3, spanY) -
                spanY / 2;
            const s = d.size * (0.75 + 0.25 * Math.sin(t * 1.3 + d.phase));
            _mat.compose(_pos.set(cameraX + sx, cameraY + sy, 0), _quat.identity(), _scl.set(s, s, 1));
            mote.mesh.setMatrixAt(i, _mat);
        }
        mote.mesh.instanceMatrix.needsUpdate = true;
    }
}

export function createScenery(
    level: { theme?: string } | null | undefined,
    { theme, palette, reduced = false }: { theme?: string; palette?: WorldPalette; reduced?: boolean } = {}
) {
    const themeId = theme ?? level?.theme ?? 'jardins';
    const resolved: ThemeId = isThemeId(themeId) ? themeId : 'jardins';
    const pal = palette ?? required(WORLD_PALETTES[resolved], `WORLD_PALETTES[${resolved}]`);
    const uniforms = { time: uniform(0) };
    const mats = createMaterials(resolved, uniforms);
    const kit = new Kit(resolved, pal, mats);
    THEME_BUILDERS[resolved](kit);
    const root = new THREE.Group();
    root.name = 'scenery3d';
    for (const layer of kit.layers) root.add(layer.object);
    for (const extra of kit.extras) root.add(extra);
    for (const mote of kit.motes) root.add(mote.mesh);
    const [mist, near, far] = FOG_FOR[resolved];
    root.userData['background'] = new THREE.Color(SKY_FOR[resolved]);
    root.userData['fog'] = { color: new THREE.Color(mist), near, far };
    const terrain = new Map<string, THREE.BufferGeometry[]>();
    let disposed = false;
    const geometriesFor = (platform: ScenePlatform) => {
        const key = `${platform.id ?? ''}|${platform.w}|${platform.kind}`;
        let geometries = terrain.get(key);
        if (!geometries) {
            geometries = buildPlatformGeometries(platform, resolved);
            terrain.set(key, geometries);
        }
        return geometries;
    };
    const instances = new WeakSet();
    const api = {
        root,
        layers: kit.layers.map((layer) => ({ object: layer.object, parallax: layer.parallax })),
        // World-space mesh for one platform; pivot at the top centre of the platform (set position.y each frame for moving platforms).
        platformMesh(platform: ScenePlatform) {
            const geometries = geometriesFor(platform);
            const make = (geometry: THREE.BufferGeometry) => {
                const mesh = new THREE.Mesh(geometry, mats.terrain);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.name = `platform-${platform.id ?? ''}`;
                return mesh;
            };
            const object = geometries.length === 1 ? make(required(geometries[0], 'geometries[0]')) : new THREE.Group();
            if (geometries.length > 1) for (const geometry of geometries) object.add(make(geometry));
            object.position.set(platform.x + platform.w / 2, platform.y + platform.h, 0);
            instances.add(object);
            return object;
        },
        update({
            time = 0,
            cameraX = 0,
            cameraY = BASE_Y,
            viewW = 32,
            viewH = 18,
            reduced: calmNow,
        }: {
            time?: number;
            cameraX?: number;
            cameraY?: number;
            viewW?: number;
            viewH?: number;
            reduced?: boolean;
        } = {}) {
            if (disposed) return;
            const calm = calmNow ?? reduced;
            const t = calm ? 0 : time;
            uniforms.time.value = t;
            const frame: Frame = { t, cameraX, cameraY, viewW, viewH };
            updateLayers(kit, frame);
            updateMotes(kit, frame);
            for (const tick of kit.ticks) tick(t, calm);
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const geometries of terrain.values()) for (const geometry of geometries) geometry.dispose();
            terrain.clear();
            for (const geometry of kit.geometries) geometry.dispose();
            for (const mote of kit.motes) {
                mote.mesh.geometry.dispose();
                mote.mesh.dispose();
            }
            for (const material of mats.all) material.dispose();
            for (const texture of mats.textures) texture.dispose();
            root.clear();
        },
    };
    return api;
}
