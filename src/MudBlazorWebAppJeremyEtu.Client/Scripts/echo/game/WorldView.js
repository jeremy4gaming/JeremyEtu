// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD_PALETTES, backdrop, terrainPainting, portraitPainting, spriteCanvas, drawSile, foePainting, shotPainting, draftPainting, foregroundPainting, canvasTexture } from './Art.js';
import { createParticles } from './Particles.js';
import { createFxRenderer } from './FxRenderer.js';
import { fxForEvent, fxContinuous } from './FxEvents.js';
import { starsFor, formatStars } from './Progress.js';
import { loadModel } from './Models.js';
import { createLoadTask, withTimeout } from './Loading.js';
import { createSileActor } from './SileActor.js';
import { createFoeActor } from './FoeActor.js';
import { createPropKit } from './PropKit.js';
import { createScenery } from './Scenery3D.js';
import { loadBackdrop, createBackdrop } from './Backdrop2D.js';
import { loadTerrain, createTerrainSprites } from './TerrainSprites.js';
import { createTerrainSkin } from './TerrainSkin.js';

// Blender-built models, loaded once. A model that fails to load leaves its entry out and the
// matching painted fallback is used, so the game never depends on a model file to start.
/**
 * @typedef {import('./Simulation.js').Level} Level
 * @typedef {import('./Simulation.js').SimState} SimState
 * @typedef {import('./Simulation.js').SimEvent} SimEvent
 * @typedef {import('./Simulation.js').Platform} Platform
 * @typedef {import('./Simulation.js').Spring} Spring
 * @typedef {import('./Simulation.js').Updraft} Updraft
 * @typedef {import('./Simulation.js').Gate} Gate
 * @typedef {import('./Simulation.js').Hazard} Hazard
 * @typedef {import('./Simulation.js').Pickup} Pickup
 * @typedef {import('./Simulation.js').Checkpoint} Checkpoint
 * @typedef {import('./Simulation.js').Portal & { art: { theme: string, id: string, number: number | string }, short: string, label: string }} HubPortal
 * @typedef {import('./Progress.js').Progress} Progress
 * @typedef {{ group: THREE.Group, wings: THREE.Mesh[], seed: number }} WispView
 * @typedef {{ group: THREE.Group, motes: THREE.Mesh[], seed: number }} CageView
 * @typedef {NonNullable<ReturnType<typeof createFoeActor>>} FoeActorView
 * @typedef {NonNullable<ReturnType<typeof createSileActor>>} SileActorView
 * @typedef {NonNullable<ReturnType<typeof createBackdrop>>} Backdrop2DView
 * @typedef {{ idle: THREE.Texture | null, raise: THREE.Texture, stun: THREE.Texture }} GardienPoses
 * @typedef {{ id: string, kind: string, object: THREE.Object3D, material: THREE.MeshBasicMaterial | null, alert: THREE.Mesh, poses: GardienPoses | null, width: number, height: number, lift: number, wisp?: WispView, cage?: CageView, actor?: FoeActorView | null }} FoeView
 * @typedef {{ group: THREE.Group, glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, haze: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, spikes: { spike: THREE.Mesh, base: number, row: number }[] }} ChaseWallView
 * @typedef {{ hazard: Hazard, jet: NonNullable<Hazard['jet']>, group: THREE.Group, outer: THREE.Mesh, inner: THREE.Mesh }} JetView
 * @typedef {{ platform: Platform, object: THREE.Object3D, edge: THREE.Object3D }} TerrainView
 * @typedef {'map' | 'normalMap' | 'emissiveMap' | 'alphaMap' | 'roughnessMap' | 'metalnessMap' | 'aoMap' | 'gradientMap'} TextureSlot
 * @typedef {THREE.Material & Partial<Record<TextureSlot, THREE.Texture | null>>} TexturedMaterial
 * @typedef {{ backdrop: import('./Backdrop2D.js').BackdropData | null, terrain: import('./TerrainSprites.js').TerrainData | null }} ThemePictures
 */

/** @type {Record<string, import('three/addons/loaders/GLTFLoader.js').GLTF>} */
const MODELS = {};
// Rough download weight per model so the bar moves with bytes, not file count.
/** @type {Readonly<Record<string, number>>} */
const MODEL_WEIGHTS = Object.freeze({ sile: 3.3, props: 1.2, gardien: 1.5, ronceur: 0.5, carapace: 0.6, tireur: 0.6, luciole: 0.4 });
const modelsTask = createLoadTask(async report => {
    const keys = Object.keys(MODEL_WEIGHTS); const totalWeight = keys.reduce((sum, key) => sum + MODEL_WEIGHTS[key], 0); const done = Object.fromEntries(keys.map(key => [key, 0]));
    const push = () => report(keys.reduce((sum, key) => sum + MODEL_WEIGHTS[key] * done[key], 0) / totalWeight);
    await withTimeout(Promise.all(keys.map(async key => { try { MODELS[key] = await loadModel(`${key}.glb`, fraction => { done[key] = fraction; push(); }); } catch { /* painted fallback */ } })), 45000);
});
/** @param {(fraction: number) => void} [onProgress] */
export function prepareModels(onProgress) {
    const off = onProgress ? modelsTask.subscribe(onProgress) : null;
    return modelsTask.start().finally(() => off?.());
}
// Pre-rendered pictures per theme (backdrop layers + terrain), loaded on demand and cached.
// ?debug&assets=<folder> reads them from another folder (used to try new art before it ships).
const ASSET_FOLDER = (() => { try { const query = new URL(location.href).searchParams; return query.has('debug') ? query.get('assets') : null; } catch { return null; } })();
/** @type {Map<string, ReturnType<typeof createThemeTask>>} */
const THEME_TASKS = new Map();
/** @type {Map<string, ThemePictures>} */
const THEME_READY = new Map();
/** @param {string} theme */
function createThemeTask(theme) {
    return createLoadTask(async report => {
            const folder = ASSET_FOLDER ?? theme; let backdropFraction = 0; let terrainFraction = 0;
            const push = () => report((backdropFraction + terrainFraction) / 2);
            const result = await withTimeout(Promise.all([
                loadBackdrop(folder, { onProgress: fraction => { backdropFraction = fraction; push(); } }),
                loadTerrain(folder, { onProgress: fraction => { terrainFraction = fraction; push(); } })
            ]), 30000, [null, null]);
            const [backdropData, terrainData] = result ?? [null, null];
            /** @type {ThemePictures} */
            const ready = { backdrop: backdropData, terrain: terrainData };
            THEME_READY.set(theme, ready);
            return ready;
        });
}
/** @param {string} theme */
function themeTask(theme) {
    let task = THEME_TASKS.get(theme);
    if (!task) { task = createThemeTask(theme); THEME_TASKS.set(theme, task); }
    return task;
}
/**
 * @param {string} theme
 * @param {(fraction: number) => void} [onProgress]
 */
export function prepareTheme(theme, onProgress) {
    const task = themeTask(theme); const off = onProgress ? task.subscribe(onProgress) : null;
    return task.start().catch(() => { /** @type {ThemePictures} */ const empty = { backdrop: null, terrain: null }; THEME_READY.set(theme, empty); return empty; }).finally(() => off?.());
}
/** @param {string} theme */
export const themeReady = theme => THEME_READY.has(theme);
const frame = () => new Promise(/** @param {(value?: unknown) => void} resolve */ resolve => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 60); });
import { configureRenderer, createLightRig, createPostFx, createQualityGovernor } from './PostFx.js';
import { platformTop } from './Levels.js';
import { MOVES } from './Simulation.js';

// Plane width, height and the offset of its centre above the enemy's feet, per kind.
/** @type {Readonly<Record<string, readonly [number, number, number]>>} */
const FOE_SPRITES = Object.freeze({ ronceur: [1.48, 1.73, 0.71], carapace: [1.58, 1.9, 0.86], tireur: [1.6, 1.92, 0.88], luciole: [1.4, 1.4, 0.45], gardien: [3.5, 4.2, 2.05] });
const SHOT_POOL = 14;

