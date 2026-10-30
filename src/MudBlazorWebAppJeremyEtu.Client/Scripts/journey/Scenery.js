// @ts-check
import * as THREE from 'three/webgpu';
import { ACT_LENGTH, hash, worldAct, biomeKind, skywayHeight, skywayProfileHeight, forkOfAct, actLayout }
    from './WorldSequence.js';

/**
 * @typedef {import('./WorldSequence.js').BiomeKind} BiomeKind
 * @typedef {import('./WorldSequence.js').LayoutSource} LayoutSource
 * @typedef {import('./runtime/State.js').JourneyLevel} JourneyLevel
 * @typedef {import('./runtime/State.js').JourneySequence} JourneySequence
 * @typedef {import('./Assets.js').JourneyAssets} JourneyAssets
 * @typedef {import('./Terrain.js').HeightFn} HeightFn
 * @typedef {{ parallaxMeshes?: unknown, ridgeMaterials?: ArrayLike<THREE.Material> }} SceneryEnvironment
 * @typedef {{ mesh: THREE.InstancedMesh, key: string, capacity: number, order: number[], overflow: number }} ChunkInstancePool
 * @typedef {THREE.MeshStandardMaterial} BrassMaterial
 * @typedef {THREE.Object3D & { isMesh?: boolean, material?: BrassMaterial | BrassMaterial[] }} DecorNode
 */

/**
 * @param {THREE.Object3D} root
 * @param {string} name
 */
function requiredNode(root, name) {
    const node = root.getObjectByName(name);
    if (!node) throw new Error(`Journey scenery asset ${name} is missing`);
    return node;
}

// Family order matters: `act.variant % 4` features families 0-3 (12 numbered
// variants each); later entries are single, unnumbered props.
/** @type {Record<string, string[]>} */
const palettes = {
    desert: ['DesertNeedle', 'DesertShrine', 'DesertBush', 'DesertBanner', 'DesertArch', 'DesertCairn', 'DuneGrass', 'Cactus'],
    canyon: ['CanyonButte', 'CanyonColumn', 'CanyonArch', 'CanyonStela', 'CanyonSpire', 'CanyonMesa', 'CanyonRib'],
    oasis: ['OasisPalm', 'OasisCanopy', 'OasisLantern', 'OasisGarden', 'Palm', 'OasisReeds', 'OasisFlower', 'OasisStone'],
    // Colonnade du silence, Terrasses d'argent, Aqueduc endormi, Cour des
    // lanternes (Veille des étoiles wraps to the colonnade), then rubble.
    ruins: ['DesertShrine', 'CanyonColumn', 'CanyonArch', 'OasisLantern', 'DesertArch', 'DesertCairn', 'CanyonRib', 'OasisStone']
};

const smallAssets = new Set(['DesertBush', 'DuneGrass', 'CanyonRib', 'OasisGarden', 'OasisFlower', 'OasisReeds']);
// Act hero at local x = 20: [node, scale, fallback node, fallback scale].
// V6 (ISS-041): the desert balloon uses BALLOON.scale (below).
/** @type {Record<BiomeKind, [string, number] | [string, number, string, number]>} */
const landmarks = {
    desert: ['DesertBalloon', 1.4],
    canyon: ['CanyonGate', 1.75],
    oasis: ['OasisSanctuary', 1.75],
    ruins: ['RuinsMoonGate', 1.4, 'CanyonArch_11', 2.4]
};

// Horizons 3.0 V6 (CameraAgent, ISS-041): the dunes hero balloon. At 1.75 × and
// +6 u its envelope top sat ≈ 13.6 u over the dunes, above the resting 18 u
// view (the rider is framed ≈ 11.5 u under the top edge), so a cut basket read
// as a floating rock. Now: smaller and lower (envelope top ≈ 10.7 u over its
// ground), and it floats in a sky band: each frame its envelope top is soft-
// clamped (C¹ knee, no kink) to ≥ `margin` of the view height under the top
// edge, clear of the top HUD row, at every zoom (18 → 30 u), aspect and camera
// height. The clamp only ever lowers it (reads as parallax on a distant object).
// Asset: basket y 0.30, envelope top y 4.30 (scenery.glb, local units).
export const BALLOON = Object.freeze({ scale: 1.4, altitude: 4.6, bob: 0.45, bottom: 0.3, top: 4.3, margin: 0.1, knee: 0.05 });

