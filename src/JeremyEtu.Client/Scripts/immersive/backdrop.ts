// Background: a gradient sky, a moon or a sun, and three planes of landscape that scroll at different speeds. It is
// attached to the camera, so it fills the screen in every format.

import * as THREE from 'three/webgpu';
import {
    paintCity,
    paintConifers,
    paintCrystals,
    paintHills,
    paintIslands,
    paintMountains,
    paintPlanets,
    paintRoundTrees,
    paintVolcanoes,
} from './backdrop/landscapes.ts';
import type { LayerPainter } from './backdrop/landscapes.ts';
import { Painter, PERIOD, randomFrom } from './backdrop/painter.ts';
import type { VisualProfile } from './course.ts';

interface Landscape {
    /** Far, middle and near layers. */
    layers: [LayerPainter, LayerPainter, LayerPainter];
    stars: boolean;
    /** Sun or moon: position in the view, and radius. */
    light: { x: number; y: number; radius: number };
}

const NIGHT = { x: 5.5, y: 4.6, radius: 0.85 };
const LANDSCAPES: Record<string, Landscape> = {
    neon: { layers: [paintCity, paintCity, paintCity], stars: true, light: NIGHT },
    metro: { layers: [paintCity, paintCity, paintCity], stars: true, light: NIGHT },
    circuit: { layers: [paintCity, paintCity, paintHills], stars: true, light: NIGHT },
    storm: { layers: [paintMountains, paintConifers, paintConifers], stars: false, light: NIGHT },
    forest: { layers: [paintMountains, paintConifers, paintConifers], stars: false, light: { ...NIGHT, radius: 1.2 } },
    garden: { layers: [paintHills, paintRoundTrees, paintRoundTrees], stars: false, light: { ...NIGHT, radius: 1.4 } },
    crystal: { layers: [paintMountains, paintCrystals, paintCrystals], stars: true, light: NIGHT },
    frost: { layers: [paintMountains, paintMountains, paintConifers], stars: true, light: NIGHT },
    sunrise: { layers: [paintHills, paintHills, paintRoundTrees], stars: false, light: { x: 4, y: 2.6, radius: 2.3 } },
    coast: { layers: [paintIslands, paintIslands, paintIslands], stars: false, light: { x: 4.5, y: 2.8, radius: 1.8 } },
    orbit: { layers: [paintPlanets, paintPlanets, paintPlanets], stars: true, light: { ...NIGHT, x: -7, radius: 0.6 } },
    volcanic: {
        layers: [paintVolcanoes, paintVolcanoes, paintVolcanoes],
        stars: false,
        light: { ...NIGHT, radius: 1.1 },
    },
};

/** Share of the camera movement each layer follows. */
const SPEEDS = [0.05, 0.13, 0.28];
const VIEW_LEFT = -30;
const FAR_Z = -90;

export interface Backdrop {
    group: THREE.Group;
    layers: THREE.Object3D[];
}

function layerMesh(geometry: THREE.BufferGeometry, z: number, blending: THREE.Blending = THREE.NormalBlending) {
    const additive = blending === THREE.AdditiveBlending;
    const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
            vertexColors: true,
            fog: false,
            depthWrite: !additive,
            transparent: additive,
            blending,
        })
    );
    mesh.position.z = z;
    mesh.frustumCulled = false;
    return mesh;
}

function skyColors(profile: VisualProfile) {
    const sky = new THREE.Color(profile.sky);
    const accent = new THREE.Color(profile.accent);
    const haze = profile.haze ? new THREE.Color(profile.haze) : new THREE.Color(profile.horizon).lerp(accent, 0.3);
    return { top: sky.clone().multiplyScalar(0.4), middle: sky, haze, accent };
}

function createSky(profile: VisualProfile, stars: boolean, random: () => number) {
    const { top, middle, haze } = skyColors(profile);
    const paint = new Painter();
    paint.quad(-45, -20, 45, -1, haze);
    paint.quad(-45, -1, 45, 4.5, haze, middle);
    paint.quad(-45, 4.5, 45, 20, middle, top);
    if (stars) {
        for (let index = 0; index < 170; index += 1) {
            const x = (random() - 0.5) * 60;
            const y = 1.5 + random() * 14;
            const size = 0.015 + random() * random() * 0.045;
            const color = middle.clone().lerp(new THREE.Color('#ffffff'), 0.25 + random() * 0.6);
            paint.quad(x - size, y - size, x + size, y + size, color);
        }
    }
    return layerMesh(paint.geometry(), FAR_Z);
}

function createLight(profile: VisualProfile, { x, y, radius }: Landscape['light']) {
    const accent = new THREE.Color(profile.secondary);
    const core = accent.clone().lerp(new THREE.Color('#ffffff'), 0.72);
    const black = new THREE.Color(0, 0, 0);
    const paint = new Painter();
    paint.disc([x, y], radius * 5.5, accent.clone().multiplyScalar(0.3), black, 48);
    paint.disc([x, y], radius * 2.2, accent.clone().multiplyScalar(0.28), black, 48);
    paint.disc([x, y], radius, core.clone().multiplyScalar(1.5), core.clone().multiplyScalar(1.3), 48);
    return layerMesh(paint.geometry(), FAR_Z + 1, THREE.AdditiveBlending);
}

export function createBackdrop(profile: VisualProfile, seed: number): Backdrop {
    const landscape = LANDSCAPES[profile.kind] ?? (LANDSCAPES['neon'] as Landscape);
    const random = randomFrom(seed);
    const { haze } = skyColors(profile);
    const shadow = new THREE.Color(profile.sky).multiplyScalar(0.35);
    const layers = landscape.layers.map((paintLayer, depth) => {
        const paint = new Painter();
        // The further, the closer to the haze.
        const high = haze.clone().lerp(shadow, 0.5 + depth * 0.18);
        paintLayer({
            paint,
            colors: {
                low: haze.clone().lerp(shadow, 0.16 + depth * 0.26),
                high,
                accent: new THREE.Color(profile.accent),
                secondary: new THREE.Color(profile.secondary),
            },
            random,
            depth,
        });
        return layerMesh(paint.repeated(), FAR_Z + 10 + depth * 10);
    });

    const group = new THREE.Group();
    group.add(createSky(profile, landscape.stars, random), createLight(profile, landscape.light), ...layers);
    group.userData = { type: 'Backdrop' };
    scrollBackdrop({ group, layers }, 0, 0);
    return { group, layers };
}

/** Moves the layers for a camera that looks at (x, y); `horizon` is where the ground is in the view. */
export function scrollBackdrop({ layers }: Pick<Backdrop, 'layers'> & Partial<Backdrop>, x: number, horizon: number) {
    layers.forEach((layer, index) => {
        const travelled = x * (SPEEDS[index] ?? 0);
        layer.position.x = VIEW_LEFT - (((travelled % PERIOD) + PERIOD) % PERIOD);
        layer.position.y = horizon * (0.55 + index * 0.15) + 0.6;
    });
}
