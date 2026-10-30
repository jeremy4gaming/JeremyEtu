// @ts-check
// World scene: environment, lights, rider mesh, particles/trail, streamed 48-unit
// chunks (terrain tiles, skyways, scenery, landmarks, pebbles, pickups) and their
// disposal. Owns everything clearScene() tears down.
// Pebbles and aqueduct piers of all live chunks share one level-lifetime
// InstancedMesh each (state.chunkInstances, H2-006): chunks only carry their
// matrices, so streaming never compiles a new shader.
// R2 features (state.featureMeshes, Features.js placement): every visible rail
// (stone body, joint-cut warm top edge, posts and lead-in plinth) is one
// InstancedMesh on the shared rock material; thermal columns (soft haze and
// rising motes) are one additive InstancedMesh. Both live for the level.
// Voyage (R2b, state.sequence): chunks straddling a boundary take each act's own
// level (skyway arch and fascia, rewards, rails), scenery and landmarks mix
// across the 96 u transition, and updateEnvironment drives the environment's
// transition, adoption and time override. With state.sequence = null every
// path below is the historical single-level one.
// R3 living world: updateEnvironment writes state.weather once per frame
// (Weather.js schedule of (state.runSeed, course, act)), hands it to the
// environment (fog/sky/lights/beacons) and the weather particles (rain / sand
// streaks, mist / dust banks: state.weatherParticles). The three distant ridges
// are the environment's camera-scrolled parallax layers (1 draw each), so
// chunks no longer carry their per-chunk ridge meshes.
// Horizons 3.0 Flow V2 (seeded terrain, WorldSequence.actLayout): forks move per
// act (skyway decks split at their gaps, reward lines follow the fork), relics
// of generated acts follow the terrain (layout.relics), and obstacles plus the
// chasm lip stones are one level-lifetime InstancedMesh on the shared rock
// material (state.featureMeshes.hazards: one draw call, rewritten with rails).
// V4 (VfxAgent): each chasm lip also gets a thin pale-warm edge slab on its
// crest (same InstancedMesh, capacity 48), so both edges of the void read at a
// glance in every biome; storm visuals live in Feedback/StormFx (state.vfx).
import * as THREE from 'three/webgpu';
import { uniform, uv, length, vec2, smoothstep } from 'three/tsl';
import { createEnvironment } from '../Environment.js';
import { createParticles, createTrailPool, createWeatherParticles } from '../Particles.js';
import { createWeatherSchedule, createWeatherState, createWeatherFx } from '../Weather.js';
import { createRider } from '../Rider.js';
import { createLandmarks } from '../Landmarks.js';
import { createSceneryChunk, animateScenery, pebbleMatrices, PEBBLES_PER_CHUNK,
    createChunkInstancePool, fillChunkInstancePool } from '../Scenery.js';
import { ACT_LENGTH, SKYWAY_START, SKYWAY_END, skywayHeight, skywayProfileHeight, rewardOffset, biomeKind, actLayout }
    from '../WorldSequence.js';
import { railsInRange, thermalsInRange, railY, RAIL_JOINT } from '../Features.js';
import { CHUNK_SIZE } from './State.js';
import { EFFECT_TIERS, resolveEffectsTier, surfaceTextureSize, applyVisibilityFloor } from '../RenderQuality.js';
import { terrainHeight, course, levelAt } from './Track.js';

/**
 * @typedef {import('./State.js').JourneyState} JourneyState
 * @typedef {import('./State.js').JourneyLevel} JourneyLevel
 * @typedef {import('three/webgpu').Object3D} Object3D
 * @typedef {import('three/webgpu').Group} Group
 * @typedef {import('three/webgpu').Mesh} Mesh
 * @typedef {import('three/webgpu').InstancedMesh} InstancedMesh
 * @typedef {import('three/webgpu').Material} Material
 * @typedef {import('three/webgpu').BufferGeometry} BufferGeometry
 * @typedef {import('three/webgpu').Color} Color
 * @typedef {Object3D & { geometry?: BufferGeometry, material?: Material | Material[] }} MeshLike
 * @typedef {{ isMesh?: boolean, isInstancedMesh?: boolean, geometry?: BufferGeometry, material?: Material | Material[], receiveShadow?: boolean, castShadow: boolean }} KeeperSource
 * @typedef {{ [index: number]: number }} MatrixArray
 * @typedef {{ body: Color, post: Color, edge: Color }} RailColors
 * @typedef {object} FeatureMeshes
 * @property {InstancedMesh} rails
 * @property {InstancedMesh} thermals
 * @property {InstancedMesh} hazards
 * @property {RailColors} colors
 * @property {Map<string, RailColors>} levelColors
 * @property {Color} dust
 * @property {import('../Features.js').Rail[]} railList
 * @property {import('../Features.js').Thermal[]} thermalList
 * @typedef {{ pebbles: ReturnType<typeof createChunkInstancePool>, piers: ReturnType<typeof createChunkInstancePool> | null, first: number, last: number, dirty: boolean }} ChunkInstances
 * @typedef {{ keepers?: Group | null, keeperMeshes?: Mesh[] }} PipelineWarmup
 * @typedef {{ mesh: Object3D, x: number, y: number, id: string, route: string | null, points: number }} ChunkPickup
 * @typedef {(x: number, y: number, id: string, route: string | null, points?: number) => void} AddPickup
 */

/** @param {JourneyState} state @returns {FeatureMeshes | null} */
const featureMeshesOf = state => /** @type {FeatureMeshes | null} */ (state.featureMeshes);
/** @param {JourneyState} state @returns {ChunkInstances | null} */
const chunkInstancesOf = state => /** @type {ChunkInstances | null} */ (state.chunkInstances);

/**
 * A runtime-state slot that must be filled by the time this code runs (scene,
 * assets, environment...): fails loudly instead of dereferencing null.
 * @template T
 * @param {T | null | undefined} value
 * @param {string} what
 * @returns {T}
 */
function required(value, what) {
    if (value === null || value === undefined) throw new TypeError(`Journey ${what} is not ready`);
    return value;
}

/** @param {Object3D} object @returns {object is Mesh} */
const isMesh = object => 'isMesh' in object && object.isMesh === true;

/** @param {JourneyState} state @returns {ReturnType<typeof createWeatherParticles> | null} */
const weatherParticlesOf = state => /** @type {ReturnType<typeof createWeatherParticles> | null} */ (state.weatherParticles);

/** @param {NonNullable<JourneyState['environment']>} environment @param {string} name @returns {{ value: number } | undefined} */
function settingUniform(environment, name) {
    return /** @type {Record<string, { value: number } | undefined>} */ (environment.settings)[name];
}

// Effects tier (RenderQuality.EFFECT_TIERS); Render.js keeps it resolved.
/** @param {JourneyState} state */
function effects(state) {
    return state.performance?.tier ?? EFFECT_TIERS.full;
}