// World-y lift (≤ 0) that keeps a point at world (y, z) at least `margin` × the
// view height under the top edge of an orthographic `camera` (pitch from its
// quaternion; x-independent for this rig). Soft: the offset eases in over the
// last `knee` × view height, so the prop never snaps. Pure, allocation-free.
/**
 * @param {Pick<THREE.OrthographicCamera, 'zoom' | 'top' | 'bottom' | 'position'> & { quaternion?: { x: number, y: number, z: number, w: number } }} camera
 * @param {number} y
 * @param {number} z
 * @param {number} [margin]
 * @param {number} [knee]
 */
export function skyBandLift(camera, y, z, margin = BALLOON.margin, knee = BALLOON.knee) {
    const q = camera.quaternion ?? { x: 0, y: 0, z: 0, w: 1 };
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z), upZ = 2 * (q.y * q.z + q.w * q.x);
    const zoom = camera.zoom || 1, height = (camera.top - camera.bottom) / zoom;
    const s = (y - camera.position.y) * upY + (z - camera.position.z) * upZ;
    const limit = camera.top / zoom - margin * height, k = Math.max(1e-6, knee * height);
    if (s <= limit - k) return 0;
    const soft = limit - k * Math.exp(-(s - (limit - k)) / k);
    return (soft - s) / Math.max(0.2, upY);
}
/** @type {Partial<Record<BiomeKind, string | null>>} */
const forkMarkers = { desert: null, canyon: 'CanyonStela_04' };

// Aqueduct (ruins only): piers every 12 u under the full-height deck, from the
// end of the entry ramp (act-local 86, 98 … 146 on the historical fork).
// Flow V2: forks move per act, so piers follow the act's fork and skip deck gaps.
const PIER_SPACING = 12;
const PIER_Z = -3.1;
// The capital tucks 0.05 under the deck's front lip (z -2.57..-3.03), so the
// pier reads as carrying the route without poking above its surface.
const PIER_SINK = .65;
// Step edges of the ruins terraces, lap-relative (lap = level.length).
/** @type {number[]} */
const STEP_EDGES = [14, 68, 88, 152, 174];
const scratch = new THREE.Object3D();
const pebbleScratch = new THREE.Object3D();

// Readability rule: warm = interactive, cool = decor. The GLB shares one
// 'Relic brass' material between the relic pickup and ~8 decor families
// (banners, lanterns, gardens, flowers, stelae, balloon, sanctuary). In ruins,
// and in every storm (weather beacon), the environment makes that material
// glow toward the accent, so decor lanterns looked exactly like relics. Decor
// templates get one matte verdigris bronze instead: old, dormant metal that
// reads as part of the forgotten stone. The relic, the wind streak and the
// fork markers (they telegraph the route choice) keep the living brass.
const SIGNAL_BRASS = new Set(['Relic', 'WindStreak', 'DesertBanner_00', 'DesertBanner_06', 'DesertBanner_09',
    'OasisLantern_03', 'CanyonStela_04']);
const RELIC_BRASS = 'Relic brass';
export const DECOR_BRONZE = Object.freeze({ name: 'Decor bronze', color: /** @type {[number, number, number]} */ ([0.3, 0.36, 0.33]), metalness: 0.2, roughness: 0.72 });

// The relic keeps a faint warm self-glow in every biome so it never sinks into
// warm sandstone or dusk haze (below any bloom threshold). The environment
// captures this as the material's base emissive and still lifts it in ruins
// and storms (Environment.collectBrass).
export const RELIC_GLOW = Object.freeze({ color: /** @type {[number, number, number]} */ ([1, 0.7, 0.34]), intensity: 0.28 });

