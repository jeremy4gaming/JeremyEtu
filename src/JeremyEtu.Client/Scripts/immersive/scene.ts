// What stays on screen as long as the page is open: the camera, the lamps, the player and what they leave behind. The
// runtime decides when.
import { WebGPURenderer } from 'three/webgpu';
import * as THREE from 'three/webgpu';
import { watchGpuLoss } from '../shared/gpu-loss.ts';
import { fitRatio, maximumPixelRatio } from '../shared/render-quality.ts';
import type { RenderQuality } from '../shared/render-quality.ts';
import { Effects } from './effects.ts';
import { disposeMesh } from './meshes/dispose.ts';
import { createFigure } from './meshes/figure.ts';
import type { Figure } from './meshes/figure.ts';
import { viewSize } from './motion.ts';
import type { Look, ViewSize } from './motion.ts';
import type { Quality } from './storage.ts';
import { reportIgnoredError } from './report.ts';
import { Trail } from './trail.ts';

export interface Picture {
    scene: THREE.Scene;
    camera: THREE.OrthographicCamera;
    renderer: WebGPURenderer;
    sun: THREE.DirectionalLight;
    /** What the camera shows. */
    size: ViewSize;
    player: Figure;
    trail: Trail;
    effects: Effects;
}

const DISTANCE = 32;
/** How high the camera goes to look down on the ground, or how low to look up at a ceiling. */
const TILT = 3.8;
const SUN_OFFSET = new THREE.Vector3(-6, 15, 14);
const EXPOSURE = 1.1;
/** Share of light that a beat adds. More than a tenth would be a flash, for those who cannot stand them. */
const BEAT = 0.08;

function containerSize(container: HTMLElement) {
    return {
        width: container.clientWidth || window.innerWidth,
        height: container.clientHeight || window.innerHeight,
    };
}

/** The finest picture of each setting; the machine may ask for less (`rendering`). */
const FINEST: Record<Quality, number> = { performance: 1, balanced: 1.5, high: 2 };

export function finestPixelRatio(container: HTMLElement, quality: Quality) {
    const { width, height } = containerSize(container);
    return maximumPixelRatio(width, height, window.devicePixelRatio, FINEST[quality]);
}

export function applyRendererQuality(
    { renderer }: Pick<Picture, 'renderer'>,
    quality: Quality,
    { pixelRatio, strain }: RenderQuality
) {
    renderer.setPixelRatio(pixelRatio);
    renderer.shadowMap.enabled = quality !== 'performance' && strain !== 'overwhelmed';
}

export function createPicture(
    container: HTMLElement,
    quality: Quality,
    rendering: RenderQuality,
    color: string
): Picture {
    const renderer = new WebGPURenderer({
        antialias: quality !== 'performance',
        alpha: true,
        powerPreference: 'high-performance',
    });
    watchGpuLoss(renderer, container);
    fitRatio(rendering, finestPixelRatio(container, quality));
    applyRendererQuality({ renderer }, quality, rendering);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const player = createFigure(color);
    const trail = new Trail();
    const effects = new Effects();
    // The landscape goes with the camera.
    scene.add(camera, player.group, trail.mesh, effects.group);
    const picture = { scene, camera, renderer, sun: addLamps(scene), size: viewSize(1, 1), player, trail, effects };
    fitWindow(picture, container);
    return picture;
}

function addLamps(scene: THREE.Scene) {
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

export function fitWindow(picture: Picture, container: HTMLElement) {
    const { width, height } = containerSize(container);
    const { camera, renderer } = picture;
    const size = viewSize(width, height);
    camera.left = -size.width / 2;
    camera.right = size.width / 2;
    camera.top = size.height / 2;
    camera.bottom = -size.height / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    picture.size = size;
}

/** Looks at a point of the course; the sun follows, so that there are shadows all along it. */
export function aimCamera({ camera, sun }: Picture, { x, y, tilt }: Omit<Look, 'aim'>) {
    camera.position.set(x, y + tilt * TILT, DISTANCE);
    camera.lookAt(x, y, 0);
    // Whole units only: the edges of the shadows do not shimmer.
    const [atX, atY] = [Math.round(x), Math.round(y)];
    sun.position.set(atX + SUN_OFFSET.x, atY + SUN_OFFSET.y, SUN_OFFSET.z);
    sun.target.position.set(atX, atY, 0);
}

export function drawPicture({ renderer, scene, camera }: Picture, flash: number) {
    renderer.toneMappingExposure = EXPOSURE * (1 + BEAT * flash);
    renderer.render(scene, camera);
}

/** Builds the shaders of what comes on screen before its first image, a few at a time. */
export async function compilePart({ renderer, scene, camera }: Picture, part: THREE.Object3D) {
    try {
        await renderer.compileAsync(part, camera, scene);
    } catch (error) {
        // The first image builds what is missing. A page that is left takes the renderer away.
        reportIgnoredError('scene.compile', error);
    }
}

export async function disposePicture({ renderer, player, trail, effects }: Picture) {
    for (const root of [player.group, trail.mesh, effects.group]) disposeMesh(root);
    await renderer.dispose();
    renderer.domElement.remove();
}