// Environment, lights, first chunks, rider, particles and trail for a freshly
// loaded level (scene child order is part of the render order: keep it).
/** @param {JourneyState} state @param {JourneyLevel} level */
export function createLevelScene(state, level) {
    // Surface maps are sized per level scene (the only tier input that is not live).
    const stage = required(state.stage, 'stage'), assets = required(state.assets, 'assets');
    const camera = required(state.camera, 'camera'), scene = required(state.scene, 'scene');
    const width = stage.clientWidth;
    const tier = state.performance ? resolveEffectsTier(state.performance, state.settings, width) : EFFECT_TIERS.full;
    const environment = createEnvironment(level, surfaceTextureSize(tier, width), assets.sky, assets);
    state.environment = environment;
    environment.resize(stage.clientWidth, stage.clientHeight);
    for (const [name, value] of Object.entries(state.art)) {
        const uniform = settingUniform(environment, name);
        if (uniform) uniform.value = value;
    }
    camera.add(environment.skyMesh);
    scene.add(camera);
    buildWorld(state, level);
    const particles = createParticles(level);
    state.particles = particles;
    scene.add(particles.points);
    const trailGeometry = new THREE.TetrahedronGeometry(0.12, 0);
    const trailMaterial = new THREE.MeshBasicMaterial({ color: level.accentColor, transparent: true, opacity: 0.42 });
    state.trailGeometry = trailGeometry;
    state.trailMaterial = trailMaterial;
    state.trailPool = createTrailPool(THREE, scene, trailGeometry, trailMaterial);
    // Weather visuals: created once per level at full capacity, hidden (0 draws)
    // in clear weather; the effects tier limits the live counts every frame.
    const weatherParticles = createWeatherParticles(THREE, { streaks: EFFECT_TIERS.full.streaks, banks: EFFECT_TIERS.full.banks });
    state.weatherParticles = weatherParticles;
    weatherParticles.setLimits(tier.streaks, tier.banks);
    scene.add(...weatherParticles.meshes);
}

/** @param {JourneyState} state @param {JourneyLevel} level */
function buildWorld(state, level) {
    const scene = required(state.scene, 'scene'), environment = required(state.environment, 'environment');
    scene.fog = new THREE.FogExp2(level.skyBottom, state.art.fogDensity);
    scene.add(environment.hemisphere, environment.sunlight, environment.sunlight.target);
    // Parallax far layers replace the per-chunk distant ridges (Environment.js).
    if (environment.parallaxMeshes) scene.add(...environment.parallaxMeshes);
    createChunkInstances(state, level);
    createFeatureMeshes(state, level);
    updateChunks(state);
    state.shadow = null;
    const rider = createRider(level.accentColor, required(state.assets, 'assets').rider);
    state.rider = rider;
    rider.traverse(child => { if (isMesh(child)) child.castShadow = true; });
    scene.add(rider);
}

/** @param {JourneyState} state @param {string} name @param {number} value */
export function setArtSetting(state, name, value) {
    if (!Object.hasOwn(state.art, name) || !Number.isFinite(value)) return;
    state.art[/** @type {keyof JourneyState['art']} */ (name)] = value;
    const environment = state.environment;
    if (environment) {
        const uniform = settingUniform(environment, name);
        if (uniform) uniform.value = value;
        if (name === 'sunIntensity') environment.shared.sunIntensity.value = value;
        const fog = required(state.scene, 'scene').fog;
        if (name === 'fogDensity' && fog && 'density' in fog) fog.density = value * (environment.fogScale ?? 1);
    }
}

/** @param {JourneyState} state @param {string} name @param {number} start @param {Material} material */
function terrainAsset(state, name, start, material) {
    const template = required(required(state.assets, 'assets').landscape.getObjectByName(name), `terrain asset ${name}`);
    if (!isMesh(template)) throw new TypeError(`Journey terrain asset ${name} is not a mesh`);
    // The sculpted GLB tile is bent to the deterministic level height at runtime.
    // Geometry is copied per chunk; UVs, normals and material maps come from the asset.
    const geometry = template.geometry.clone();
    geometry.userData.sharedJourneyAsset = false;
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
        const x = start + positions.getX(i);
        positions.setY(i, positions.getY(i) + terrainHeight(state, x));
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = start;
    mesh.receiveShadow = name !== 'Cliff_fill';
    return mesh;
}

/** @param {JourneyState} state @param {BufferGeometry} template @param {number} from @param {number} to */
function buildSkywayGeometry(state, template, from, to) {
    const geometry = template.clone();
    geometry.userData.sharedJourneyAsset = false;
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    const rows = 6;
    const columns = position.count / rows;
    const indices = [];
    for (let col = 0; col < columns - 1; col++) {
        const a = col * rows, b = a + rows;
        // Two bands make a thin, readable suspended surface above the lower lane.
        for (let row = 0; row < 2; row++) {
            indices.push(a + row, b + row, a + row + 1,
                b + row, b + row + 1, a + row + 1);
        }
    }
    geometry.setIndex(indices);
    // Environment-owned visual thickness (ruins 0.55, other biomes 0.3).
    const fascia = state.sequence ? sequenceFascia(state, required(levelAt(state, from), 'level')) : state.environment?.skywayFascia ?? 0;
    for (let i = 0; i < position.count; i++) {
        const localX = position.getX(i) / 48;
        const x = from + localX * (to - from);
        const lip = i % rows;
        const deck = skywayProfileHeight(course(state), x, terrainHeight(state, x)) ?? terrainHeight(state, x);
        // The back row drops into a front face, tapered into the ramps.
        const face = fascia && lip === 2
            ? fascia * THREE.MathUtils.clamp((deck - terrainHeight(state, x)) / 1.5, 0, 1) : 0;
        position.setXYZ(i, x - from, deck - lip * .085 - face,
            -2.57 - lip * .23);
        uv.setX(i, uv.getX(i) + from / 5);
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
}

// Voyage: the deck thickness of the act's own biome, from the environment
// (`skywayFasciaFor(level)`: ruins 0.55, other biomes 0.3, never 0 for a level).
/** @param {JourneyState} state @param {JourneyLevel} level */
function sequenceFascia(state, level) {
    const environment = state.environment;
    if (!environment) return 0;
    if (environment.skywayFasciaFor) return environment.skywayFasciaFor(level) ?? 0;
    return environment.skywayFascia ?? 0;
}

/** @param {JourneyState} state @param {Group} group @param {number} start @param {number} end */
function addSkyways(state, group, start, end) {
    const template = required(required(state.assets, 'assets').landscape.getObjectByName('Track'), 'skyway template');
    if (!isMesh(template)) throw new TypeError('Journey skyway template is not a mesh');
    const source = course(state);
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        const fork = actLayout(source, act)?.fork;
        if (!fork) continue;
        // Flow V2: one deck piece per span between deck gaps.
        let from = fork.start;
        for (let g = 0; g <= fork.gaps.length; g++) {
            const to = g < fork.gaps.length ? fork.gaps[g].x0 : fork.end;
            addSkywayPiece(state, group, template, Math.max(start, from), Math.min(end, to));
            if (g < fork.gaps.length) from = fork.gaps[g].x1;
        }
    }
}