// Route silhouette: background masses stay under the aqueduct/skyway deck so
// the upper route always reads against the sky, never against rock. The
// clearance covers the deck's face (ruins fascia .55) plus a margin.
export const DECK_CLEARANCE = 1;
// Lowest deck height over [x - halfWidth, x + halfWidth] (3 samples), or null
// outside every skyway. `levelLike`: a level or a Voyage sequence (levelAt).
/**
 * @param {LayoutSource | null | undefined} levelLike
 * @param {number} x
 * @param {number} halfWidth
 * @param {HeightFn} heightAt
 * @returns {number | null}
 */
export function deckFloor(levelLike, x, halfWidth, heightAt) {
    /** @type {number | null} */
    let low = null;
    for (let i = -1; i <= 1; i++) {
        const sample = x + i * halfWidth;
        const deck = skywayProfileHeight(levelLike, sample, heightAt(sample));
        if (deck !== null && (low === null || deck < low)) low = deck;
    }
    return low;
}

// Authored top (asset units) of the large prop families, from scenery.glb.
/** @type {Record<string, number>} */
const PROP_TOPS = { DesertNeedle: 2.8, DesertShrine: 2.36, DesertArch: 2.95, DesertCairn: 1.49, DesertBanner: 2.6,
    Cactus: 2, CanyonButte: 2.8, CanyonColumn: 2.86, CanyonArch: 2.72, CanyonStela: 2.48, CanyonSpire: 4.5,
    CanyonMesa: 2.5, OasisPalm: 4.28, OasisCanopy: 3.14, OasisLantern: 2.2, OasisStone: .32, Palm: 3.44 };
// A prop that would have to shrink below this to clear the deck is left out.
const PROP_MIN_FIT = .55;

// Swaps the decor templates' brass once per loaded scenery asset (the clones
// share the template material, so no per-chunk material and the pipeline
// keepers, which traverse assets.scenery, prewarm it). Idempotent; a no-op on
// stubs without traverse/clone.
/** @param {THREE.Object3D | null | undefined} scenery */
export function prepareDecorBrass(scenery) {
    if (!scenery || scenery.userData?.journeyDecorBronze !== undefined || typeof scenery.traverse !== 'function') return;
    /** @type {BrassMaterial | null} */
    let decor = null;
    const relic = scenery.getObjectByName?.('Relic');
    relic?.traverse?.(/** @param {DecorNode} child */ child => {
        const material = child.isMesh ? child.material : null;
        if (Array.isArray(material) || material?.name !== RELIC_BRASS || !material.emissive) return;
        const base = material.userData?.journeyBaseEmissive;
        if (base) {
            // The environment already captured the pristine emissive (and may be
            // lighting it now, e.g. ruins): redefine the pristine value only.
            base.color.setRGB(...RELIC_GLOW.color);
            base.intensity = RELIC_GLOW.intensity;
        } else {
            material.emissive.setRGB(...RELIC_GLOW.color);
            material.emissiveIntensity = RELIC_GLOW.intensity;
        }
    });
    /** @param {DecorNode} object */
    const visit = object => {
        if (SIGNAL_BRASS.has(object.name)) return;
        if (object.isMesh) {
            const list = Array.isArray(object.material) ? object.material : [object.material];
            for (let i = 0; i < list.length; i++) {
                const source = list[i];
                if (source?.name !== RELIC_BRASS || typeof source.clone !== 'function') continue;
                if (!decor) {
                    decor = source.clone();
                    decor.name = DECOR_BRONZE.name;
                    decor.color?.setRGB(...DECOR_BRONZE.color);
                    decor.metalness = DECOR_BRONZE.metalness;
                    decor.roughness = DECOR_BRONZE.roughness;
                    decor.emissive?.setRGB(0, 0, 0);
                    decor.userData = { sharedJourneyAsset: true };
                }
                if (Array.isArray(object.material)) object.material[i] = decor;
                else object.material = decor;
            }
        }
        for (const child of object.children ?? []) visit(child);
    };
    visit(scenery);
    scenery.userData ??= {};
    scenery.userData.journeyDecorBronze = decor;
}

/**
 * @param {{ kind: string, variant: number }} act
 * @param {number} index
 */
function choice(act, index) {
    // Each act has a recognizable composition, while its individual props vary.
    const palette = palettes[act.kind] ?? palettes.desert;
    const featured = act.variant % 4;
    const family = hash(index, 2) < .43 ? featured : Math.floor(hash(index, 3) * palette.length);
    const base = palette[family];
    return family < 4 ? `${base}_${String(Math.floor(hash(index, 7) * 12)).padStart(2, '0')}` : base;
}

