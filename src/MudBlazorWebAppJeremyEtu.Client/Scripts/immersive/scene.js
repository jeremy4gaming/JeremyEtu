// @ts-check
// Scène Three.js d'Immersive : caméra orthographique, rendu, lumières, fond étoilé et joueur.
// Ce module crée et met à jour les objets visuels ; le jeu décide quand les appeler.

import * as THREE from 'three';
import { WORLD } from './config.js';

/**
 * @typedef {import('./storage.js').Quality} Quality
 * @typedef {{ playerLead: number, lookAhead: number, verticalBias: number, verticalFrustumScale: number, horizontalFrustumScale: number }} ViewportProfile
 * @typedef {{ scene: THREE.Scene, timer: THREE.Timer, camera: THREE.OrthographicCamera, renderer: THREE.WebGLRenderer }} SceneView
 * @typedef {{ group: THREE.Group, body: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>, core: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> }} PlayerRig
 * @typedef {THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>} StarField
 */

/** @returns {ViewportProfile} */
export function viewportProfile() {
    const width = window.innerWidth || 0;
    const height = window.innerHeight || 0;
    const isMobile = width <= 900;
    const isPortrait = height >= width;

    if (isMobile && isPortrait) {
        return {
            playerLead: 2.7,
            lookAhead: 2.4,
            verticalBias: 0.9,
            verticalFrustumScale: 1.18,
            horizontalFrustumScale: 0.9
        };
    }

    if (isMobile) {
        return {
            playerLead: 3.8,
            lookAhead: 3.1,
            verticalBias: 0.45,
            verticalFrustumScale: 0.98,
            horizontalFrustumScale: 1.02
        };
    }

    return {
        playerLead: WORLD.cameraDistance * 0.45,
        lookAhead: 4,
        verticalBias: 0.35,
        verticalFrustumScale: 1,
        horizontalFrustumScale: 1
    };
}

/** @param {HTMLElement} container */
function containerSize(container) {
    return {
        width: container.clientWidth || window.innerWidth,
        height: container.clientHeight || window.innerHeight
    };
}

/**
 * @param {number} width
 * @param {number} height
 * @param {ViewportProfile} viewport
 */
function frustum(width, height, viewport) {
    return {
        left: (width * viewport.horizontalFrustumScale) / -90,
        right: (width * viewport.horizontalFrustumScale) / 90,
        top: (height * viewport.verticalFrustumScale) / 90,
        bottom: (height * viewport.verticalFrustumScale) / -90
    };
}

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {Quality} quality
 */
export function applyRendererQuality(renderer, quality) {
    const ratioCap = quality === 'high' ? 2 : quality === 'performance' ? 1 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratioCap));
    renderer.shadowMap.enabled = quality !== 'performance';
}

/**
 * @param {HTMLElement} container
 * @param {Quality} quality
 * @returns {SceneView}
 */
export function createScene(container, quality) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x030712, 0.025);
    const timer = new THREE.Timer();

    const { width, height } = containerSize(container);
    const { left, right, top, bottom } = frustum(width, height, viewportProfile());
    const camera = new THREE.OrthographicCamera(left, right, top, bottom, 0.1, 200);
    camera.position.set(6, WORLD.cameraHeight, WORLD.cameraDistance);
    camera.lookAt(6, 1, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: quality !== 'performance', alpha: true, powerPreference: 'high-performance' });
    applyRendererQuality(renderer, quality);
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = quality !== 'performance';
    renderer.shadowMap.type = THREE.PCFShadowMap;
    container.replaceChildren(renderer.domElement);

    addLights(scene);
    return { scene, timer, camera, renderer };
}

/** @param {THREE.Scene} scene */
function addLights(scene) {
    const ambient = new THREE.AmbientLight(0xa5f3fc, 0.8);
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(12, 16, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -24;
    key.shadow.camera.right = 24;
    key.shadow.camera.top = 18;
    key.shadow.camera.bottom = -8;
    const rim = new THREE.PointLight(0x38bdf8, 18, 50, 2);
    rim.position.set(-6, 8, 4);
    scene.add(ambient, key, rim);
}

/**
 * @param {SceneView} view
 * @param {HTMLElement} container
 */
export function resizeScene(view, container) {
    const { width, height } = containerSize(container);
    const { left, right, top, bottom } = frustum(width, height, viewportProfile());
    view.camera.left = left;
    view.camera.right = right;
    view.camera.top = top;
    view.camera.bottom = bottom;
    view.camera.updateProjectionMatrix();
    view.renderer.setSize(width, height);
}

/**
 * @param {THREE.Scene} scene
 * @param {Quality} quality
 * @returns {StarField}
 */
export function createStarField(scene, quality) {
    const starGeometry = new THREE.BufferGeometry();
    const count = quality === 'high' ? 1500 : quality === 'performance' ? 420 : 900;
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
        positions[index * 3] = THREE.MathUtils.randFloat(-40, 220);
        positions[index * 3 + 1] = THREE.MathUtils.randFloat(-18, 20);
        positions[index * 3 + 2] = THREE.MathUtils.randFloat(-12, -2);
    }
    starGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const starMaterial = new THREE.PointsMaterial({ color: 0xdbeafe, size: 0.08, transparent: true, opacity: 0.9 });
    const stars = new THREE.Points(starGeometry, starMaterial);
    scene.add(stars);
    return stars;
}

/**
 * @param {StarField} stars
 * @param {number} delta
 */
export function scrollStars(stars, delta) {
    stars.position.x -= delta * 1.5;
    if (stars.position.x < -20) {
        stars.position.x = 0;
    }
}

/** @param {StarField} stars */
export function disposeStars(stars) {
    stars.geometry.dispose();
    stars.material.dispose();
}

/** @param {THREE.Scene} scene */
export function createGroundGuide(scene) {
    const material = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.3 });
    const points = [new THREE.Vector3(-200, 0, 0), new THREE.Vector3(400, 0, 0)];
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const line = new THREE.Line(geometry, material);
    scene.add(line);
    return line;
}

/**
 * @param {THREE.Scene} scene
 * @param {THREE.ColorRepresentation} color
 * @param {number} x
 * @param {number} y
 * @returns {PlayerRig}
 */
export function createPlayerRig(scene, color, x, y) {
    const group = new THREE.Group();
    const playerColor = new THREE.Color(color);
    const bodyGeometry = new THREE.BoxGeometry(WORLD.playerSize, WORLD.playerSize, WORLD.playerSize);
    const bodyMaterial = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: playerColor,
        emissiveIntensity: 0.45,
        metalness: 0.18,
        roughness: 0.32
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    group.add(body);

    const coreGeometry = new THREE.BoxGeometry(0.45, 0.45, 0.45);
    const coreMaterial = new THREE.MeshStandardMaterial({ color: playerColor, emissive: playerColor, emissiveIntensity: 1.2 });
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    group.add(core);

    group.position.set(x, y, 0);
    scene.add(group);
    return { group, body, core };
}

/**
 * @param {PlayerRig | null | undefined} rig
 * @param {THREE.ColorRepresentation} color
 */
export function paintPlayerRig(rig, color) {
    const threeColor = new THREE.Color(color);
    if (rig?.body?.material) {
        rig.body.material.emissive?.copy(threeColor);
    }
    if (rig?.core?.material) {
        rig.core.material.color?.copy(threeColor);
        rig.core.material.emissive?.copy(threeColor);
    }
}