/** @param {JourneyState} state @param {Group} group @param {Mesh} template @param {number} from @param {number} to */
function addSkywayPiece(state, group, template, from, to) {
    if (to - from < .1) return;
    // The imported asset supplies the profile and UVs; each chunk only
    // bends its own copy along the chosen upper path.
    const geometry = buildSkywayGeometry(state, template.geometry, from, to);
    const bridge = new THREE.Mesh(geometry, required(state.environment, 'environment').skywayMaterial);
    bridge.position.x = from;
    bridge.receiveShadow = true;
    group.add(bridge);
}

// three r186 frees a mesh's per-object renderer data (uniform buffers, bindings,
// material listeners) only on the object's own 'dispose' event, not on remove().
/** @param {JourneyState} state @param {Object3D} object */
export function disposeObject(state, object) {
    object.traverse(node => {
        const child = /** @type {MeshLike} */ (node);
        child.dispatchEvent({ type: 'dispose' });
        if (!child.geometry?.userData.sharedJourneyAsset) child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const entry of materials) if (entry && !entry.userData.sharedJourneyAsset && entry !== state.environment?.sandMaterial && entry !== state.environment?.sandWallMaterial && entry !== state.environment?.skywayMaterial && entry !== state.environment?.rockMaterial) entry.dispose();
    });
    object.parent?.remove(object);
}

// Live chunks: current-2..current+2 (at most 5). Pier chunks hold <= 4 piers.
const LIVE_CHUNKS = 5;
const PIER_CAPACITY = 30;

/** @param {JourneyState} state @param {JourneyLevel} level */
function createChunkInstances(state, level) {
    const assets = required(state.assets, 'assets'), scene = required(state.scene, 'scene');
    const pebble = required(assets.scenery.getObjectByName('Pebble'), 'pebble asset').children[0];
    if (!isMesh(pebble)) throw new TypeError('Journey pebble asset is not ready');
    const pebbles = createChunkInstancePool(pebble, LIVE_CHUNKS * PEBBLES_PER_CHUNK, 'Journey_pebbles', 'pebbleMatrices');
    // Piers exist only in ruins chunks (Scenery.js createSceneryChunk).
    const ruins = state.sequence ? state.sequence.segments.some(segment => biomeKind(segment.levelId) === 'ruins')
        : biomeKind(level.id) === 'ruins';
    const pier = ruins ? assets.scenery.getObjectByName('RuinsPier')?.children[0] : null;
    const piers = pier && isMesh(pier) ? createChunkInstancePool(pier, PIER_CAPACITY, 'Aqueduct_piers', 'pierMatrices') : null;
    if (piers) piers.mesh.receiveShadow = true;
    // first/last: chunk range currently written (visible chunks only).
    state.chunkInstances = { pebbles, piers, first: 0, last: -1, dirty: true };
    scene.add(pebbles.mesh);
    if (piers) scene.add(piers.mesh);
}

// Marks the shared pebble/pier instances stale when the live chunk set changes
// (updateChunks, also after Simulation.resetPlayer's rebuild) and rewrites them
// immediately, so a frame never draws matrices of a disposed chunk.
/** @param {JourneyState} state */
function refreshChunkInstances(state) {
    const pools = chunkInstancesOf(state);
    if (!pools) return;
    pools.dirty = true;
    cullChunkInstances(state);
}

// Pebble/pier extent beyond their chunk (scaled pebble and pier radius, generous).
const INSTANCE_MARGIN = 3;

// Per frame: only chunks overlapping the camera's horizontal view are written,
// as the per-chunk meshes' frustum culling did. The camera never yaws, so the
// orthographic x range is exact. Rewrites only when the range or set changes.
/** @param {JourneyState} state */
function cullChunkInstances(state) {
    const pools = chunkInstancesOf(state), camera = state.camera;
    if (!pools) return;
    let first = -Infinity, last = Infinity;
    if (camera?.isOrthographicCamera) {
        const zoom = camera.zoom || 1;
        first = Math.floor((camera.position.x + camera.left / zoom - INSTANCE_MARGIN) / CHUNK_SIZE);
        last = Math.floor((camera.position.x + camera.right / zoom + INSTANCE_MARGIN) / CHUNK_SIZE);
    }
    if (!pools.dirty && first === pools.first && last === pools.last) return;
    pools.dirty = false;
    pools.first = first;
    pools.last = last;
    fillChunkInstancePool(pools.pebbles, state.chunks, first, last);
    if (pools.piers) fillChunkInstancePool(pools.piers, state.chunks, first, last);
    fillRails(state, first, last);
    fillHazards(state, first, last);
}

// --- R2 features ---
const RAIL_CAPACITY = 96;       // ~4 visible rails x (body + <= 12 edges + posts + plinth)
const RAIL_BODY = 0.34, RAIL_DEPTH = 0.56, RAIL_Z = 0.6;
const EDGE_HEIGHT = 0.07, EDGE_GAP = 0.08;
const POST_WIDTH = 0.34, POST_SPACING = 9;
const THERMAL_SLOTS = 2, THERMAL_HAZE = 2, THERMAL_MOTES = 36;
const THERMAL_STRIDE = THERMAL_HAZE + THERMAL_MOTES;
const THERMAL_DUST = Object.freeze({ desert: 0xf6dcb4, canyon: 0xf3cdbb, oasis: 0xf4ecd8, ruins: 0xefe4d6 });

// rockMaterial multiplies instanceColor twice (colorNode and the node material's
// instancing), so authored colours are stored as their square root.
/** @param {Color} target @param {number | string} hex @param {number} [shade] */
function stoneColor(target, hex, shade = 1) {
    target.set(hex).multiplyScalar(shade / 0.82);
    target.r = Math.sqrt(Math.min(1, target.r));
    target.g = Math.sqrt(Math.min(1, target.g));
    target.b = Math.sqrt(Math.min(1, target.b));
    return target;
}

/** @param {JourneyState} state @param {JourneyLevel} level */
function createFeatureMeshes(state, level) {
    const material = required(state.environment, 'environment').rockMaterial ?? new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, RAIL_CAPACITY);
    rails.name = 'Journey_rails';
    rails.count = 0;
    rails.visible = false;
    rails.receiveShadow = true;
    rails.frustumCulled = false;
    const base = new THREE.Color(level.midColor).lerp(new THREE.Color(0xe6d9c3), 0.55);
    const colors = {
        body: stoneColor(new THREE.Color(), base.getHex()),
        post: stoneColor(new THREE.Color(), base.getHex(), 0.78),
        edge: stoneColor(new THREE.Color(), 0xfbe9c8, 1.05)
    };
    for (let i = 0; i < RAIL_CAPACITY; i++) rails.setColorAt(i, colors.body);
    const dust = new THREE.Color(THERMAL_DUST[biomeKind(level.id)] ?? 0xf6dcb4);
    // Voyage: rail stone per level (built once per level id, never per frame).
    const levelColors = new Map([[level.id, colors]]);
    const thermalMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    thermalMaterial.colorNode = uniform(dust);
    thermalMaterial.opacityNode = smoothstep(0.5, 0.08, length(uv().sub(vec2(0.5)))).mul(uniform(0.9));
    const thermals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), thermalMaterial, THERMAL_SLOTS * THERMAL_STRIDE);
    thermals.name = 'Journey_thermals';
    thermals.count = 0;
    thermals.visible = false;
    thermals.frustumCulled = false;
    if (THREE.DynamicDrawUsage !== undefined) thermals.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    const white = new THREE.Color();
    for (let slot = 0; slot < THERMAL_SLOTS; slot++) {
        for (let i = 0; i < THERMAL_STRIDE; i++) {
            // Additive: the instance colour is the brightness (haze faint, motes brighter).
            const intensity = i === 0 ? 0.07 : i === 1 ? 0.1 : 0.45 + (i % 5) * 0.08;
            thermals.setColorAt(slot * THERMAL_STRIDE + i, white.setScalar(intensity));
        }
    }
    const hazards = createHazardMesh(material, level);
    required(state.scene, 'scene').add(rails, thermals, hazards);
    state.featureMeshes = { rails, thermals, hazards, colors, levelColors, dust, railList: [], thermalList: [] };
}