// Pier instance matrices of one chunk (fork-relative), or null. The piers of
// every live chunk share one level-lifetime InstancedMesh (see
// createChunkInstancePool): a per-chunk InstancedMesh compiles its own vertex
// shader in three r186 (uniquely named NodeBuffer_<id>).
// With a `sequence` (Voyage), only acts whose own level is ruins carry piers.
/**
 * @param {LayoutSource} source
 * @param {number} start
 * @param {number} end
 * @param {JourneySequence | null} sequence
 * @param {(x: number) => void} visit
 */
function forEachPier(source, start, end, sequence, visit) {
    const first = Math.max(0, Math.floor(start / ACT_LENGTH) - 1);
    for (let act = first; act * ACT_LENGTH < end; act++) {
        if (sequence !== null && biomeKind(sequence.levelOfAct(act).id) !== 'ruins') continue;
        const fork = forkOfAct(source, act);
        if (!fork) continue;
        for (let x = fork.start + fork.ramp; x <= fork.end - fork.ramp - 4; x += PIER_SPACING) {
            if (x < start || x >= end || fork.gaps.some(gap => x > gap.x0 - 1 && x < gap.x1 + 1)) continue;
            visit(x);
        }
    }
}

/**
 * @param {JourneyLevel} level
 * @param {number} start
 * @param {number} end
 * @param {HeightFn} heightAt
 * @param {JourneySequence | null} [sequence]
 */
export function pierMatrices(level, start, end, heightAt, sequence = null) {
    const source = sequence ?? level;
    let count = 0;
    forEachPier(source, start, end, sequence, () => count++);
    if (count === 0) return null;
    const matrices = new Float32Array(count * 16);
    let index = 0;
    forEachPier(source, start, end, sequence, x => {
        const ground = heightAt(x);
        const deck = skywayHeight(source, x, ground) ?? ground + 2.8;
        scratch.position.set(x, ground - PIER_SINK, PIER_Z);
        scratch.scale.set(1.12, deck - ground + .6, 1.12);
        scratch.updateMatrix();
        scratch.matrix.toArray(matrices, 16 * index++);
    });
    return matrices;
}

// Ground pebbles of one chunk: PEBBLES_PER_CHUNK deterministic instances
// (placement formerly built per chunk in Journey.razor.js / World.js).
export const PEBBLES_PER_CHUNK = 36;
/**
 * @param {number} start
 * @param {number} chunkSize
 * @param {HeightFn} heightAt
 */
export function pebbleMatrices(start, chunkSize, heightAt) {
    const matrices = new Float32Array(PEBBLES_PER_CHUNK * 16);
    for (let number = 0; number < PEBBLES_PER_CHUNK; number++) {
        const x = start + number * chunkSize / PEBBLES_PER_CHUNK;
        pebbleScratch.position.set(x, heightAt(x) - 0.23, -2.9 - (number * 7 % 10) * 0.4);
        pebbleScratch.scale.setScalar(0.45 + (number * 11 % 9) * 0.08);
        pebbleScratch.rotation.set(number, number * 0.4, number * 0.9);
        pebbleScratch.updateMatrix();
        pebbleScratch.matrix.toArray(matrices, 16 * number);
    }
    return matrices;
}

// One level-lifetime InstancedMesh reused by every streamed chunk: one shader
// and pipeline per level instead of one per chunk. Geometry/material stay the
// shared GLB asset's. Chunks keep their own Float32Array of matrices
// (chunk.userData[key]); fillChunkInstancePool copies the live ones in chunk
// order and sets `count`. Culled per chunk by the caller (see
// fillChunkInstancePool), so three's frustum test is off.
/**
 * @param {THREE.Mesh} template
 * @param {number} capacity
 * @param {string} name
 * @param {string} key
 * @returns {ChunkInstancePool}
 */
