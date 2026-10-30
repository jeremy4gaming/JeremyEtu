// @ts-check
// Loads the Blender-built GLB models and plays their animation clips.
// Models are cached per URL; every instance gets its own skeleton, mixer and
// cloned materials only when it asks for them (tints), so dozens can share geometry.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { stylize } from './Look.js';

const BASE = new URL(/* @vite-ignore */ '/models/echo/', import.meta.url);
const loader = new GLTFLoader();
/** @typedef {import('three/addons/loaders/GLTFLoader.js').GLTF} GLTF */
/** @type {Map<string, Promise<GLTF>>} */
const cache = new Map();

/** @param {string} name */
export function modelUrl(name) { return new URL(name, BASE).href; }

// Byte progress per file, readable by anyone who joins an in-flight load.
/** @type {Map<string, number>} */
const fractions = new Map();
/** @type {Map<string, Set<(fraction: number) => void>>} */
const listeners = new Map();
/** @param {string} name */
const notify = name => { for (const listener of listeners.get(name) ?? []) listener(fractions.get(name) ?? 0); };

// onProgress(0..1) fires for this model whether it was already loading or is loaded (then once with 1).
/**
 * @param {string} name
 * @param {(fraction: number) => void} [onProgress]
 * @returns {Promise<GLTF>}
 */
export function loadModel(name, onProgress) {
    if (onProgress) { const set = listeners.get(name) ?? new Set(); set.add(onProgress); listeners.set(name, set); onProgress(fractions.get(name) ?? 0); }
    if (!cache.has(name)) {
        fractions.set(name, 0);
        cache.set(name, loader.loadAsync(modelUrl(name), event => { if (event.lengthComputable && event.total > 0) { fractions.set(name, Math.min(0.99, event.loaded / event.total)); notify(name); } })
            .then(gltf => { fractions.set(name, 1); notify(name); return gltf; }, error => { cache.delete(name); fractions.set(name, 1); notify(name); throw error; }));
    }
    return /** @type {Promise<GLTF>} */ (cache.get(name));
}

// An instance: its own object tree and skeleton, shared geometry and materials.
// play() cross-fades between clips by name; unknown names are ignored so a model
// that lacks a clip never throws in the game loop.
/**
 * @param {GLTF} gltf
 * @param {{ shadows?: boolean, look?: boolean, outline?: boolean, thickness?: number, lift?: number, rim?: number }} [options]
 */
export function instantiate(gltf, { shadows = true, look = true, outline = true, thickness = 0.022, lift = 0, rim = 0.5 } = {}) {
    const root = clone(gltf.scene);
    if (look) stylize(root, { outline, thickness, lift, rim });
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map(gltf.animations.map(clip => [clip.name, mixer.clipAction(clip)]));
    root.traverse(node => { const object = /** @type {THREE.Mesh & { isSkinnedMesh?: boolean }} */ (node); if (object.isMesh || object.isSkinnedMesh) { object.castShadow = shadows; object.receiveShadow = shadows; object.frustumCulled = false; } });
    /** @type {THREE.AnimationAction | null} */
    let current = null;
    return {
        root, mixer, actions,
        /** @param {string} name */
        has: name => actions.has(name),
        /**
         * @param {string} name
         * @param {{ fade?: number, speed?: number, once?: boolean, restart?: boolean }} [options]
         */
        play(name, { fade = 0.12, speed = 1, once = false, restart = false } = {}) {
            const next = actions.get(name);
            if (!next) return null;
            next.timeScale = speed;
            if (next === current && !restart) return next;
            next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
            next.clampWhenFinished = once;
            next.enabled = true;
            next.setEffectiveWeight(1);
            if (current) current.crossFadeTo(next, fade, false);
            next.play();
            current = next;
            return next;
        },
        get current() { return current; },
        /** @param {number} dt */
        update(dt) { mixer.update(dt); },
        dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); }
    };
}