// --- Flow V2 hazards: obstacles and chasm lip stones (one InstancedMesh) ---
const HAZARD_CAPACITY = 48;
const HAZARD_Z = 0.8, HAZARD_DEPTH = 1.3, LIP_Z = -1.9;
// Lip edge slab: 1 u along the lip, 0.1 u thick, spanning the playfield depth
// (z −2.6…+0.8, just behind the rider at z 1), with its outer end at the edge.
const LIP_EDGE = Object.freeze({ length: 1, thickness: 0.1, depth: 3.4, z: -0.9 });

/** @param {Material} material @param {JourneyLevel} level */
function createHazardMesh(material, level) {
    const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), material, HAZARD_CAPACITY);
    mesh.name = 'Journey_hazards';
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    // Hazards read dark and matte against the sand (warm stays interactive);
    // the lip stones that mark a chasm's edges are pale.
    const dark = stoneColor(new THREE.Color(), new THREE.Color(level.groundColor).multiplyScalar(0.55).getHex());
    for (let i = 0; i < HAZARD_CAPACITY; i++) mesh.setColorAt(i, dark);
    mesh.userData.colors = { dark, lip: stoneColor(new THREE.Color(), 0xeee4d2, 1.02),
        edge: stoneColor(new THREE.Color(), 0xf6ddb0, 1.08) };
    return mesh;
}