export function createChunkInstancePool(template, capacity, name, key) {
    template.geometry.userData.sharedJourneyAsset = true;
    for (const material of Array.isArray(template.material) ? template.material : [template.material]) material.userData.sharedJourneyAsset = true;
    const mesh = new THREE.InstancedMesh(template.geometry, template.material, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    // Flat [chunkIndex, instances, ...] of the current fill (diagnostics/tests).
    mesh.userData.layout = [];
    return { mesh, key, capacity, order: [], overflow: 0 };
}

/** @param {number} a @param {number} b */
const ascending = (a, b) => a - b;

// Writes the live chunks whose index is in [first, last] (World.js passes the
// chunks the camera can see, which keeps the old per-chunk frustum culling).
// Called when the chunk set or the visible chunk range changes, never every
// frame. Allocation-free once the scratch arrays have grown to 5 chunks.
/**
 * @param {ChunkInstancePool} pool
 * @param {Map<number, THREE.Object3D>} chunks
 * @param {number} [first]
 * @param {number} [last]
 */
export function fillChunkInstancePool(pool, chunks, first = -Infinity, last = Infinity) {
    const { mesh, key, capacity, order } = pool;
    const layout = mesh.userData.layout;
    order.length = 0;
    layout.length = 0;
    for (const [index, chunk] of chunks) if (index >= first && index <= last && chunk.userData[key]) order.push(index);
    order.sort(ascending);
    const target = mesh.instanceMatrix.array;
    let total = 0;
    pool.overflow = 0;
    for (let i = 0; i < order.length; i++) {
        const matrices = /** @type {THREE.Object3D} */ (chunks.get(order[i])).userData[key];
        const count = Math.min(matrices.length / 16, capacity - total);
        pool.overflow += matrices.length / 16 - count;
        if (count <= 0) continue;
        target.set(count * 16 === matrices.length ? matrices : matrices.subarray(0, count * 16), total * 16);
        layout.push(order[i], count);
        total += count;
    }
    mesh.count = total;
    mesh.visible = total > 0;
    mesh.instanceMatrix.needsUpdate = true;
    return total;
}

// origin/limit: the ruins segment's [start, end) in a Voyage (laps are segment-local).
// Flow V2: a seeded level keeps the authored edges in its intro act only; its
// generated acts mark each 'step' phrase edge instead (layout in world x).
/**
 * @param {THREE.Group} group
 * @param {JourneyLevel} level
 * @param {number} start
 * @param {number} end
 * @param {HeightFn} heightAt
 * @param {JourneyAssets} assets
 * @param {number} [origin]
 * @param {number} [limit]
 * @param {LayoutSource} [source]
 */
function addStepCairns(group, level, start, end, heightAt, assets, origin = 0, limit = Infinity, source = level) {
    const template = assets.scenery.getObjectByName('DesertCairn');
    if (!template) return;
    const length = level.length;
    const introEnd = level.plan ? origin + ACT_LENGTH : Infinity;
    /** @param {number} x @param {number} key */
    const place = (x, key) => {
        const cairn = template.clone(true);
        cairn.position.set(x, heightAt(x) - .08, -3.6);
        cairn.scale.setScalar(.45);
        cairn.rotation.y = (hash(key, 11) - .5) * .9;
        group.add(cairn);
    };
    for (let lap = Math.max(0, Math.floor((start - origin) / length)); origin + lap * length < Math.min(end, introEnd); lap++) {
        for (let edge = 0; edge < STEP_EDGES.length; edge++) {
            const x = origin + lap * length + STEP_EDGES[edge] - 1;
            if (x < start || x >= end || x >= limit || x >= introEnd) continue;
            place(x, lap * 5 + edge);
        }
    }
    if (!level.plan) return;
    for (let act = Math.max(1, Math.floor(start / ACT_LENGTH)); act * ACT_LENGTH < end; act++) {
        if (act * ACT_LENGTH < introEnd || act * ACT_LENGTH >= limit) continue;
        const phrases = actLayout(source, act)?.phrases ?? [];
        for (let i = 0; i < phrases.length; i++) {
            if (phrases[i].type !== 'step') continue;
            const edge = phrases[i].edge;
            if (typeof edge !== 'number') continue;
            const x = edge - 1;
            if (x >= start && x < end) place(x, act * 16 + i);
        }
    }
}

// Props of the far rows switch biome before the playfield ("far layers first").
const PROP_LEAD = 12;

// `sequence` (optional, Voyage): acts follow their own segment's level, props
// mix across a transition by a deterministic dither, the act hero after a
// boundary is the new biome's gate. Without it the historical path is unchanged.
/**
 * @param {JourneyLevel} level
 * @param {number} start
 * @param {number} end
 * @param {HeightFn} heightAt
 * @param {JourneyAssets} assets
 * @param {SceneryEnvironment | null | undefined} environment
 * @param {JourneySequence | null} [sequence]
 */
export function createSceneryChunk(level, start, end, heightAt, assets, environment, sequence = null) {
    const group = new THREE.Group();
    /** @type {THREE.Object3D[]} */
    const animated = [];
    const kind = biomeKind(level.id);
    /** @param {number} x @param {number} [index] */
    const propAct = (x, index) => sequence ? sequence.actAt(x, index, PROP_LEAD) : worldAct(level.id, x);
    /** @param {number} x @returns {BiomeKind} */
    const actKind = x => sequence ? biomeKind(sequence.levelAt(x).id) : worldAct(level.id, x).kind;
    prepareDecorBrass(assets.scenery);
    // With the environment's camera-scrolled parallax layers the per-chunk ridge
    // copies would only be stripped again (World.stripDistantRidges): skip them.
    if (!environment?.parallaxMeshes) for (const [layer, name] of ['Distant_ridge_0', 'Distant_ridge_1', 'Distant_ridge_2'].entries()) {
        const template = /** @type {THREE.Mesh} */ (requiredNode(assets.landscape, name));
        // The director passes the environment; keep the GLB material fallback
        // for callers still using the original five-argument API.
        const ridge = new THREE.Mesh(template.geometry, environment?.ridgeMaterials?.[layer] ?? template.material);
        ridge.position.x = start;
        group.add(ridge);
    }
    const spacing = 7.2;
    for (let index = Math.ceil(start / spacing); index * spacing < end; index++) {
        const x = index * spacing + (hash(index, 1) - .5) * 2.5;
        if (x < start || x >= end) continue;
        const localAct = propAct(x, index);
        const name = choice(localAct, index);
        const family = name.split('_')[0];
        const small = smallAssets.has(family);
        let size = (small ? .92 : .95) * (.72 + hash(index, 4) * .62);
        const base = heightAt(x) - (small ? .15 : .6);
        const top = small ? undefined : PROP_TOPS[family];
        if (top !== undefined) {
            // Tall props under a skyway shrink to clear the deck, or are left out.
            const deck = deckFloor(sequence ?? level, x, 1.2 * size, heightAt);
            if (deck !== null && base + top * size > deck - DECK_CLEARANCE) {
                const fit = (deck - DECK_CLEARANCE - base) / (top * size);
                if (fit < PROP_MIN_FIT) continue;
                size *= fit;
            }
        }
        const model = requiredNode(assets.scenery, name).clone(true);
        const depth = small ? -4.7 - hash(index, 4) * 2.8 : -8 - hash(index, 4) * 6;
        model.position.set(x, base, depth);
        model.scale.set(size * (.85 + hash(index, 5) * .35), size, size);
        model.rotation.y = hash(index, 6) * Math.PI * 2;
        if (name.startsWith('DesertBanner') || name.startsWith('OasisPalm') || name.startsWith('OasisCanopy')
            || name.startsWith('OasisLantern') || name === 'Palm') {
            animated.push(model);
            model.userData.sway = .015 + hash(index, 8) * .025;
            model.userData.phase = hash(index, 9) * Math.PI * 2;
        }
        group.add(model);
    }
    const source = sequence ?? level;
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        // Flow V2: markers telegraph the act's own fork (none: no markers).
        const fork = forkOfAct(source, act);
        if (!fork) continue;
        const entry = fork.start;
        for (const [offset, name, scale] of /** @type {[number, string, number][]} */ ([[-9, 'DesertBanner_00', .8], [2, 'DesertBanner_06', .6],
            [16, 'DesertBanner_09', .55]])) {
            const x = entry + offset;
            if (x < start || x >= end) continue;
            const markerKind = actKind(x);
            // Desert banners, canyon stelae; any other biome keeps the lantern.
            const markerName = Object.hasOwn(forkMarkers, markerKind)
                ? forkMarkers[markerKind] ?? name : 'OasisLantern_03';
            const marker = requiredNode(assets.scenery, markerName).clone(true);
            marker.position.set(x, heightAt(x) + (offset < 0 ? -.5 : .4), -3.8);
            marker.scale.setScalar(scale);
            group.add(marker);
            if (markerName.includes('Banner') || markerName.includes('Lantern')) {
                marker.userData.sway = .03;
                marker.userData.phase = x;
                animated.push(marker);
            }
        }
    }
    const firstAct = Math.max(0, Math.floor(start / ACT_LENGTH));
    for (let index = firstAct; index * ACT_LENGTH < end; index++) {
        const x = index * ACT_LENGTH + 20;
        if (x < start || x >= end) continue;
        const heroKind = actKind(x);
        const [name, scale, fallback, fallbackScale] = landmarks[heroKind] ?? landmarks.desert;
        const template = assets.scenery.getObjectByName(name);
        let landmarkScale = scale;
        let found = template;
        if (!found) {
            if (fallback === undefined || fallbackScale === undefined) throw new Error(`Journey scenery asset ${name} is missing`);
            found = requiredNode(assets.scenery, fallback);
            landmarkScale = fallbackScale;
        }
        const landmark = found.clone(true);
        let ground = heightAt(x);
        // The moon gate is ~6.5 u wide: seat both plinths on the terraces.
        if (heroKind === 'ruins') ground = Math.min(ground, heightAt(x - 3), heightAt(x + 4));
        landmark.position.set(x, ground - .35, -10);
        landmark.scale.setScalar(landmarkScale);
        group.add(landmark);
        if (landmark.name === 'DesertBalloon') {
            animated.push(landmark);
            landmark.position.y += BALLOON.altitude;
            landmark.userData.float = true;
            landmark.userData.baseY = landmark.position.y;
            // Envelope top above the pivot (world u) and the current sky-band lift.
            landmark.userData.top = BALLOON.top * landmarkScale;
            landmark.userData.lift = 0;
        }
    }
    if (sequence) {
        group.userData.pierMatrices = pierMatrices(level, start, end, heightAt, sequence);
        const segments = sequence.segments;
        for (let i = 0; i < segments.length; i++) {
            const segment = segments[i];
            const limit = i === segments.length - 1 ? Infinity : segment.end;
            if (biomeKind(segment.levelId) !== 'ruins' || segment.start >= end || limit <= start) continue;
            addStepCairns(group, segment.level, start, end, heightAt, assets, segment.start, limit, sequence);
        }
    } else if (kind === 'ruins') {
        group.userData.pierMatrices = pierMatrices(level, start, end, heightAt);
        addStepCairns(group, level, start, end, heightAt, assets);
    }
    group.userData.animated = animated;
    return group;
}

// `camera` (optional, V6): the play / menu camera after it moved this frame; the
// floating balloon stays in its sky band (skyBandLift). null (photo mode) keeps
// the last lift, so a photo pan or zoom never drags the balloon along.
/**
 * @param {Iterable<THREE.Object3D>} chunks
 * @param {number} elapsed
 * @param {THREE.OrthographicCamera | null} [camera]
 */
export function animateScenery(chunks, elapsed, camera = null) {
    for (const chunk of chunks) {
        const animated = chunk.userData.scenery?.userData.animated;
        if (!animated) continue;
        for (const object of animated) {
            if (object.userData.float) {
                const y = object.userData.baseY + Math.sin(elapsed * .8 + object.position.x) * BALLOON.bob;
                if (camera) object.userData.lift = skyBandLift(camera, y + (object.userData.top ?? 0), object.position.z);
                object.position.y = y + (object.userData.lift ?? 0);
                object.rotation.z = Math.sin(elapsed * .44) * .025;
            } else {
                object.rotation.z = Math.sin(elapsed * 1.7 + object.userData.phase) * object.userData.sway;
            }
        }
    }
}
