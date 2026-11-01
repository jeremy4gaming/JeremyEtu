// Wildlife system lifetime: the session-lifetime pools and materials of one level.
import * as THREE from 'three/webgpu';
import { length, smoothstep, uv, vec2 } from 'three/tsl';
import { WILDLIFE_CAPACITY, createConditions, createFaunaPlan } from '../../Wildlife.ts';
import type { JourneyState } from '../State.ts';
import { FLOWERS, MAX_SKINKS, PALETTE_HEX } from './constants.ts';
import type { PaletteKey } from './constants.ts';
import { colour, ink } from './ink.ts';
import { createPool } from './pool.ts';
import type { Ink, WildlifeSystem } from './types.ts';

// Bird: a thin V (two triangles, 4 vertices) in the XY plane; the instance's
// y scale flaps it (negative = wings down), so the material is double-sided.
function createBirdGeometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array([0, 0.05, 0, 0, -0.05, 0, -0.5, 0.2, 0, 0.5, 0.2, 0]), 3)
    );
    geometry.setIndex([2, 1, 0, 0, 1, 3]);
    return geometry;
}

export function createWildlife(state: JourneyState): WildlifeSystem | null {
    if (state.wildlife) disposeWildlife(state);
    const scene = state.scene;
    if (!scene) return null;
    const birdGeometry = createBirdGeometry();
    const birdMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false });
    const moteGeometry = new THREE.PlaneGeometry(1, 1);
    const moteMaterial = new THREE.MeshBasicNodeMaterial({
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
    });
    // Same soft disc as Particles.js; non-uniform instance scale turns it into
    // soft streaks (constellation lines) and curtains (moon veil).
    moteMaterial.opacityNode = smoothstep(0.5, 0.12, length(uv().sub(vec2(0.5))));
    const figureGeometry = new THREE.OctahedronGeometry(0.5, 0);
    const figureMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    const birds = createPool(birdGeometry, birdMaterial, WILDLIFE_CAPACITY.birds, 'JourneyWildlifeBirds');
    const motes = createPool(moteGeometry, moteMaterial, WILDLIFE_CAPACITY.motes, 'JourneyWildlifeMotes');
    const figures = createPool(figureGeometry, figureMaterial, WILDLIFE_CAPACITY.figures, 'JourneyWildlifeFigures');
    const palette = {} as Record<PaletteKey, Ink>;
    for (const [name, hex] of Object.entries(PALETTE_HEX) as [PaletteKey, number][]) palette[name] = colour(hex);
    const moteCells = WILDLIFE_CAPACITY.motes;
    const wildlife: WildlifeSystem = {
        meshes: [birds.mesh, motes.mesh, figures.mesh],
        birds,
        motes,
        figures,
        pools: [birds, motes, figures],
        geometries: [birdGeometry, moteGeometry, figureGeometry],
        materials: [birdMaterial, moteMaterial, figureMaterial],
        palette,
        disposed: false,
        time: 0,
        lastX: state.x ?? 0,
        seed: -1,
        conditions: createConditions(),
        plan: createFaunaPlan(),
        planWeather: 'clear',
        stormW: 0,
        mistW: 0,
        drizzleW: 0,
        dayW: 1,
        haze: 0,
        memory: new Array(8).fill('clear'),
        memoryTag: new Int32Array(8).fill(-1),
        frame: { camX: 0, camY: 0, camZ: 32, halfW: 16, halfH: 9, upX: 0, upY: 1, upZ: 0 },
        flockLive: 0,
        perchGround: 0,
        flush: { active: false, act: -1, x: 0, y: 0, count: 0, start: 0 },
        fennec: { phase: 0, act: -1, x: 0, start: 0, speed: 0, stride: 0 },
        skinkGround: new Float32Array(MAX_SKINKS),
        skinkDart: new Float32Array(MAX_SKINKS).fill(-1),
        moteKey: new Float64Array(moteCells).fill(NaN),
        moteGround: new Float32Array(moteCells),
        moteSpacing: 0,
        // Public event state (UiAgent hints, ProgressionAgent journal, diagnostics).
        event: null,
        eventAct: -1,
        eventAge: 0,
        eventSeconds: 0,
        eventVariant: 0,
        eventCamX: 0,
        eventX: 0,
        lastEvent: null,
        sightings: 0,
        checkedAct: -1,
        sfx: { kind: '' },
        flowerX: new Float32Array(FLOWERS),
        flowerY: new Float32Array(FLOWERS),
        flowerZ: new Float32Array(FLOWERS),
        instances: 0,
        draws: 0,
        // Effects tier fauna density (RenderQuality.EFFECT_TIERS: 1 full, 0.5 reduced),
        // read every frame from state.performance.tier: flock, perch, skinks, motes.
        density: 1,
        inks: {
            bird: ink(),
            crane: ink(),
            fur: ink(),
            skink: ink(),
            whale: ink(),
            walker: ink(),
            stem: ink(),
            petal: ink(),
            temp: ink(),
        },
    };
    for (const pool of wildlife.pools) scene.add(pool.mesh);
    state.wildlife = wildlife;
    return wildlife;
}

export function disposeWildlife(state: JourneyState) {
    const wildlife = state.wildlife;
    if (!wildlife) return;
    wildlife.disposed = true;
    for (const pool of wildlife.pools) {
        pool.mesh.removeFromParent?.();
        pool.mesh.dispose?.();
    }
    for (const geometry of wildlife.geometries) geometry.dispose();
    for (const material of wildlife.materials) material.dispose();
    state.wildlife = null;
}