/**
 * @param {WispView} visual
 * @param {number} x
 * @param {number} y
 * @param {number} time
 * @param {boolean} reducedMotion
 */
function animWisp(visual, x, y, time, reducedMotion) {
    visual.wings.forEach((wing, index) => { wing.rotation.z = (index === 0 ? 1 : -1) * (0.5 + Math.sin(time * 26 + visual.seed) * (reducedMotion ? 0.1 : 0.45)); });
    visual.group.position.set(x, y + (reducedMotion ? 0 : Math.sin(time * 3.1 + visual.seed) * 0.06), 3.6);
}

/** @param {HTMLCanvasElement} canvas */
function context2d(canvas) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas unavailable');
    return context;
}

/**
 * @param {string} title
 * @param {string} subtitle
 * @param {string} color
 */
function labelTexture(title, subtitle, color) {
    const image = document.createElement('canvas'); image.width = 768; image.height = 192;
    const context = context2d(image); context.textAlign = 'center';
    context.fillStyle = color; context.font = '600 38px "Space Grotesk", sans-serif'; context.fillText(title, 384, 74, 710);
    context.fillStyle = '#d5ceac'; context.font = '23px "Space Grotesk", sans-serif'; context.fillText(subtitle, 384, 120, 700);
    return canvasTexture(image);
}

// reuse: the previous world's backdrop and hero, kept when only the streamed terrain changes (endless course),
// so a rebuild never re-uploads a picture or restarts the hero's animation.
/**
 * @param {Level} level
 * @param {{ backdrop2d: Backdrop2DView | null, heroActor: SileActorView | null } | null} [reuse]
 * @param {Progress | null} [progress]
 */