// Obstacles and lip stones of the visible chunk range (rewritten with the rails).
/** @param {JourneyState} state @param {number} first @param {number} last */
function fillHazards(state, first, last) {
    const mesh = featureMeshesOf(state)?.hazards;
    if (!mesh || !state.level) return;
    const from = Number.isFinite(first) ? first * CHUNK_SIZE : state.x - 2 * CHUNK_SIZE;
    const to = Number.isFinite(last) ? (last + 1) * CHUNK_SIZE : state.x + 3 * CHUNK_SIZE;
    const source = course(state), matrices = mesh.instanceMatrix.array, colors = mesh.userData.colors;
    const anchor = Math.floor(from);
    let count = 0;
    /** @param {Color} color @param {number} x @param {number} y @param {number} z @param {number} angle @param {number} sx @param {number} sy @param {number} sz */
    const put = (color, x, y, z, angle, sx, sy, sz) => {
        if (count >= HAZARD_CAPACITY) return;
        writeInstance(matrices, count, x - anchor, y, z, angle, sx, sy, sz);
        mesh.setColorAt(count, color);
        count++;
    };
    for (let act = Math.max(0, Math.floor(from / ACT_LENGTH)); act * ACT_LENGTH < to; act++) {
        const layout = actLayout(source, act);
        if (!layout) continue;
        for (const rock of layout.rocks) {
            if (rock.x1 < from || rock.x0 > to) continue;
            const ground = terrainHeight(state, rock.x);
            const tilt = rock.kind === 'pillar' ? 0.04 : (rock.id % 5 - 2) * 0.12;
            put(colors.dark, rock.x, ground + rock.height * 0.45, HAZARD_Z, tilt, rock.width, rock.height * 1.05, HAZARD_DEPTH);
        }
        for (const gap of layout.gaps) {
            if (gap.x1 + 1 < from || gap.x0 - 1 > to) continue;
            put(colors.lip, gap.x0 - 0.35, gap.lipY0 + 0.5, LIP_Z, 0.1, 0.5, 1.6, 0.5);
            put(colors.lip, gap.x1 + 0.35, gap.lipY1 + 0.5, LIP_Z, -0.1, 0.5, 1.6, 0.5);
            put(colors.edge, gap.x0 - LIP_EDGE.length / 2, gap.lipY0 + 0.02, LIP_EDGE.z, 0,
                LIP_EDGE.length, LIP_EDGE.thickness, LIP_EDGE.depth);
            put(colors.edge, gap.x1 + LIP_EDGE.length / 2, gap.lipY1 + 0.02, LIP_EDGE.z, 0,
                LIP_EDGE.length, LIP_EDGE.thickness, LIP_EDGE.depth);
        }
    }
    mesh.position.set(anchor, 0, 0);
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** @param {MatrixArray} matrices @param {number} index @param {number} x @param {number} y @param {number} z @param {number} angle @param {number} sx @param {number} sy @param {number} sz */
function writeInstance(matrices, index, x, y, z, angle, sx, sy, sz) {
    const offset = index * 16, c = Math.cos(angle), s = Math.sin(angle);
    matrices[offset] = c * sx; matrices[offset + 1] = s * sx; matrices[offset + 2] = 0; matrices[offset + 3] = 0;
    matrices[offset + 4] = -s * sy; matrices[offset + 5] = c * sy; matrices[offset + 6] = 0; matrices[offset + 7] = 0;
    matrices[offset + 8] = 0; matrices[offset + 9] = 0; matrices[offset + 10] = sz; matrices[offset + 11] = 0;
    matrices[offset + 12] = x; matrices[offset + 13] = y; matrices[offset + 14] = z; matrices[offset + 15] = 1;
}

/** @param {FeatureMeshes} features @param {JourneyLevel} level @returns {RailColors} */
function railColors(features, level) {
    let colors = features.levelColors.get(level.id);
    if (!colors) {
        const base = new THREE.Color(level.midColor).lerp(new THREE.Color(0xe6d9c3), 0.55);
        colors = {
            body: stoneColor(new THREE.Color(), base.getHex()),
            post: stoneColor(new THREE.Color(), base.getHex(), 0.78),
            edge: stoneColor(new THREE.Color(), 0xfbe9c8, 1.05)
        };
        features.levelColors.set(level.id, colors);
    }
    return colors;
}

/** @param {JourneyState} state @param {{ route: string }} rail @param {number} x */
function railSurface(state, rail, x) {
    const ground = terrainHeight(state, x);
    return rail.route === 'skyway' ? (skywayHeight(levelAt(state, x), x, ground) ?? ground) : ground;
}

// Rails of the visible chunk range; rewritten only when that range changes.
/** @param {JourneyState} state @param {number} first @param {number} last */
function fillRails(state, first, last) {
    const features = featureMeshesOf(state);
    if (!features || !state.level) return;
    const from = Number.isFinite(first) ? first * CHUNK_SIZE : state.x - 2 * CHUNK_SIZE;
    const to = Number.isFinite(last) ? (last + 1) * CHUNK_SIZE : state.x + 3 * CHUNK_SIZE;
    const list = railsInRange(course(state), from, to, features.railList);
    const mesh = features.rails, matrices = mesh.instanceMatrix.array;
    let colors = features.colors;
    const anchor = list.length ? list[0].plinth : 0;
    let count = 0;
    /** @param {Color} color @param {number} x @param {number} y @param {number} angle @param {number} sx @param {number} sy @param {number} sz */
    const put = (color, x, y, angle, sx, sy, sz) => {
        if (count >= RAIL_CAPACITY) return;
        writeInstance(matrices, count, x - anchor, y, RAIL_Z, angle, sx, sy, sz);
        mesh.setColorAt(count, color);
        count++;
    };
    for (let r = 0; r < list.length; r++) {
        const rail = list[r];
        if (state.sequence) colors = railColors(features, state.sequence.levelOfAct(rail.act));
        const angle = Math.atan(rail.slope), stretch = 1 / Math.cos(angle);
        const midX = (rail.x0 + rail.x1) / 2;
        put(colors.body, midX, railY(rail, midX) - RAIL_BODY / 2, angle, rail.length * stretch, RAIL_BODY, RAIL_DEPTH);
        // Warm top edge cut at every singing joint, so the rhythm is readable.
        for (let start = rail.x0; start < rail.x1 - 0.2; start += RAIL_JOINT) {
            const end = Math.min(rail.x1, start + RAIL_JOINT);
            const a = start + (start > rail.x0 ? EDGE_GAP : 0), b = end - (end < rail.x1 ? EDGE_GAP : 0);
            const x = (a + b) / 2;
            put(colors.edge, x, railY(rail, x) + EDGE_HEIGHT / 2 - 0.02, angle, (b - a) * stretch, EDGE_HEIGHT, RAIL_DEPTH + 0.04);
        }
        const posts = Math.max(1, Math.ceil((rail.length - 1.4) / POST_SPACING));
        for (let p = 0; p <= posts; p++) {
            const x = rail.x0 + 0.7 + (rail.length - 1.4) * p / posts;
            const top = railY(rail, x) - RAIL_BODY, bottom = railSurface(state, rail, x) - 0.4;
            if (top - bottom > 0.1) put(colors.post, x, (top + bottom) / 2, 0, POST_WIDTH, top - bottom, RAIL_DEPTH - 0.12);
        }
        // Low plinth lead-in before the rail: a telegraph that also reads in portrait.
        const plinthGround = railSurface(state, rail, rail.plinth);
        put(colors.body, rail.plinth, plinthGround + 0.1, 0, 1.4, 0.4, RAIL_DEPTH);
    }
    mesh.position.set(anchor, 0, 0);
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// Per frame: thermal haze and motes of the (at most two) visible columns.
/** @param {JourneyState} state */
function animateThermals(state) {
    const features = featureMeshesOf(state), camera = state.camera;
    if (!features || !state.level || !camera) return;
    const zoom = camera.zoom || 1;
    const left = camera.isOrthographicCamera ? camera.position.x + camera.left / zoom - 8 : state.x - 40;
    const right = camera.isOrthographicCamera ? camera.position.x + camera.right / zoom + 8 : state.x + 60;
    const list = thermalsInRange(course(state), left, right, features.thermalList);
    const mesh = features.thermals;
    const visible = Math.min(THERMAL_SLOTS, list.length);
    if (visible === 0) {
        if (mesh.visible) { mesh.visible = false; mesh.count = 0; }
        return;
    }
    const matrices = mesh.instanceMatrix.array;
    const time = state.environment?.shared.time.value ?? 0;
    const anchor = list[0].center;
    for (let slot = 0; slot < visible; slot++) {
        const thermal = list[slot], index = slot * THERMAL_STRIDE;
        const height = thermal.top - thermal.base + 1.5, middle = thermal.base + height / 2 - 0.5;
        writeInstance(matrices, index, thermal.center - anchor, middle, -0.95, 0, thermal.width * 1.25, height * 1.15, 1);
        writeInstance(matrices, index + 1, thermal.center - anchor, middle, -0.9, 0, thermal.width * 0.5, height, 1);
        for (let i = 0; i < THERMAL_MOTES; i++) {
            const rate = 0.16 + (i % 7) * 0.025;
            const phase = (time * rate + i * 0.618034) % 1;
            const across = (i * 0.381966) % 1;
            // Motes rise and lean slightly ahead, so the column shows before its base.
            const x = thermal.x0 + across * thermal.width + Math.sin(time * 1.3 + i * 2.1) * 0.3 + phase * 0.9;
            const y = thermal.base + phase * height;
            const size = (0.1 + (i % 4) * 0.035) * Math.sin(Math.PI * phase);
            writeInstance(matrices, index + THERMAL_HAZE + i, x - anchor, y, -0.8 + (i % 6) * 0.1, 0, size, size, 1);
        }
    }
    mesh.position.set(anchor, 0, 0);
    mesh.count = visible * THERMAL_STRIDE;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
}

/** @param {JourneyState} state */
function disposeChunkInstances(state) {
    const pools = chunkInstancesOf(state);
    if (!pools) return;
    for (const pool of [pools.pebbles, pools.piers]) {
        if (!pool) continue;
        pool.mesh.parent?.remove(pool.mesh);
        // Frees the RenderObjects (and their instance uniform buffer); the
        // geometry and material are shared GLB assets.
        pool.mesh.dispose();
    }
    state.chunkInstances = null;
}

// Pipeline keepers for Render.js's warm-up: one zero-area 3-vertex mesh per
// distinct (material, vertex layout, receiveShadow, castShadow) that chunks can
// contain, i.e. the live chunks, every GLB scenery/landmark prop and the
// environment's terrain, skyway and ridge materials. While a keeper's
// RenderObject lives, three keeps the pipeline, programs and node state that
// every chunk mesh with that key reuses (chunk disposal would release them).
/** @param {JourneyState} state */
export function createPipelineKeepers(state) {
    const group = new THREE.Group();
    group.name = 'Journey_pipeline_keepers';
    /** @type {Set<string>} */
    const seen = new Set();
    /** @param {KeeperSource} mesh @param {boolean} [receiveShadow] */
    const add = (mesh, receiveShadow = mesh.receiveShadow ?? false) => {
        if (!mesh?.isMesh || mesh.isInstancedMesh || !mesh.material || Array.isArray(mesh.material)) return;
        const geometry = mesh.geometry;
        const layout = keeperLayout(geometry);
        if (layout === null || !geometry) return;
        const key = `${/** @type {Material & { id: number }} */ (mesh.material).id}|${layout}|${receiveShadow}|${mesh.castShadow}`;
        if (seen.has(key)) return;
        seen.add(key);
        const keeper = new THREE.Mesh(keeperGeometry(geometry), mesh.material);
        keeper.receiveShadow = receiveShadow;
        keeper.castShadow = mesh.castShadow;
        keeper.frustumCulled = false;
        keeper.userData.pipelineKeeper = true;
        group.add(keeper);
    };
    for (const chunk of state.chunks.values()) chunk.traverse(object => add(object));
    const assets = required(state.assets, 'assets');
    assets.scenery.traverse(object => add(object));
    // Landmarks.js sets receiveShadow on its sandstone clones.
    assets.sandstone.traverse(object => add(object, true));
    const environment = state.environment, landscape = assets.landscape;
    /** @param {string} name */
    const terrain = name => /** @type {MeshLike | undefined} */ (landscape.getObjectByName(name));
    /** @param {MeshLike | undefined} template @param {Material | null | undefined} material @param {boolean} receiveShadow */
    const fake = (template, material, receiveShadow) => template?.geometry && material
        && add({ isMesh: true, geometry: template.geometry, material, castShadow: false }, receiveShadow);
    fake(terrain('Track'), environment?.sandMaterial, true);
    fake(terrain('Foreground'), environment?.sandMaterial, true);
    fake(terrain('Cliff_fill'), environment?.sandWallMaterial, false);
    fake(terrain('Track'), environment?.skywayMaterial, true);
    // Ridges are per-chunk meshes only without the parallax layers (always in the scene).
    if (!environment?.parallaxMeshes) {
        environment?.ridgeMaterials?.forEach((/** @type {Material} */ material, /** @type {number} */ layer) => fake(terrain(`Distant_ridge_${layer}`), material, false));
    }
    // Weather streaks / banks are plain meshes hidden until a storm: keep their pipelines.
    for (const mesh of weatherParticlesOf(state)?.meshes ?? []) add(mesh, false);
    // V4 VFX plain meshes (burst pool, Flow ribbon, storm body and overlay) idle
    // with an empty draw range or off screen: keep their pipelines too.
    for (const mesh of /** @type {{ keeperMeshes?: Mesh[] } | null} */ (state.vfx)?.keeperMeshes ?? []) add(mesh, false);
    return group;
}

// Attribute layout as three's RenderObject cache key sees it (names, item size,
// normalization, index) plus the array types (vertex/index format). null: not proxied.
/** @param {BufferGeometry | undefined} geometry @returns {string | null} */
function keeperLayout(geometry) {
    if (!geometry?.attributes || Object.keys(geometry.morphAttributes ?? {}).length) return null;
    let layout = '';
    for (const name of Object.keys(geometry.attributes).sort()) {
        const attribute = geometry.attributes[name];
        if ('isInterleavedBufferAttribute' in attribute) return null;
        layout += `${name}:${attribute.itemSize}:${attribute.normalized ? 1 : 0}:${attribute.array.constructor.name},`;
    }
    // The pipeline key also records whether the geometry is indexed.
    return layout + (geometry.index ? `index:${geometry.index.array.constructor.name}` : '');
}

/** @param {BufferGeometry} source */
function keeperGeometry(source) {
    const geometry = new THREE.BufferGeometry();
    for (const name of Object.keys(source.attributes)) {
        const attribute = source.attributes[name];
        geometry.setAttribute(name, new THREE.BufferAttribute(new (/** @type {import('three').TypedArrayConstructor} */ (attribute.array.constructor))(attribute.itemSize * 3),
            attribute.itemSize, attribute.normalized));
    }
    if (source.index) geometry.setIndex(new THREE.BufferAttribute(new (/** @type {import('three').TypedArrayConstructor} */ (source.index.array.constructor))([0, 1, 2]), 1));
    geometry.userData.pipelineKeeper = true;
    return geometry;
}

/** @param {PipelineWarmup | null | undefined} warmup */
export function disposePipelineKeepers(warmup) {
    if (!warmup) return;
    warmup.keepers?.parent?.remove(warmup.keepers);
    for (const keeper of warmup.keeperMeshes ?? []) {
        keeper.parent?.remove(keeper);
        keeper.dispatchEvent({ type: 'dispose' });
        keeper.geometry.dispose();
    }
    warmup.keepers = null;
    warmup.keeperMeshes = [];
}

// Keeps chunks current-2..current+2 alive; rebuilds state.collectibles.
/** @param {JourneyState} state */
export function updateChunks(state) {
    if (!state.level) return;
    const current = Math.floor(state.x / CHUNK_SIZE);
    for (let index = Math.max(0, current - 2); index <= current + 2; index++) {
        if (!state.chunks.has(index)) state.chunks.set(index, buildChunk(state, index));
    }
    for (const [index, chunk] of state.chunks) {
        if (index >= current - 2 && index <= current + 2) continue;
        for (const pickup of chunk.userData.pickups) state.collected.delete(pickup.id);
        disposeObject(state, chunk);
        state.chunks.delete(index);
    }
    refreshChunkInstances(state);
    state.collectibles = [...state.chunks.values()].flatMap(chunk => chunk.userData.pickups);
}

/** @param {JourneyState} state @param {number} index */
function buildChunk(state, index) {
    const level = required(state.level, 'level'), assets = required(state.assets, 'assets');
    const environment = required(state.environment, 'environment'), track = required(state.track, 'track');
    const start = index * CHUNK_SIZE, end = start + CHUNK_SIZE;
    const group = new THREE.Group();
    group.userData.pickups = [];
    required(state.scene, 'scene').add(group);
    /** @param {Object3D} object */
    const add = object => {
        object.parent?.remove(object);
        group.add(object);
    };
    add(terrainAsset(state, 'Track', start, environment.sandMaterial));
    add(terrainAsset(state, 'Cliff_fill', start, environment.sandWallMaterial));
    add(terrainAsset(state, 'Foreground', start, environment.sandMaterial));
    addSkyways(state, group, start, end);
    const sequence = state.sequence ?? null;
    const scenery = createSceneryChunk(level, start, end, track.terrainHeight, assets, environment, sequence);
    group.userData.scenery = scenery;
    add(scenery);
    add(createLandmarks(level, start, end, track.terrainHeight, assets.sandstone, sequence));
    // Instances live in state.chunkInstances; the chunk keeps only its matrices.
    group.userData.pebbleMatrices = pebbleMatrices(start, CHUNK_SIZE, track.terrainHeight);
    group.userData.pierMatrices = scenery.userData.pierMatrices ?? null;

    /** @type {AddPickup} */
    const addPickup = (x, y, id, route, points = 100) => {
        const pickupGroup = required(assets.scenery.getObjectByName('Relic'), 'relic asset').clone(true);
        pickupGroup.position.set(x, y, -1.4);
        pickupGroup.visible = !state.collected.has(id);
        add(pickupGroup);
        group.userData.pickups.push({ mesh: pickupGroup, x, y, id, route, points });
    };
    if (sequence) {
        addSequencePickups(state, sequence, start, end, addPickup);
    } else {
        // Flow V2: a seeded level keeps its authored relics in the intro act only.
        const limit = level.plan ? ACT_LENGTH : Infinity;
        const lap = Math.floor(start / level.length);
        for (let cycle = Math.max(0, lap - 1); cycle <= lap + 1; cycle++) {
            level.pickups.forEach((pickup, number) => {
                const x = cycle * level.length + pickup.x;
                if (x < start || x >= end || x >= limit) return;
                const id = `${cycle}:${number}`;
                addPickup(x, terrainHeight(state, x) + Math.min(pickup.y * .43, 2.2) + .35, id, null);
            });
        }
    }
    const source = course(state);
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        const layout = actLayout(source, act);
        // Generated acts: relics on the generated line (crests, arcs, gaps).
        const relics = layout?.relics;
        if (relics) {
            for (let i = 0; i < relics.length; i++) {
                const relic = relics[i];
                if (relic.x >= start && relic.x < end) addPickup(relic.x, relic.y, `p:${relic.id}`, relic.route, relic.points);
            }
        }
        const fork = layout?.fork;
        if (!fork) continue;
        // Voyage: the act's own level and chapter-local act (introductory line in each act 0).
        const actLevel = sequence ? sequence.levelOfAct(act) : level;
        const rewardAct = sequence ? sequence.localAct(act) : act;
        // The historical rows (act-local 92…156 on the 62–174 fork) scale onto this fork.
        const scale = (fork.end - fork.start) / (SKYWAY_END - SKYWAY_START);
        /** @param {number} offset */
        const along = offset => fork.start + (offset - SKYWAY_START) * scale
            + (layout.procedural ? 0 : rewardOffset(required(actLevel, 'act level').id, rewardAct, offset));
        // A short visible lead-in and reward line identify the decision well
        // before the fork; each lane offers a different collection opportunity.
        for (const offset of [SKYWAY_START - 18, SKYWAY_START - 12, SKYWAY_START - 6]) {
            const x = fork.start + offset - SKYWAY_START;
            if (x >= start && x < end) addPickup(x, terrainHeight(state, x) + 1.05,
                `guide:${act}:${offset}`, null, 50);
        }
        for (const offset of [92, 108, 124, 140, 156]) {
            const x = along(offset);
            if (x < start || x >= end) continue;
            const ground = terrainHeight(state, x);
            // Over a deck gap the shard hangs higher: jump the gap to take it.
            const deck = skywayHeight(source, x, ground);
            addPickup(x, deck !== null ? deck + 1.05 : (skywayProfileHeight(source, x, ground) ?? 0) + 1.9,
                `high:${act}:${offset}`, 'skyway', 150);
            if ((offset === 108 || offset === 140) && x + 2 < end) {
                addPickup(x + 2, terrainHeight(state, x + 2) + 1.1,
                    `low:${act}:${offset}`, 'ground', 100);
            }
        }
        const lowX = along(90);
        if (lowX >= start && lowX < end) addPickup(lowX, terrainHeight(state, lowX) + 1.1,
            `low:${act}:90`, 'ground', 100);
    }
    return group;
}

// Voyage: each segment's authored relics with segment-local laps, only inside
// the segment (the last one continues), placed on the blended terrain with the
// same offsets as Libre, so ground reach is unchanged across a transition.
/** @param {JourneyState} state @param {NonNullable<JourneyState['sequence']>} sequence @param {number} start @param {number} end @param {AddPickup} addPickup */
function addSequencePickups(state, sequence, start, end, addPickup) {
    const segments = sequence.segments;
    for (let i = 0; i < segments.length; i++) {
        const segment = segments[i], level = segment.level, origin = segment.start;
        // Flow V2: a seeded chapter keeps its authored relics in its intro act only.
        const limit = Math.min(i === segments.length - 1 ? Infinity : segment.end, level.plan ? origin + ACT_LENGTH : Infinity);
        if (origin >= end || limit <= start) continue;
        const lap = Math.floor((start - origin) / level.length);
        for (let cycle = Math.max(0, lap - 1); cycle <= lap + 1; cycle++) {
            level.pickups.forEach((pickup, number) => {
                const x = origin + cycle * level.length + pickup.x;
                if (x < start || x >= end || x >= limit) return;
                addPickup(x, terrainHeight(state, x) + Math.min(pickup.y * .43, 2.2) + .35,
                    `${segment.index}:${cycle}:${number}`, null);
            });
        }
    }
}

/** @param {JourneyState} state */
export function clearScene(state) {
    if (!state.scene) return;
    state.trailPool?.dispose();
    state.trailPool = null;
    weatherParticlesOf(state)?.dispose();
    state.weatherParticles = null;
    disposeChunkInstances(state);
    // Feature meshes are scene children: the traversal below disposes them
    // (the rock material is shared and kept).
    state.featureMeshes = null;
    state.sparkPool = null;
    state.stormWall = null;   // storm wall + streaks (scene children, disposed below)
    // V4 VFX (scene children, disposed below): unsubscribe from the bus first.
    state.vfxOff?.();
    state.vfxOff = null;
    state.vfx = null;
    state.stormHold = 0;
    disposePipelineKeepers(/** @type {PipelineWarmup | null} */ (state.pipelineWarmup));
    const sharedSand = state.environment?.sandMaterial;
    const sharedWall = state.environment?.sandWallMaterial;
    const sharedSkyway = state.environment?.skywayMaterial;
    const sharedRock = state.environment?.rockMaterial;
    const skyMesh = state.environment?.skyMesh;
    if (skyMesh) state.camera?.remove(skyMesh);
    const particleMaterial = state.particles?.points.material;
    const particleGeometry = state.particles?.points.geometry;
    for (const child of [...state.scene.children]) {
        child.traverse(node => {
            const object = /** @type {MeshLike} */ (node);
            object.dispatchEvent({ type: 'dispose' });
            if (object.geometry !== particleGeometry && object.geometry !== state.trailGeometry && !object.geometry?.userData.sharedJourneyAsset) object.geometry?.dispose();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            for (const item of materials) if (item && !item.userData.sharedJourneyAsset && item !== sharedSand && item !== sharedWall && item !== sharedSkyway && item !== sharedRock && item !== particleMaterial && item !== state.trailMaterial) item.dispose();
        });
        state.scene.remove(child);
    }
    for (const rider of /** @type {Map<string, { group: Object3D | null }>} */ (state.remote).values()) rider.group = null;
    state.terrain = null;
    state.scenery = [];
    state.collectibles = [];
    state.chunks.clear();
    state.collected.clear();
    state.lastMilestone = 0;
    state.dust = null;
    state.rider = null;
    state.shadow = null;
    state.particles?.dispose();
    state.particles = null;
    state.trailGeometry?.dispose();
    state.trailMaterial?.dispose();
    state.trailGeometry = null;
    state.trailMaterial = null;
    state.landingPulse = null;
    state.pickupConfirmation = null;
    state.pickupTime = 0;
    state.speedStreaks = [];
    state.environment?.dispose();
    state.environment = null;
}

// Per rendered frame, after the camera has moved.
/** @param {JourneyState} state @param {number} delta */
export function animateWorld(state, delta) {
    cullChunkInstances(state);
    animateThermals(state);
    // V6 (CameraAgent, ISS-041): the camera keeps the dunes balloon in its sky band (not in photo mode).
    animateScenery(state.chunks.values(), state.environment?.shared.time.value ?? 0, state.photo?.active ? null : state.camera);
    const camera = required(state.camera, 'camera');
    for (const layer of /** @type {Array<{ mesh: Object3D, factor: number }>} */ (/** @type {unknown} */ (state.scenery))) layer.mesh.position.x = camera.position.x * layer.factor;
    for (const pickup of state.collectibles) {
        if (pickup.mesh.visible) pickup.mesh.rotation.y += delta * 1.8;
    }
}

// Voyage driving memory per environment: { sequence, index, time }. Keyed by the
// environment so a rebuilt scene (new environment) starts clean.
/** @type {WeakMap<object, { sequence: JourneyState['sequence'], index: number, time: string | null | undefined }>} */
const driven = new WeakMap();

// Contract R2b: per frame setTransition(next, blend); adoptLevel(level) once a
// segment is fully entered (index change, i.e. x >= B + 48); setTimeOverride(time)
// when the dominant chapter's time changes (null once back in Libre / Zen).
// Environment methods are optional (`?.`). No allocation per frame.
/** @param {JourneyState} state */
function driveSequence(state) {
    const environment = required(state.environment, 'environment'), sequence = state.sequence;
    let record = driven.get(environment);
    if (!sequence) {
        if (record && record.time !== null) {
            record.time = null;
            environment.setTimeOverride?.(null);
        }
        if (record) record.sequence = null;
        return;
    }
    const segment = sequence.segmentAt(state.x);
    if (!record) {
        record = { sequence: null, index: -1, time: undefined };
        driven.set(environment, record);
    }
    if (record.sequence !== sequence) {
        // First frame of this sequence: the scene was prepared for its current level.
        record.sequence = sequence;
        record.index = segment.index;
        record.time = undefined;
    }
    environment.setTransition?.(segment.next, segment.blend);
    if (segment.index !== record.index) {
        record.index = segment.index;
        environment.adoptLevel?.(segment.level);
        adoptFeatureLevel(state, segment.level);
    }
    const time = sequence.timeAt(state.x) ?? null;
    if (time !== record.time) {
        record.time = time;
        environment.setTimeOverride?.(time);
    }
}

// Level-lifetime feature tint that follows the current biome (thermal dust).
/** @param {JourneyState} state @param {JourneyLevel} level */
function adoptFeatureLevel(state, level) {
    const dust = featureMeshesOf(state)?.dust;
    if (dust) dust.set(THERMAL_DUST[biomeKind(level.id)] ?? 0xf6dcb4);
}

// Weather schedule per state, rebuilt when the run seed or the course changes.
/** @type {WeakMap<JourneyState, { seed: number, source: ReturnType<typeof course>, schedule: ReturnType<typeof createWeatherSchedule>, fx: import('../Weather.js').WeatherFx }>} */
const weatherRuns = new WeakMap();

// Writes state.weather (contract R3: one reused object, written once per frame)
// for Libre / Zen (the level) and Voyage (the sequence). Returns the renderer
// strengths (Weather.createWeatherFx) or null without a course.
/** @param {JourneyState} state */
export function updateWeather(state) {
    const source = course(state);
    if (!source) return null;
    const seed = (state.runSeed ?? 0) >>> 0;
    let run = weatherRuns.get(state);
    if (!run || run.seed !== seed || run.source !== source) {
        run = { seed, source, schedule: createWeatherSchedule(seed, source), fx: run?.fx ?? createWeatherFx() };
        weatherRuns.set(state, run);
    }
    if (!state.weather) state.weather = createWeatherState();
    run.schedule.sample(state.x, state.weather, run.fx);
    // Reduced effects: visibility >= 0.5 (living-world § 2 "0.5 on mobile"). Only
    // renderer / ambience read it (fog, haze, wildlife, audio), never gameplay;
    // `thin` follows so dense visuals lighten like at the fork floor.
    applyVisibilityFloor(state.weather, run.fx, effects(state).visibilityFloor);
    return run.fx;
}

// Horizons 3.0 Flow V3 (Libre storm): the sand thickens as the front closes in.
// Renderer strengths only (fx); state.weather (headwind, gameplay) is untouched.
// V4: ramps in from danger 0.55 only (eased), so the whole-screen weather sand
// does not compete with the storm's own edge vignette and forward streaks at the
// first warning (was linear from danger 0: ~0.3 sand 60 u away); same 0.65 peak.
const STORM_SAND = 0.65, STORM_SAND_FROM = 0.55;

/** @param {JourneyState} state @param {import('../Weather.js').WeatherFx} fx */
function stormWeather(state, fx) {
    const storm = state.storm;
    if (!storm?.enabled || !state.playing) return;
    const t = Math.max(0, Math.min(1, (storm.danger - STORM_SAND_FROM) / (1 - STORM_SAND_FROM)));
    const sand = t * t * (3 - 2 * t) * STORM_SAND;
    if (!(sand > fx.sandstorm)) return;
    fx.sandstorm = sand;
    fx.dusty = Math.max(fx.dusty, storm.danger);
    fx.clear = Math.max(0, 1 - fx.breeze - fx.mist - fx.drizzle - fx.sandstorm - fx.heat);
}

// Reused frame for the weather particles (no allocation per frame).
/** @type {{ camX: number, camY: number, viewW: number, viewH: number, delta: number, ground: number, weather: JourneyState['weather'], fx: import('../Weather.js').WeatherFx | null, colors: NonNullable<JourneyState['environment']>['weatherColors'] }} */
const weatherFrame = { camX: 0, camY: 0, viewW: 32, viewH: 18, delta: 0, ground: 0, weather: null, fx: null,
    colors: { rain: new THREE.Color(), dust: new THREE.Color(), haze: new THREE.Color() } };

/** @param {JourneyState} state @param {number} delta @param {import('../Weather.js').WeatherFx | null} fx */
function updateWeatherParticles(state, delta, fx) {
    const particles = weatherParticlesOf(state), camera = state.camera;
    if (!particles || !camera) return;
    const frame = weatherFrame;
    const zoom = camera.zoom || 1;
    frame.camX = camera.position.x;
    frame.camY = camera.position.y;
    frame.viewW = camera.isOrthographicCamera ? (camera.right - camera.left) / zoom : 32;
    frame.viewH = camera.isOrthographicCamera ? (camera.top - camera.bottom) / zoom : 18;
    frame.delta = delta;
    frame.ground = state.level ? terrainHeight(state, frame.camX) : frame.camY - 4;
    frame.weather = state.weather;
    frame.fx = fx;
    frame.colors = required(state.environment, 'environment').weatherColors;
    const tier = effects(state);
    particles.setLimits?.(tier.streaks, tier.banks);
    particles.update(frame);
}

// Per rendered frame: sky/day-night/shader time, weather and ambient particles.
/** @param {JourneyState} state @param {number} delta */
export function updateEnvironment(state, delta) {
    if (!state.environment) return;
    driveSequence(state);
    const fx = updateWeather(state);
    if (fx) stormWeather(state, fx);
    const environment = state.environment;
    environment.setWeather?.(state.weather, fx);
    environment.update(delta, state.x, state.camera);
    // Visibility thickens the fog (fogScale 1 in clear weather: the art density as is).
    const fog = state.scene?.fog;
    if (fog && 'density' in fog) fog.density = state.art.fogDensity * (environment.fogScale ?? 1);
    state.particles?.update(state.x, state.y, delta, state.speed, !state.grounded, environment.shared.nightFactor.value);
    updateWeatherParticles(state, delta, fx);
}
