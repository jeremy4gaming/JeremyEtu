// Background: a gradient sky, a moon or a sun, and three planes of landscape that scroll at different speeds. It is
// attached to the camera, so it fills the screen in every format, and takes the light of the song.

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
import { Painter, PERIOD } from './backdrop/painter.ts';
import { clamp } from '../shared/math.ts';
import { rand } from '../shared/random.ts';
import type { Light } from './light.ts';
import { WHITE, glow } from './meshes/shapes.ts';
import type { Theme, ThemeKind } from './themes.ts';

interface Landscape {
    /** Far, middle and near layers. */
    layers: [LayerPainter, LayerPainter, LayerPainter];
    stars: boolean;
    /** Sun or moon: position in the view, and radius. */
    light: { x: number; y: number; radius: number };
}

const NIGHT = { x: 5.5, y: 4.6, radius: 0.85 };
const LANDSCAPES: Readonly<Record<ThemeKind, Landscape>> = {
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

/** Share of the camera movement each layer follows, along the course and up. */
const SPEEDS = [0.05, 0.13, 0.28];
const RISES = [0.04, 0.09, 0.16];
/** Height of the layers on the screen when the camera is at the height of the ground. */
const FEET = [-0.6, -0.8, -1];
const VIEW_LEFT = -30;
const FAR_Z = -90;

export interface Backdrop {
    group: THREE.Group;
    layers: THREE.Object3D[];
    /** What the sky and the layers are painted with, and what the sun or the moon is. */
    paint: THREE.MeshBasicMaterial;
    glare: THREE.MeshBasicMaterial;
    /** What gives the landscape the second colour of its theme. */
    turned: THREE.Color;
}

function layerMesh(geometry: THREE.BufferGeometry, material: THREE.Material, z: number) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z;
    mesh.frustumCulled = false;
    return mesh;
}

/** From the accent of a theme to its second colour. */
function turnOf({ accent, secondary }: Theme) {
    const [from, to] = [new THREE.Color(accent), new THREE.Color(secondary)];
    const share = (before: number, after: number) => clamp((after + 0.1) / (before + 0.1), 0.45, 2.2);
    return new THREE.Color(share(from.r, to.r), share(from.g, to.g), share(from.b, to.b));
}

function skyColors(theme: Theme) {
    const sky = new THREE.Color(theme.sky);
    const accent = new THREE.Color(theme.accent);
    const haze = theme.haze ? new THREE.Color(theme.haze) : new THREE.Color(theme.horizon).lerp(accent, 0.3);
    return { top: sky.clone().multiplyScalar(0.4), middle: sky, haze, accent };
}

function paintSky(theme: Theme, stars: boolean, random: () => number) {
    const { top, middle, haze } = skyColors(theme);
    const paint = new Painter();
    paint.quad(-45, -20, 45, -1, haze);
    paint.quad(-45, -1, 45, 4.5, haze, middle);
    paint.quad(-45, 4.5, 45, 20, middle, top);
    if (stars) {
        for (let index = 0; index < 170; index += 1) {
            const x = (random() - 0.5) * 60;
            const y = 1.5 + random() * 14;
            const size = 0.015 + random() * random() * 0.045;
            const color = middle.clone().lerp(WHITE, 0.25 + random() * 0.6);
            paint.quad(x - size, y - size, x + size, y + size, color);
        }
    }
    return paint.geometry();
}

function paintLight(theme: Theme, { x, y, radius }: Landscape['light']) {
    const accent = new THREE.Color(theme.secondary);
    const core = accent.clone().lerp(WHITE, 0.72);
    const black = new THREE.Color(0, 0, 0);
    const paint = new Painter();
    paint.disc([x, y], radius * 5.5, accent.clone().multiplyScalar(0.3), black, 48);
    paint.disc([x, y], radius * 2.2, accent.clone().multiplyScalar(0.28), black, 48);
    paint.disc([x, y], radius, core.clone().multiplyScalar(1.5), core.clone().multiplyScalar(1.3), 48);
    return paint.geometry();
}

/** The same seed always gives the same landscape. */
export function createBackdrop(theme: Theme, seed: number): Backdrop {
    const landscape = LANDSCAPES[theme.kind];
    const source = { seed };
    const random = () => rand(source);
    const { haze } = skyColors(theme);
    const shadow = new THREE.Color(theme.sky).multiplyScalar(0.35);
    const paint = new THREE.MeshBasicMaterial({ vertexColors: true });
    const layers = landscape.layers.map((paintLayer, depth) => {
        const painter = new Painter();
        // The further, the closer to the haze.
        const high = haze.clone().lerp(shadow, 0.5 + depth * 0.18);
        paintLayer({
            paint: painter,
            colors: {
                low: haze.clone().lerp(shadow, 0.16 + depth * 0.26),
                high,
                accent: new THREE.Color(theme.accent),
                secondary: new THREE.Color(theme.secondary),
            },
            random,
            depth,
        });
        return layerMesh(painter.repeated(), paint, FAR_Z + 10 + depth * 10);
    });

    const glare = glow();
    const sky = layerMesh(paintSky(theme, landscape.stars, random), paint, FAR_Z);
    const light = layerMesh(paintLight(theme, landscape.light), glare, FAR_Z + 1);
    const group = new THREE.Group();
    group.add(sky, light, ...layers);
    const backdrop = { group, layers, paint, glare, turned: turnOf(theme) };
    scrollBackdrop(backdrop, 0, 0);
    return backdrop;
}

/** Moves the layers for a camera that looks at this point of the course. */
export function scrollBackdrop({ layers }: Backdrop, x: number, y: number) {
    layers.forEach((layer, index) => {
        const travelled = x * (SPEEDS[index] ?? 0);
        layer.position.x = VIEW_LEFT - (((travelled % PERIOD) + PERIOD) % PERIOD);
        layer.position.y = (FEET[index] ?? 0) - y * (RISES[index] ?? 0);
    });
}

export function lightBackdrop({ paint, glare, turned }: Backdrop, { landscape, turn }: Light) {
    paint.color.lerpColors(WHITE, turned, turn).multiplyScalar(landscape);
    glare.color.copy(paint.color);
}