function createWorld(level, reuse = null, progress = null) {
    const root = new THREE.Group();
    /** @type {Set<THREE.BufferGeometry>} */
    const geometries = new Set();
    /** @type {Set<THREE.Material>} */
    const materials = new Set();
    /** @type {Set<THREE.Texture>} */
    const maps = new Set();
    const palette = WORLD_PALETTES[level.theme] ?? WORLD_PALETTES.jardins;
    /** @type {Map<string, THREE.BufferGeometry>} */
    const geometryCache = new Map();
    /** @type {Map<string, THREE.MeshBasicMaterial>} */
    const basicCache = new Map();
    /**
     * @template {THREE.BufferGeometry} T
     * @param {T} value
     * @returns {T}
     */
    const ownGeometry = value => { geometries.add(value); return value; };
    /**
     * @template {THREE.Material} T
     * @param {T} value
     * @returns {T}
     */
    const ownMaterial = value => { materials.add(value); return value; };
    /**
     * @template {THREE.Texture} T
     * @param {T} value
     * @returns {T}
     */
    const ownMap = value => { maps.add(value); return value; };
    /**
     * @param {string} key
     * @param {() => THREE.BufferGeometry} make
     */
    const geometry = (key, make) => {
        let cached = geometryCache.get(key);
        if (!cached) { cached = ownGeometry(make()); geometryCache.set(key, cached); }
        return cached;
    };
    /**
     * @param {THREE.ColorRepresentation} color
     * @param {THREE.MeshBasicMaterialParameters} [extra]
     */
    const basic = (color, extra = {}) => {
        if (Object.keys(extra).length) return ownMaterial(new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra }));
        const key = `basic/${String(color)}`;
        let cached = basicCache.get(key);
        if (!cached) { cached = ownMaterial(new THREE.MeshBasicMaterial({ color, toneMapped: false })); basicCache.set(key, cached); }
        return cached;
    };
    const plane = geometry('plane', () => new THREE.PlaneGeometry(1, 1));
    const sphere = geometry('sphere', () => new THREE.SphereGeometry(1, 12, 8));
    const box = geometry('box', () => new THREE.BoxGeometry(1, 1, 1));
    const soil = ownMap(terrainPainting(level.theme)); soil.wrapS = THREE.RepeatWrapping;
    const front = basic('#ffffff', { map: soil });
    const sides = ownMaterial(new THREE.MeshStandardMaterial({ color: palette.dark, roughness: 0.95 }));
    const moss = basic(palette.edge);
    const wood = ownMaterial(new THREE.MeshStandardMaterial({ color: '#906638', roughness: 0.67 }));
    const gold = ownMaterial(new THREE.MeshStandardMaterial({ color: '#d8b775', metalness: 0.28, roughness: 0.45 }));
    /** @type {{ painting: THREE.Mesh, map: THREE.Texture, speed: number }[]} */
    const backgrounds = [];
    /** @type {TerrainView[]} */
    const terrain = [];
    /** @type {{ portal: HubPortal, group: THREE.Group, halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[]} */
    const frames = [];
    /** @type {{ pickup: Pickup, object: THREE.Mesh }[]} */
    const pickups = [];
    /** @type {FoeView[]} */
    const foes = [];
    /** @type {{ checkpoint: Checkpoint, flag: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[]} */
    const checkpointFlags = [];
    /**
     * @template {THREE.BufferGeometry} G
     * @template {THREE.Material | THREE.Material[]} M
     * @param {G} geo
     * @param {M} mat
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} [sx]
     * @param {number} [sy]
     * @param {number} [sz]
     * @param {THREE.Object3D} [parent]
     * @returns {THREE.Mesh<G, M>}
     */
    const mesh = (geo, mat, x, y, z, sx = 1, sy = sx, sz = sx, parent = root) => {
        const object = new THREE.Mesh(geo, mat); object.position.set(x, y, z); object.scale.set(sx, sy, sz); parent.add(object); return object;
    };
    /**
     * @param {[number, number, number][]} points
     * @param {number} radius
     * @param {THREE.Material} material
     * @param {THREE.Object3D} [parent]
     */
    const tube = (points, radius, material, parent = root) => {
        const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
        const geo = ownGeometry(new THREE.TubeGeometry(curve, 28, radius, 5, false)); return mesh(geo, material, 0, 0, 0, 1, 1, 1, parent);
    };
    // Lit 3D terrain and layered scenery. If it cannot be built the painted version below is used.
    const pictures = THEME_READY.get(level.theme) ?? { backdrop: null, terrain: null };
    const backdrop2d = reuse?.backdrop2d ?? (pictures.backdrop ? createBackdrop(pictures.backdrop) : null);
    const terrain2d = pictures.terrain ? createTerrainSprites(pictures.terrain) : null;
    /** @type {ReturnType<typeof createScenery> | null} */
    let scenery = null;
    if (!backdrop2d || !terrain2d) { try { scenery = createScenery(level, { theme: level.theme, palette, reduced: false }); } catch { scenery = null; } }
    if (backdrop2d) root.add(backdrop2d.root);
    if (scenery) {
        root.add(scenery.root);
        if (backdrop2d) scenery.layers.forEach(layer => { layer.object.visible = false; });
        // Top foliage frames the sky; the bottom foliage is dropped because it hid the player's feet and the ground line.
        // Backdrop layers are pushed back so none of their foliage can poke in front of the terrain (z ≈ 2) or the actors.
        for (const layer of scenery.layers) if (layer.parallax < 1.2) { layer.object.updateMatrixWorld(true); const top = new THREE.Box3().setFromObject(layer.object).max.z; if (Number.isFinite(top) && top > 1.2) layer.object.position.z -= top - 1.2; }
        for (const layer of scenery.layers) if (layer.parallax >= 1.2) layer.object.traverse(/** @param {THREE.Object3D} node */ node => { if (node.userData.anchor === 'top') node.scale.setScalar(0.5); else if (node.userData.anchor === 'bottom') node.visible = false; });
    }
    const sceneryEdge = new THREE.Object3D();
    if (!scenery && !backdrop2d) for (let layer = 0; layer < 3; layer++) {
        const map = ownMap(backdrop(level.theme, layer)); map.wrapS = THREE.RepeatWrapping;
        const material = basic('#ffffff', { map, transparent: layer > 0, depthWrite: false, opacity: layer === 2 ? 0.74 : 1 });
        const painting = mesh(plane, material, 0, 0, -30 + layer * 7, 1, 1, 1);
        painting.renderOrder = -10 + layer; backgrounds.push({ painting, map, speed: [0.09, 0.17, 0.27][layer] });
    }
    const foregroundMap = ownMap(foregroundPainting(level.theme));
    const foreground = mesh(plane, basic('#ffffff', { map: foregroundMap, transparent: true, depthWrite: false, depthTest: false }), 0, 0, 6.6, 1, 1, 1); foreground.renderOrder = 20; foreground.userData.dynamic = true; foreground.visible = !scenery && !backdrop2d;
    // Ground rectangles are drawn as one soft hill skin (collision unchanged); ledges and planks keep their pictures.
    /** @type {ReturnType<typeof createTerrainSkin> | null} */
    let skin = null;
    if (terrain2d && backdrop2d && level.theme === 'jardins' && typeof document !== 'undefined') { try { skin = createTerrainSkin(level.platforms); root.add(skin.root); } catch { skin = null; } }
    for (const platform of level.platforms) {
        const top = platformTop(platform, 0); const depth = platform.kind === 'ground' ? 6.5 : 1;
        if (skin?.owns(platform)) { terrain.push({ platform, object: new THREE.Object3D(), edge: new THREE.Object3D() }); continue; }
        if (terrain2d) {
            const object = terrain2d.platformMesh(platform); object.position.set(platform.x + platform.w / 2, top, 0); object.userData.dynamic = !!(platform.motion || platform.crumble); root.add(object);
            terrain.push({ platform, object, edge: sceneryEdge });
        } else if (scenery) {
            const object = scenery.platformMesh(platform); object.position.set(platform.x + platform.w / 2, top, 0); object.userData.dynamic = !!(platform.motion || platform.crumble); root.add(object);
            terrain.push({ platform, object, edge: sceneryEdge });
        } else {
        const shape = new THREE.Shape();
        shape.moveTo(-platform.w / 2, 0); shape.lineTo(platform.w / 2, 0); shape.lineTo(platform.w / 2, -depth * 0.82);
        for (let x = platform.w / 2; x > -platform.w / 2; x -= 1.5) shape.quadraticCurveTo(x - 0.7, -depth - Math.sin(x * 2.4) * 0.15, Math.max(-platform.w / 2, x - 1.5), -depth * 0.87);
        shape.lineTo(-platform.w / 2, 0);
        const geo = ownGeometry(new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.06, bevelThickness: 0.08, steps: 1 }));
        const position = geo.attributes.position; const uv = geo.attributes.uv;
        for (let index = 0; index < position.count; index++) uv.setXY(index, (position.getX(index) / platform.w + 0.5) * Math.max(1, platform.w / 10), 1 + position.getY(index) / depth);
        const object = mesh(geo, [front, sides], platform.x + platform.w / 2, top, 0);
        object.userData.dynamic = !!(platform.motion || platform.crumble);
        const edge = mesh(box, moss, platform.x + platform.w / 2, top + 0.01, 1.25, platform.w, 0.1, 2.4); edge.userData.dynamic = !!(platform.motion || platform.crumble);
        terrain.push({ platform, object, edge });
        }
        if (platform.runnable) {
            // Glowing handholds on both faces: a wall that can be run up must be recognisable before touching it.
            const face = Math.min(platform.h, platform.face ?? 6); const light = basic(palette.light); const rune = basic(palette.edge);
            for (const x of [platform.x - 0.03, platform.x + platform.w + 0.03]) {
                mesh(box, rune, x, top - face / 2, 2.2, 0.09, face, 0.05);
                for (let y = top - 0.6; y > top - face; y -= 0.9) mesh(sphere, light, x, y, 2.24, 0.15, 0.24, 0.1);
            }
        }
        if (terrain2d || scenery || platform.motion || platform.crumble) continue;
        // Roots/grass are behind the actor, while the exact top remains readable.
        const count = Math.max(2, Math.min(14, Math.floor(platform.w / 2)));
        for (let index = 0; index < count; index++) {
            const x = platform.x + 0.5 + index * (platform.w - 1) / count;
            const blade = mesh(sphere, basic(index % 2 ? palette.green : palette.edge), x, top + 0.11, 0.7, 0.25, 0.16 + Math.sin(index * 3) * 0.04, 0.18);
            blade.rotation.z = Math.sin(index) * 0.4;
            if (index % 3 === 0) tube([[x, top - 0.04, 2.15], [x + 0.22, top - 0.7, 2.2], [x - 0.1, top - 1.4, 2.18], [x + 0.3, top - 1.8, 2.1]], 0.036, moss);
        }
    }
    const frameMaterial = basic('#f3dd91', { transparent: true, opacity: 0.04, depthWrite: false });
    const kit = MODELS.props ? createPropKit(MODELS.props, level, root, { portalTexture: portal => ownMap(portraitPainting(/** @type {HubPortal} */ (portal).art)) }) : null;
    if (level.kind === 'hub') for (const portal of /** @type {HubPortal[]} */ (level.portals)) {
        const group = new THREE.Group(); group.position.set(portal.x, portal.y + portal.h / 2, 0.2); root.add(group);
        const experience = portal.art;
        if (!kit) { const image = ownMap(portraitPainting(experience));
        mesh(plane, basic('#fff7e5', { map: image }), 0, 0, 1.3, portal.w, portal.h, 1, group); }
        if (!kit) for (const direction of [-1, 1]) {
            mesh(box, wood, direction * (portal.w / 2 + 0.15), 0, 1.55, 0.37, portal.h + 0.5, 0.42, group);
            mesh(box, gold, direction * (portal.w / 2 + 0.02), 0, 1.8, 0.065, portal.h + 0.14, 0.12, group);
            mesh(box, wood, 0, direction * (portal.h / 2 + 0.15), 1.55, portal.w + 0.64, 0.36, 0.42, group);
            mesh(box, gold, 0, direction * (portal.h / 2 + 0.02), 1.8, portal.w + 0.12, 0.065, 0.12, group);
            mesh(sphere, gold, direction * (portal.w / 2 + 0.14), portal.h / 2 + 0.14, 1.81, 0.16);
            tube([[direction * 1.55, portal.h / 2 + 0.5, 0.5], [direction * 1.45, portal.h / 2 + 2, 0], [direction * 1.05, portal.h / 2 + 2.8, -0.1]], 0.033, wood, group);
        }
        const halo = mesh(plane, frameMaterial.clone(), 0, 0, 1.83, portal.w + 0.2, portal.h + 0.2, 1, group); ownMaterial(halo.material);
        const stars = progress ? starsFor(progress, portal.id) : 0;
        const text = ownMap(labelTexture(portal.short, stars > 0 ? `${portal.label} · ${formatStars(stars)}` : portal.label, '#fff0c8'));
        mesh(plane, basic('#ffffff', { map: text, transparent: true, depthWrite: false }), 0, -portal.h / 2 - 0.73, 2.6, 7.2, 1.8, 1, group);
        frames.push({ portal, group, halo });
        // Illuminated pods, carved pedestals and dangling tassels frame each work.
        if (!kit) for (const direction of [-1, 1]) {
            const x = portal.x + direction * 3.7;
            mesh(sphere, wood, x, 0.65, 0.5, 0.44, 0.65, 0.38);
            mesh(sphere, basic('#f9d286'), x, 2.05, 0.9, 0.26, 0.44, 0.19);
            tube([[x, 1.1, 0.4], [x, 2.0, 0.4], [x + direction * 0.18, 2.9, 0.2]], 0.045, gold);
        }
    }
    for (const pickup of kit ? [] : level.pickups) {
        const material = basic(pickup.kind === 'memory' ? '#ceecd2' : '#ffe8a4');
        const geo = geometry(pickup.kind, () => pickup.kind === 'memory' ? new THREE.TorusGeometry(0.28, 0.052, 7, 28) : new THREE.OctahedronGeometry(0.19, 0));
        const object = mesh(geo, material, pickup.x, pickup.y, 3.1, 1, pickup.kind === 'memory' ? 1 : 1.3, 1);
        object.userData.dynamic = true; pickups.push({ pickup, object });
    }
    /** @type {FoeActorView[]} */
    const actors = [];
    /** @type {Map<string, THREE.Texture>} */
    const foeTextures = new Map();
    /**
     * @param {string} kind
     * @param {string} [pose]
     */
    const foeTexture = (kind, pose = 'idle') => {
        const key = `${kind}/${pose}`;
        let cached = foeTextures.get(key);
        if (!cached) { cached = ownMap(foePainting(kind, pose)); foeTextures.set(key, cached); }
        return cached;
    };
    const alertMap = ownMap((() => { const image = document.createElement('canvas'); image.width = 64; image.height = 64; const context = context2d(image); context.fillStyle = '#e8624f'; context.beginPath(); context.arc(32, 32, 27, 0, Math.PI * 2); context.fill(); context.strokeStyle = '#fff1c9'; context.lineWidth = 4; context.stroke(); context.fillStyle = '#fff1c9'; context.fillRect(28, 13, 8, 24); context.beginPath(); context.arc(32, 46, 5, 0, Math.PI * 2); context.fill(); return canvasTexture(image); })());
    // Bramble cage with three captive light-motes: code-built, animated in render (bob + sway).
    const cageBars = ownMaterial(new THREE.MeshStandardMaterial({ color: '#4a3826', roughness: 0.9 }));
    const cageGlow = basic('#ffe9a8', { transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    /**
     * @param {{ x: number, y: number }} foe
     * @returns {CageView}
     */
    const buildCage = foe => {
        const group = new THREE.Group(); group.position.set(foe.x, foe.y, 3.6); group.userData.dynamic = true;
        for (let bar = 0; bar < 6; bar++) {
            const angle = bar / 6 * Math.PI * 2;
            const post = mesh(box, cageBars, Math.cos(angle) * 0.5, 0.85, Math.sin(angle) * 0.5, 0.09, 1.7, 0.09, group);
            post.rotation.y = -angle;
        }
        for (const y of [0.08, 1.62]) mesh(geometry('cage-ring', () => new THREE.TorusGeometry(0.55, 0.07, 6, 20)), cageBars, 0, y, 0, 1, 1, 1, group).rotation.x = Math.PI / 2;
        /** @type {THREE.Mesh[]} */
        const motes = [];
        for (let mote = 0; mote < 3; mote++) {
            const dot = mesh(sphere, cageGlow, 0, 0.85, 0, 0.16, 0.22, 0.16, group);
            dot.userData.dynamic = true; motes.push(dot);
        }
        root.add(group);
        return { group, motes, seed: foe.x };
    };
    /** @type {CageView[]} */
    const cages = [];
    // Arena gates: a tall bramble wall per gate, in front of the actor plane. Vanishes when opened.
    const gateBars = ownMaterial(new THREE.MeshStandardMaterial({ color: '#3a2c20', roughness: 0.9 }));
    const gateGlow = ownMaterial(new THREE.MeshBasicMaterial({ color: '#ffd678', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    /** @type {{ gate: Gate, group: THREE.Group, rune: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[]} */
    const gateWalls = [];
    for (const gate of level.gates ?? []) {
        const group = new THREE.Group(); group.position.set(gate.x, gate.y, 4.5); group.userData.dynamic = true;
        for (let bar = 0; bar <= 6; bar++) mesh(box, gateBars, -0.3 + bar * 0.1 + (bar % 2) * 0.03, gate.h / 2, (bar % 2) * 0.06 - 0.03, 0.09, gate.h, 0.09, group).rotation.z = (bar % 2 ? -1 : 1) * 0.04;
        for (const y of [0.4, gate.h - 0.4]) mesh(box, gateBars, 0, y, 0, 0.9, 0.16, 0.2, group);
        const rune = mesh(sphere, gateGlow, 0, gate.h / 2, 0.15, 0.22, 0.3, 0.12, group); rune.userData.dynamic = true;
        root.add(group);
        gateWalls.push({ gate, group, rune });
    }
    // Poursuite : un mur de ronces sombres aux pointes rougeoyantes, déplacé chaque image selon l'état.
    /** @type {ChaseWallView | null} */
    let chaseWall = null;
    if ((level.chases ?? []).length) {
        const thorn = ownMaterial(new THREE.MeshStandardMaterial({ color: '#1d1626', roughness: 0.95 }));
        const ember = ownMaterial(new THREE.MeshBasicMaterial({ color: '#ff5a3a', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        const tipMaterial = ownMaterial(new THREE.MeshBasicMaterial({ color: '#ff8a3c', toneMapped: false }));
        const group = new THREE.Group(); group.position.set(-100, 0, 4.2); group.userData.dynamic = true; group.visible = false;
        // Horizontal gradient pictures: a red warning haze ahead of the wall and a black shadow behind it.
        /** @param {[number, string][]} stops */
        const gradient = (stops) => {
            const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 4; const g = context2d(canvas); const fill = g.createLinearGradient(0, 0, 256, 0);
            for (const [at, css] of stops) fill.addColorStop(at, css);
            g.fillStyle = fill; g.fillRect(0, 0, 256, 4); const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; return ownMap(texture);
        };
        const haze = mesh(plane, ownMaterial(new THREE.MeshBasicMaterial({ map: gradient([[0, 'rgba(255,70,30,0.8)'], [0.35, 'rgba(255,60,30,0.28)'], [1, 'rgba(255,60,30,0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })), 4.2, 5, -0.3, 8.4, 40, 1, group);
        mesh(plane, ownMaterial(new THREE.MeshBasicMaterial({ map: gradient([[0, 'rgba(8,4,14,0)'], [0.5, 'rgba(8,4,14,0.9)'], [1, 'rgba(8,4,14,1)']]), transparent: true, depthWrite: false, toneMapped: false })), -4.2, 5, -0.2, 8, 40, 1, group);
        /** @type {ChaseWallView['spikes']} */
        const spikes = [];
        for (let row = 0; row < 40; row++) {
            const length = 2.2 + ((row * 53) % 7) * 0.35; const spike = mesh(geometry('chase-spike', () => new THREE.ConeGeometry(0.42, 1, 6)), thorn, -0.6 + (row % 3) * 0.5, -8 + row * 0.5, (row % 2) * 0.2, 1, length, 1, group);
            spike.rotation.z = -Math.PI / 2 + ((row * 37) % 11 - 5) * 0.06; spike.position.x += length * 0.5; spike.userData.dynamic = true;
            const tip = mesh(geometry('chase-tip', () => new THREE.ConeGeometry(0.16, 0.5, 5)), tipMaterial, spike.position.x + length * 0.5 + 0.1, spike.position.y, spike.position.z + 0.05, 1, 1, 1, group); tip.rotation.z = spike.rotation.z;
            spikes.push({ spike, base: spike.position.y, row });
        }
        mesh(box, thorn, -1.6, 5, 0, 1.8, 40, 0.9, group);
        const glow = mesh(box, ember, 0.4, 5, 0.3, 0.5, 40, 0.2, group); glow.userData.dynamic = true;
        root.add(group);
        chaseWall = { group, glow, haze, spikes };
    }
    // Freed wisps: a glowing mint mote with two fluttering wings, code-built like the cages.
    /**
     * @param {{ x: number, y: number }} foe
     * @param {THREE.Object3D} parent
     * @returns {WispView}
     */
    const buildWisp = (foe, parent) => {
        const group = new THREE.Group(); group.position.set(foe.x, foe.y, 3.6); group.userData.dynamic = true;
        const body = mesh(sphere, basic('#d8ffe9', { transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0.3, 0, 0.18, 0.24, 0.18, group);
        body.userData.dynamic = true;
        /** @type {THREE.Mesh[]} */
        const wings = [];
        for (const side of [-1, 1]) {
            const wing = mesh(plane, basic('#eafff3', { transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }), side * 0.2, 0.42, 0, 0.3, 0.2, 1, group);
            wing.userData.dynamic = true; wings.push(wing);
        }
        parent.add(group);
        return { group, wings, seed: foe.x * 1.7 };
    };
    /** @type {WispView[]} */
    const wisps = [];
    /** @type {Set<string>} */
    const wispIds = new Set();
    for (const foe of level.enemies) {
        if (foe.kind === 'wisp') {
            const wisp = buildWisp(foe, root);
            wisps.push(wisp); wispIds.add(foe.id);
            const alert = mesh(plane, basic('#ffffff', { map: alertMap, transparent: true, depthWrite: false }), foe.x, foe.y + 1, 4.4, 0.7, 0.7, 1); alert.userData.dynamic = true; alert.visible = false;
            foes.push({ id: foe.id, kind: 'wisp', object: wisp.group, material: null, alert, poses: null, width: 0.5, height: 0.6, lift: 0.3, wisp });
            continue;
        }
        if (foe.kind === 'cage') {
            const cage = buildCage(foe);
            cages.push(cage);
            const alert = mesh(plane, basic('#ffffff', { map: alertMap, transparent: true, depthWrite: false }), foe.x, foe.y + 2.1, 4.4, 0.7, 0.7, 1); alert.userData.dynamic = true; alert.visible = false;
            foes.push({ id: foe.id, kind: 'cage', object: cage.group, material: null, alert, poses: null, width: 1.2, height: 1.7, lift: 0.85, cage });
            continue;
        }
        const [width, height, lift] = FOE_SPRITES[foe.kind] ?? FOE_SPRITES.ronceur;
        const actor = MODELS[foe.kind] ? createFoeActor(foe.kind, MODELS[foe.kind]) : null;
        if (actor) { root.add(actor.root); actors.push(actor); }
        const idle = actor ? null : foeTexture(foe.kind);
        const material = actor ? null : ownMaterial(new THREE.MeshBasicMaterial({ map: idle, transparent: true, alphaTest: 0.04, depthWrite: false, toneMapped: false }));
        const object = actor ? actor.root : mesh(plane, /** @type {THREE.MeshBasicMaterial} */ (material), foe.x, foe.y + lift, 3.6, width, height, 1); object.userData.dynamic = true;
        const alert = mesh(plane, basic('#ffffff', { map: alertMap, transparent: true, depthWrite: false }), foe.x, foe.y + height + 0.4, 4.4, 0.7, 0.7, 1); alert.userData.dynamic = true; alert.visible = false;
        const poses = !actor && foe.kind === 'gardien' ? { idle, raise: foeTexture('gardien', 'raise'), stun: foeTexture('gardien', 'stun') } : null;
        foes.push({ id: foe.id, kind: foe.kind, object, material, alert, poses, width, height, lift, actor });
    }
    const seedMap = ownMap(shotPainting('seed')); const waveMap = ownMap(shotPainting('wave'));
    /** @type {{ seed: THREE.Mesh, wave: THREE.Mesh }[]} */
    const shots = [];
    for (let index = 0; index < SHOT_POOL; index++) {
        const seed = mesh(plane, basic('#ffffff', { map: seedMap, transparent: true, depthWrite: false }), 0, 0, 3.9, 0.8, 0.8, 1); seed.userData.dynamic = true; seed.visible = false;
        const wave = mesh(plane, basic('#ffffff', { map: waveMap, transparent: true, depthWrite: false }), 0, 0, 3.9, 2.1, 0.7, 1); wave.userData.dynamic = true; wave.visible = false;
        shots.push({ seed, wave });
    }
    /** @type {{ spring: Spring, group: THREE.Group, cap: THREE.Mesh }[]} */
    const springs = [];
    for (const spring of kit ? [] : level.springs ?? []) {
        const group = new THREE.Group(); group.position.set(spring.x, spring.y, 3.3); group.userData.dynamic = true; root.add(group);
        mesh(box, wood, 0, 0.05, 0, 0.14, 0.5, 0.14, group);
        const cap = mesh(sphere, basic('#e9806c'), 0, 0.42, 0, spring.w * 0.5, 0.36, 0.42, group); cap.userData.dynamic = true;
        for (const [x, y] of [[-0.35, 0.5], [0.1, 0.62], [0.42, 0.44]]) mesh(sphere, basic('#fff0c8'), x * spring.w / 1.6, y, 0.34, 0.1, 0.07, 0.05, group).userData.dynamic = true;
        springs.push({ spring, group, cap });
    }
    /** @type {THREE.Texture[]} */
    const draftMaps = [];
    /** @type {{ draft: Updraft, column: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, map: THREE.Texture }[]} */
    const updrafts = [];
    for (const draft of level.updrafts ?? []) {
        const map = ownMap(draftPainting()); map.repeat.set(1, Math.max(1, draft.h / 4)); draftMaps.push(map);
        const column = mesh(plane, basic('#ffffff', { map, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }), draft.x + draft.w / 2, draft.y + draft.h / 2, 3.0, draft.w, draft.h, 1); column.userData.dynamic = true;
        updrafts.push({ draft, column, map });
    }
    /** @type {JetView[]} */
    const jets = [];
    for (const hazard of level.hazards) {
        if (!hazard.jet) continue;
        {
            // Timed forge jet: a copper nozzle with a flame that breathes with its cycle,
            // flickering small just before it fires so the rhythm reads before it hurts.
            const group = new THREE.Group(); group.position.set(hazard.x + hazard.w / 2, hazard.y, 2.65); group.userData.dynamic = true; root.add(group);
            const copper = ownMaterial(new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.5, metalness: 0.6 }));
            mesh(box, copper, 0, 0.15, 0, hazard.w, 0.3, 0.5, group);
            const outer = mesh(geometry('jet-outer', () => new THREE.ConeGeometry(0.34, 1, 7)), basic('#ff7a3c', { transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0.8, 0, 1, 1, 1, group);
            const inner = mesh(geometry('jet-inner', () => new THREE.ConeGeometry(0.18, 0.7, 7)), basic('#ffe9a8', { transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0.65, 0, 1, 1, 1, group);
            outer.userData.dynamic = true; inner.userData.dynamic = true;
            jets.push({ hazard, jet: hazard.jet, group, outer, inner });
        }
    }
    for (const hazard of kit ? [] : level.hazards) {
        if (hazard.jet) continue;
        const geo = geometry('thorn', () => new THREE.ConeGeometry(0.26, 0.6, 5)); const danger = basic('#eb836f');
        for (let index = 0; index < 3; index++) mesh(geo, danger, hazard.x + (index + 0.5) * hazard.w / 3, hazard.y + 0.28, 2.65, 1, 0.85 + (index % 2) * 0.3, 1);
    }
    for (const checkpoint of kit ? [] : level.checkpoints) {
        mesh(box, wood, checkpoint.x - 1.1, checkpoint.y + 1.3, 0.3, 0.08, 2.6, 0.08);
        const flag = mesh(plane, basic('#b8c891'), checkpoint.x - 0.55, checkpoint.y + 2, 0.4, 1, 0.55, 1);
        checkpointFlags.push({ checkpoint, flag });
    }
    if (!kit && level.kind !== 'hub' && level.kind !== 'infini') {
        const x = level.length + 0.2;
        const shape = geometry('goal', () => new THREE.TorusGeometry(1.55, 0.13, 8, 44, Math.PI));
        mesh(shape, gold, x, 2.2, 0.8);
        for (const side of [-1, 1]) mesh(box, gold, x + side * 1.55, 1.1, 0.8, 0.2, 2.2, 0.2);
        const label = ownMap(labelTexture('Le phare vous attend', 'Passez sous l’arche pour terminer', '#fff1c9'));
        mesh(plane, basic('#ffffff', { map: label, transparent: true, depthWrite: false }), x, 5, 1.0, 8, 2, 1);
    }
    const heroActor = reuse?.heroActor ?? (MODELS.sile ? createSileActor(MODELS.sile) : null);
    /** @type {HTMLCanvasElement | null} */
    let heroImage = null;
    /** @type {THREE.Texture | null} */
    let heroMap = null;
    /** @type {THREE.Object3D} */
    let hero;
    if (heroActor) { hero = heroActor.root; hero.position.set(level.spawn.x, level.spawn.y, 4.1); root.add(hero); }
    else {
        heroImage = spriteCanvas(); drawSile(heroImage, 'idle', 0);
        heroMap = ownMap(canvasTexture(heroImage));
        hero = mesh(plane, basic('#ffffff', { map: heroMap, transparent: true, alphaTest: 0.025, depthWrite: false }), level.spawn.x, level.spawn.y + 1.02, 4.1, 1.93, 2.5, 1);
        hero.userData.dynamic = true;
    }
    const shadow = mesh(geometry('shadow', () => new THREE.CircleGeometry(1, 28)), basic('#142c36', { transparent: true, opacity: 0.27, depthWrite: false }), level.spawn.x, level.spawn.y + 0.025, 2.6, 0.55, 0.08, 1); shadow.userData.dynamic = true;
    const wave = mesh(geometry('wave', () => new THREE.RingGeometry(0.9, 1, 48)), basic('#fff0b8', { transparent: true, opacity: 0, depthWrite: false }), 0, 0, 4.9); wave.userData.dynamic = true; wave.visible = false;
    const glow = mesh(geometry('hit', () => new THREE.RingGeometry(0.22, 0.26, 26)), basic('#ffe6a0', { transparent: true, opacity: 0, depthWrite: false }), 0, 0, 4.8); glow.userData.dynamic = true;
    root.updateMatrixWorld(true);
    /** @type {Map<THREE.Material, THREE.Mesh[]>} */
    const buckets = new Map();
    root.traverse(node => {
        const object = /** @type {THREE.Mesh} */ (node);
        if (!object.isMesh || object.userData.dynamic || Array.isArray(object.material) || object.material.transparent) return;
        for (let parent = object.parent; parent; parent = parent.parent) if (parent.userData.dynamic) return;
        let bucket = buckets.get(object.material);
        if (!bucket) { bucket = []; buckets.set(object.material, bucket); }
        bucket.push(object);
    });
    for (const [material, objects] of buckets) {
        if (objects.length < 3) continue;
        const parts = objects.map(object => (object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone()).applyMatrix4(object.matrixWorld));
        const merged = mergeGeometries(parts); for (const part of parts) part.dispose();
        if (!merged) continue;
        mesh(ownGeometry(merged), material, 0, 0, 0); for (const object of objects) object.removeFromParent();
    }
    return { root, palette, scenery, backdrop2d, terrain2d, kit, wispIds, buildWisp, animWisp, jets, gateWalls, chaseWall, hero, heroActor, heroImage, heroMap, shadow, glow, wave, foreground, foregroundMap, backgrounds, terrain, frames, pickups, foes, shots, springs, updrafts, checkpointFlags,
        dispose(keepShared = false) { skin?.dispose(); scenery?.dispose(); if (!keepShared) { backdrop2d?.dispose(); heroActor?.dispose(); } terrain2d?.dispose(); kit?.dispose(); for (const actor of actors) actor.dispose(); for (const geo of geometries) geo.dispose(); for (const material of materials) material.dispose(); for (const map of maps) map.dispose(); root.clear(); }
    };
}

/** @param {HTMLElement} host */
export async function createWorldView(host) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    configureRenderer(renderer); renderer.info.autoReset = false;
    renderer.domElement.setAttribute('aria-hidden', 'true'); host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-16, 16, 9, -9, 0.1, 95);
    const rig = createLightRig(scene, { theme: 'jardins' });
    const post = createPostFx(renderer, scene, camera, { quality: 'high', theme: 'jardins' });
    // Measured frame times step the post chain down on slow GPUs and back up when there is room.
    const governor = createQualityGovernor({ quality: 'high', onChange: quality => { post.setQuality(quality); rig.setShadowQuality?.(quality === 'high' ? 'high' : 'medium'); } });
    let lastFrame = 0;
    /** @type {ReturnType<typeof createWorld> | null} */
    let world = null;
    /** @type {Level | null} */
    let level = null; let disposed = false; let width = 1; let height = 1; let viewW = 32; let viewH = 18;
    let cameraX = 8; let cameraY = 2.2; let reduced = false;
    /** @type {Progress | null} */
    let progressData = null; let poseFrame = ''; let hitAge = 10; let waveAge = 10; let waveRadius = 3.8; let shake = 0; let shakePhase = 0;
    const resize = () => {
        if (disposed) return;
        const bounds = host.getBoundingClientRect(); width = Math.max(1, bounds.width); height = Math.max(1, bounds.height);
        const aspect = width / height;
        viewH = aspect < 0.85 ? Math.max(20, 10.5 / aspect) : 15;
        viewW = viewH * aspect; camera.left = -viewW / 2; camera.right = viewW / 2; camera.top = viewH / 2; camera.bottom = -viewH / 2; camera.updateProjectionMatrix(); post.setSize(width, height);
    };
    const particles = createParticles();
    const fx = createFxRenderer({});
    scene.add(fx.object);
    // Freed wisps are born mid-run, so they draw from a small shared pool instead of level entries.
    const wispRoot = new THREE.Group(); wispRoot.name = 'wisp-pool'; scene.add(wispRoot);
    /** @type {WispView[]} */
    const wispPool = [];
    const observer = new ResizeObserver(resize); observer.observe(host); resize();
    return {
        /**
         * @param {Level} next
         * @param {boolean} [preserveCamera]
         */
        load(next, preserveCamera = false) {
            if (disposed) return;
            const previous = world; if (previous) scene.remove(previous.root);
            level = next; world = createWorld(next, preserveCamera && previous ? { backdrop2d: previous.backdrop2d, heroActor: previous.heroActor } : null, progressData); previous?.dispose(preserveCamera); scene.background = world.scenery?.root.userData.background ?? new THREE.Color(world.palette.sky); scene.add(world.root); rig.setTheme(next.theme, true); post.setTheme(next.theme, true);
            if (!preserveCamera) { cameraX = next.spawn.x + viewW * 0.19; cameraY = next.spawn.y + (height > width ? viewH * 0.07 : 2.2); }
            if (!preserveCamera) { poseFrame = ''; hitAge = 10; waveAge = 10; shake = 0; particles.clear(); }
            for (const visual of wispPool) visual.group.visible = false;
        },
        /** @param {{ reducedMotion: boolean }} settings */
        setSettings(settings) { reduced = settings.reducedMotion; post.setReducedMotion(reduced); },
        /** @param {Progress | null} progress */
        setProgress(progress) { progressData = progress; },
        // How many particles a burst makes: fewer for reduced motion, never zero for feedback that matters.
        particleScale() { return reduced ? 0.4 : 1; },
        /**
         * @param {SimEvent} event
         * @param {import('./FxEvents.js').FxPlayer | null} [player]
         */
        effect(event, player = null) {
            if (!world) return;
            fxForEvent(event, player, particles, { reduced, theme: level?.theme });
            const x = event.x ?? 0; const y = event.y ?? 0;
            if (event.type === 'enemy-hit') { world.glow.position.set(x, y + 0.8, 4.6); hitAge = 0; shake = Math.max(shake, event.heavy ? 0.7 : 0.25); }
            else if (event.type === 'shockwave') { world.wave.position.set(x, y + 0.15, 4.9); waveAge = 0; waveRadius = event.radius ?? 0; shake = Math.max(shake, 0.6); }
            else if (event.type === 'hurt') { shake = Math.max(shake, 0.4); world.heroActor?.hurt(); }
            else if (event.type === 'guard') { world.glow.position.set(x, y, 4.6); hitAge = 0; }
            else if (event.type === 'boss-hit') { world.glow.position.set(x, y, 4.6); hitAge = 0; shake = Math.max(shake, 0.6); }
            else if (event.type === 'boss-slam') { world.wave.position.set(x, y + 0.15, 4.9); waveAge = 0; waveRadius = 6; shake = Math.max(shake, 1); }
        },
        /**
         * @param {SimState} state
         * @param {number} [delta]
         */
        render(state, delta = 0) {
            if (disposed || !world || !level) return;
            const p = state.player; const dt = Math.min(0.05, Math.max(0, delta));
            const desiredX = Math.max(viewW * 0.32 - 5, Math.min(Number.isFinite(level.length) ? level.length - viewW * 0.35 : Infinity, p.x + viewW * 0.19 + Math.max(-1, Math.min(1, p.vx / 10)) * 0.65));
            const desiredY = Math.max(height > width ? viewH * 0.07 : 2.2, p.y + (height > width ? viewH * 0.07 : 2.2));
            const blend = reduced ? 1 : 1 - Math.exp(-dt * 5.8);
            cameraX += (desiredX - cameraX) * blend; cameraY += (desiredY - cameraY) * blend;
            shake = reduced ? 0 : Math.max(0, shake - dt * 2.8); shakePhase += dt * 55;
            const jitterX = shake > 0 ? Math.sin(shakePhase * 2.9) * shake * 0.22 : 0; const jitterY = shake > 0 ? Math.cos(shakePhase * 3.7) * shake * 0.18 : 0;
            camera.position.set(cameraX + jitterX, cameraY + jitterY, 36); camera.lookAt(cameraX + jitterX, cameraY + jitterY, 0);
            world.backdrop2d?.update({ cameraX, cameraY, viewW, reduced, time: state.time });
            if (world.scenery) {
                for (const layer of world.scenery.layers) layer.object.position.x = cameraX * (1 - layer.parallax);
                world.scenery.update({ time: state.time, cameraX, cameraY, viewW, viewH, reduced });
            }
            for (const layer of world.backgrounds) { layer.painting.position.x = cameraX; layer.painting.position.y = cameraY; layer.painting.scale.set(viewW * 1.14, viewH * 1.15, 1); layer.map.offset.x = cameraX * layer.speed / 60; }
            // Squash on landing, stretch while moving fast vertically, a lean into the run: the feet stay anchored.
            const squash = reduced ? 0 : Math.min(1, p.landing / 0.14); const stretch = reduced || p.grounded ? 0 : Math.max(-0.1, Math.min(0.2, p.vy / 60));
            const sx = 1 + squash * 0.16 - stretch * 0.55; const sy = 1 - squash * 0.14 + stretch;
            if (world.heroActor) world.heroActor.update(p, dt, { reduced });
            else { world.hero.position.set(p.x, p.y + 0.02 + sy, 4.1); world.hero.scale.set(1.93 * sx * p.facing, 2.5 * sy, 1); world.hero.rotation.z = reduced || p.wallRun ? 0 : -Math.max(-1, Math.min(1, Math.abs(p.vx) / 10)) * 0.1 * p.facing * (p.grounded ? 1 : 0.5); }
            world.hero.visible = p.invulnerable <= 0 || reduced || Math.floor(state.time * 9) % 2 === 0;
            const pose = p.pounding ? 'pound' : p.wallRun ? 'wallrun' : p.gliding ? 'glide' : !p.grounded ? p.wall ? 'wall' : 'jump' : Math.abs(p.vx) > 0.4 ? 'run' : 'idle';
            const charge = p.charging && p.attack < 0 ? Math.min(1, p.charge / MOVES.chargeMin) : 0; const heavy = p.attackKind === 'heavy';
            const stamp = `${pose}/${Math.floor(state.time * 20)}/${p.attack >= 0 ? Math.floor(p.attack * 25) : -1}/${p.landing > 0}/${Math.round(charge * 8)}/${heavy}`;
            if (!world.heroActor && world.heroImage && world.heroMap && stamp !== poseFrame) { drawSile(world.heroImage, pose, reduced && pose === 'idle' ? 0 : state.time, p.attack, p.landing, charge, heavy); world.heroMap.needsUpdate = true; poseFrame = stamp; }
            world.shadow.position.x = p.x; world.shadow.position.y = p.grounded ? p.y + 0.025 : state.checkpoint.y + 0.025; world.shadow.material.opacity = p.grounded ? 0.27 : 0.10;
            for (const item of world.terrain) {
                const platform = item.platform;
                if (platform.motion) { item.object.position.y = platformTop(platform, state.time); item.edge.position.y = item.object.position.y + 0.01; }
                if (platform.crumble) {
                    // A stepped-on plank trembles, then drops out of sight until it grows back.
                    const trembling = platform.armed && !platform.broken && !reduced; const base = platformTop(platform, state.time);
                    item.object.visible = item.edge.visible = !platform.broken;
                    item.object.position.y = base + (trembling ? Math.sin(state.time * 90) * 0.04 : 0); item.edge.position.y = item.object.position.y + 0.01;
                }
            }
            for (const item of world.springs) {
                const age = state.time - (item.spring.at ?? -9); const squash = age < 0.3 ? Math.sin(age / 0.3 * Math.PI) : 0;
                item.cap.scale.y = 0.36 * (1 - squash * 0.5) + (age < 0.15 ? 0.08 : 0); item.cap.position.y = 0.42 - squash * 0.12;
            }
            for (const item of world.updrafts) { item.map.offset.y -= dt * 0.9; item.column.material.opacity = 0.7 + (reduced ? 0 : Math.sin(state.time * 2 + item.draft.x) * 0.12); }
            for (let index = 0; index < world.shots.length; index++) {
                const shot = state.shots[index]; const sprites = world.shots[index];
                sprites.seed.visible = !!shot && shot.kind === 'seed'; sprites.wave.visible = !!shot && shot.kind === 'wave';
                if (!shot) continue;
                const target = shot.kind === 'wave' ? sprites.wave : sprites.seed;
                target.position.set(shot.x, shot.y, 3.9);
                if (shot.kind === 'wave') target.scale.x = 2.1 * Math.sign(shot.vx || 1); else target.rotation.z = state.time * 9;
            }
            for (const item of world.frames) { item.halo.material.opacity = item.portal.id === state.nearPortal ? 0.09 + (reduced ? 0 : Math.sin(state.time * 2) * 0.025) : 0.015; }
            world.kit?.update(state, dt, reduced);
            for (const item of world.pickups) { item.object.visible = !item.pickup.collected; item.object.rotation.y = reduced ? 0.2 : state.time * 1.3; item.object.position.y = item.pickup.y + (reduced ? 0 : Math.sin(state.time * 2 + item.pickup.x) * 0.055); }
            const enemies = new Map(state.foes.map(foe => /** @type {const} */ ([foe.id, foe])));
            for (const item of world.foes) {
                const foe = enemies.get(item.id); if (!foe) { item.object.visible = false; item.alert.visible = false; continue; }
                const launch = foe.launch ?? { dir: 1, power: 0.45 }; const life = 0.42 + launch.power * 0.3;
                const age = foe.alive ? 0 : state.time - foe.defeatedAt;
                const flying = foe.kind === 'luciole';
                item.object.visible = foe.alive || age < life;
                const hover = foe.alive ? (flying ? 0 : Math.sin(state.time * 4 + foe.x) * 0.04) : Math.sin(age / life * Math.PI) * (0.9 + launch.power * 1.8);
                if (item.wisp) {
                    // Fluttering wings, bobbing body; caught wisps pop out of existence.
                    animWisp(item.wisp, foe.x, foe.y, state.time, reduced);
                    item.object.visible = foe.alive;
                } else if (item.cage) {
                    const cage = item.cage;
                    // Captive motes bob and sway; the opened cage flies apart like any other defeat.
                    cage.motes.forEach((mote, index) => {
                        mote.position.set(Math.sin(state.time * 2.1 + cage.seed + index * 2.1) * 0.24, 0.85 + Math.sin(state.time * 2.7 + index * 1.3) * 0.22, Math.cos(state.time * 1.7 + index * 2.1) * 0.24);
                    });
                    item.object.rotation.y = reduced ? 0 : Math.sin(state.time * 0.8 + cage.seed) * 0.06;
                    if (!foe.alive) { item.object.position.x += launch.dir * age * (3 + launch.power * 9); item.object.position.y += hover; item.object.rotation.z = -launch.dir * age * (2.7 + launch.power * 7); item.object.scale.setScalar(Math.max(0.08, 1 - age / life)); }
                    else { item.object.rotation.z = 0; item.object.scale.setScalar(1); }
                } else if (item.actor) {
                    // The 3D creature animates itself; only the defeat fly-away is added here.
                    item.actor.update(foe, state, dt, { reduced });
                    if (!foe.alive) { item.object.position.x += launch.dir * age * (3 + launch.power * 9); item.object.position.y += hover; item.object.rotation.z = -launch.dir * age * (2.7 + launch.power * 7); item.object.scale.setScalar(Math.max(0.08, 1 - age / life)); }
                    else { item.object.rotation.z = 0; item.object.scale.setScalar(1); }
                } else {
                    item.object.position.set(foe.x + (foe.alive ? 0 : launch.dir * age * (3 + launch.power * 9)), foe.y + item.lift + hover, 3.6);
                    item.object.rotation.z = foe.alive ? (foe.exposed > 0 ? Math.sin(state.time * 14) * 0.12 : 0) : -launch.dir * age * (2.7 + launch.power * 7);
                    const mirror = foe.kind === 'tireur' ? foe.facing : 1;
                    item.object.scale.set(item.width * mirror * (foe.alive ? 1 : Math.max(0.08, 1 - age / life)), item.height * (foe.phase === 'telegraph' && !reduced ? 1 + Math.sin(state.time * 30) * 0.03 : 1), 1);
                    if (item.poses && item.material) item.material.map = foe.phase === 'stun' ? item.poses.stun : foe.phase === 'telegraph' ? item.poses.raise : item.poses.idle;
                    // Tints carry state without needing sound: white guard flash, red hurt flash, amber warning, grey daze.
                    if (item.material) {
                        const flash = state.time - foe.guardAt < 0.14 ? '#ffffff' : state.time - foe.hurtAt < 0.2 ? '#ff8d7a' : foe.telegraph > 0 || foe.phase === 'telegraph' ? '#ffd592' : foe.exposed > 0 ? '#b9bfe8' : '#ffffff';
                        item.material.color.set(flash);
                    }
                }
                const warning = foe.alive && (foe.telegraph > 0 || foe.phase === 'telegraph');
                item.alert.visible = warning; if (warning) item.alert.position.set(foe.x, foe.y + item.height + 0.4 + Math.sin(state.time * 16) * 0.06, 4.4);
            }
            for (const item of world.checkpointFlags) item.flag.material.color.set(item.checkpoint.x <= state.checkpoint.x ? '#f9df9c' : '#93b58a');
            for (const item of world.gateWalls ?? []) {
                item.group.visible = !item.gate.open;
                if (!item.gate.open && !reduced) item.rune.material.opacity = 0.6 + Math.sin(state.time * 5 + item.gate.x) * 0.25;
            }
            if (world.chaseWall) {
                const wall = world.chaseWall;
                wall.group.visible = !!state.chase;
                if (state.chase) {
                    wall.group.position.x = state.chase.x; wall.group.position.y += (p.y - wall.group.position.y) * Math.min(1, dt * 3);
                    if (!reduced) { wall.glow.material.opacity = 0.25 + Math.sin(state.time * 9) * 0.1; wall.haze.material.opacity = 0.8 + Math.sin(state.time * 5) * 0.2; for (const item of wall.spikes) item.spike.position.y = item.base + Math.sin(state.time * 3 + item.row) * 0.08; }
                }
            }
            for (const item of world.jets ?? []) {
                const period = item.jet.on + item.jet.off;
                const phase = (state.time + (item.jet.phase ?? 0)) % period;
                const on = phase < item.jet.on;
                // A pilot flicker in the last moments warns before the jet fires.
                const warn = !on && phase > period - 0.35;
                const breathe = reduced ? 1 : 1 + Math.sin(state.time * (on ? 31 : 9) + item.hazard.x) * (on ? 0.12 : 0.3);
                const size = on ? 1 : warn ? 0.25 : 0.001;
                item.outer.scale.set(1, Math.max(0.001, size * breathe), 1);
                item.inner.scale.set(1, Math.max(0.001, size * (2 - breathe) * 0.9), 1);
                item.outer.visible = item.inner.visible = on || warn;
            }
            // Dynamic wisps freed from cages this run: reuse pool visuals, hide the rest.
            {
                let slot = 0;
                for (const foe of state.foes) {
                    if (foe.kind !== 'wisp' || !foe.alive || world.wispIds.has(foe.id)) continue;
                    if (slot >= 12) break;
                    let visual = wispPool[slot];
                    if (!visual) { visual = world.buildWisp(foe, wispRoot); wispPool[slot] = visual; }
                    world.animWisp(visual, foe.x, foe.y, state.time, reduced);
                    visual.group.visible = true;
                    slot++;
                }
                for (let index = slot; index < wispPool.length; index++) wispPool[index].group.visible = false;
            }
            waveAge += dt; world.wave.visible = waveAge < 0.4;
            if (world.wave.visible) { const t = waveAge / 0.4; world.wave.scale.set(0.3 + waveRadius * t, 0.06 + 0.3 * (1 - t), 1); world.wave.material.opacity = (1 - t) * 0.85; }
            // Continuous effects (run dust, wall-run streaks, glide trail, ambient motes), then draw.
            // Update before drawing: fresh spawns start at alpha 0 until their first update.
            fxContinuous(p, state, particles, dt, { reduced });
            particles.update(dt);
            fx.update(particles, camera);
            // The foreground framing moves faster than the ground, for depth at the rim of the screen.
            if (!world.scenery) { world.foreground.position.set(cameraX, cameraY, 6.6); world.foreground.scale.set(viewW * 1.14, viewH * 1.15, 1); world.foregroundMap.repeat.x = 1; world.foregroundMap.offset.x = cameraX * 2.2 / 60; }
            hitAge += dt; world.glow.visible = hitAge < 0.3; world.glow.material.opacity = Math.max(0, 1 - hitAge / 0.3) * 0.8; world.glow.scale.setScalar(1 + hitAge * 6);
            const now = performance.now(); if (lastFrame) governor.push(now - lastFrame); lastFrame = now;
            rig.update({ cameraX, cameraY, time: state.time });
            renderer.info.reset(); post.render(dt);
        },
        prepare: prepareTheme, ready: themeReady, models: prepareModels,
        // Uploads every texture and compiles every shader of the loaded level, then draws two frames, so the first
        // seconds of play never stutter. Runs behind the loading screen; onProgress gets 0..1.
        /** @param {(fraction: number) => void} [onProgress] */
        async warm(onProgress = () => {}) {
            if (disposed || !world) return;
            /** @type {Set<THREE.Texture>} */
            const textures = new Set();
            /** @type {TextureSlot[]} */
            const slots = ['map', 'normalMap', 'emissiveMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'gradientMap'];
            scene.traverse(node => {
                const object = /** @type {THREE.Object3D & { material?: TexturedMaterial | TexturedMaterial[] }} */ (node);
                for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
                    for (const key of slots) if (material[key]?.isTexture) textures.add(material[key]);
                }
            });
            const list = [...textures];
            for (let index = 0; index < list.length && !disposed; index++) {
                try { renderer.initTexture(list[index]); } catch { /* a texture that cannot upload is skipped, not fatal */ }
                onProgress(0.55 * (index + 1) / list.length);
                if (index % 3 === 2) await frame();
            }
            try { await withTimeout(renderer.compileAsync(scene, camera), 8000); } catch { /* compiled lazily instead */ }
            onProgress(0.8);
            if (disposed) return;
            post.render(0); await frame(); post.render(0); await frame();
            onProgress(1);
        },
        // QA only: lets a browser check inspect what is in the scene.
        get scene() { return scene; },
        snapshot: () => ({ width, height, viewW, viewH, cameraX, cameraY, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
        dispose() { if (disposed) return; disposed = true; observer.disconnect(); world?.dispose(); scene.remove(wispRoot); scene.clear(); renderer.renderLists.dispose(); renderer.dispose(); fx.dispose(); post.dispose(); rig.dispose(); renderer.domElement.remove(); renderer.forceContextLoss(); }
    };
}
