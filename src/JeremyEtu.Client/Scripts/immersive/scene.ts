// three.js scene: orthographic camera, renderer, lights and player. This module creates and updates the objects; the
// game decides when.

import { watchGpuLoss } from '../shared/gpu-loss.ts';
import { fitRatio, maximumPixelRatio } from '../shared/render-quality.ts';
import type { RenderQuality } from '../shared/render-quality.ts';
import { WebGPURenderer } from 'three/webgpu';
import * as THREE from 'three/webgpu';
import { createCharacter, paintCharacter } from './meshes/character.ts';
import type { CharacterBody } from './meshes/character.ts';
import { viewSize } from './motion.ts';
import type { ViewSize } from './motion.ts';
import type { Quality } from './storage.ts';

interface SceneView {
    scene: THREE.Scene;
    timer: THREE.Timer;
    camera: THREE.OrthographicCamera;
    renderer: WebGPURenderer;
    sun: THREE.DirectionalLight;
}
export interface PlayerRig {
    group: THREE.Group;
    body: CharacterBody;
}

// The camera looks slightly down: the blocks show their top, and the ground stays level.
const CAMERA_OFFSET = new THREE.Vector3(0, 7, 32);
const SUN_OFFSET = new THREE.Vector3(-6, 15, 14);

function containerSize(container: HTMLElement) {
    return {
        width: container.clientWidth || window.innerWidth,
        height: container.clientHeight || window.innerHeight,
    };
}

function frame(camera: THREE.OrthographicCamera, { width, height }: ViewSize) {
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = height / 2;
    camera.bottom = -height / 2;
    camera.updateProjectionMatrix();
}

/** The finest picture of each setting; the machine may ask for less (`rendering`). */
const FINEST: Record<Quality, number> = { performance: 1, balanced: 1.5, high: 2 };

export function finestPixelRatio(container: HTMLElement, quality: Quality) {
    const { width, height } = containerSize(container);
    return maximumPixelRatio(width, height, window.devicePixelRatio, FINEST[quality]);
}

export function applyRendererQuality(renderer: WebGPURenderer, quality: Quality, rendering: RenderQuality) {
    renderer.setPixelRatio(rendering.pixelRatio);
    renderer.shadowMap.enabled = quality !== 'performance' && rendering.strain !== 'overwhelmed';
}

export function createScene(container: HTMLElement, quality: Quality, rendering: RenderQuality): SceneView {
    const scene = new THREE.Scene();
    const timer = new THREE.Timer();

    const { width, height } = containerSize(container);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    frame(camera, viewSize(width, height));
    // The backdrop is attached to the camera.
    scene.add(camera);

    const renderer = new WebGPURenderer({
        antialias: quality !== 'performance',
        alpha: true,
        powerPreference: 'high-performance',
    });
    watchGpuLoss(renderer, container);
    fitRatio(rendering, finestPixelRatio(container, quality));
    applyRendererQuality(renderer, quality, rendering);
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.replaceChildren(renderer.domElement);

    const view = { scene, timer, camera, renderer, sun: addLights(scene) };
    aimCamera(view, 0, 0);
    return view;
}

function addLights(scene: THREE.Scene) {
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x3b3357, 1.25));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -12;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    return sun;
}

/** Looks at a point of the run; the light follows, so that shadows exist all along the level. */
export function aimCamera({ camera, sun }: Pick<SceneView, 'camera' | 'sun'>, x: number, y: number) {
    camera.position.set(x + CAMERA_OFFSET.x, y + CAMERA_OFFSET.y, CAMERA_OFFSET.z);
    camera.lookAt(x, y, 0);
    // Whole units only: the edges of the shadows do not shimmer.
    const step = Math.round(x);
    sun.position.set(step + SUN_OFFSET.x, SUN_OFFSET.y, SUN_OFFSET.z);
    sun.target.position.set(step, 0, 0);
}

export function resizeScene({ camera, renderer }: Pick<SceneView, 'camera' | 'renderer'>, container: HTMLElement) {
    const { width, height } = containerSize(container);
    frame(camera, viewSize(width, height));
    renderer.setSize(width, height);
}

export function createPlayerRig(scene: THREE.Scene, color: THREE.ColorRepresentation, x: number, y: number): PlayerRig {
    const rig = createCharacter(color);
    rig.group.position.set(x, y, 0);
    scene.add(rig.group);
    return rig;
}

export function paintPlayerRig(rig: PlayerRig | null, color: THREE.ColorRepresentation) {
    if (rig) {
        paintCharacter(rig.body, color);
    }
}
