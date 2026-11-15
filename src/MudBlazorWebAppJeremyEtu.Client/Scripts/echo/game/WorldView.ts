import { disposeLook } from './Look.ts';
import { watchGpuLoss } from '../../shared/GpuLoss.ts';
import { required } from '../../shared/required.ts';
import { WebGPURenderer } from 'three/webgpu';
import * as THREE from 'three/webgpu';
import { fxForEvent, fxContinuous } from './FxEvents.ts';
import { createParticles } from './Particles.ts';
import { createFxRenderer } from './FxRenderer.ts';
import { configureRenderer, createLightRig, createPostFx, createQualityGovernor } from './PostFx.ts';
import { withTimeout } from './Loading.ts';
import type { Level, SimEvent, SimState } from './Simulation.ts';
import type { Progress } from './Progress.ts';
import type { FxPlayer } from './FxEvents.ts';
import { frame, prepareModels, prepareTheme, themeReady } from './worldview/Assets.ts';
import { createWorld, type World } from './worldview/Build.ts';
import { applyEventFeedback } from './worldview/Effects.ts';
import {
    animateBackdrops,
    animateForeground,
    animateHero,
    animateHitGlow,
    animateWave,
    applyZoom,
    followCamera,
    frameLift,
} from './worldview/Frame.ts';
import {
    animateChaseWall,
    animateClimbMarks,
    animateCheckpoints,
    animateGates,
    animateJets,
    animateLanterns,
} from './worldview/AnimateMechanisms.ts';
import { animateFoes, animateWispPool } from './worldview/AnimateFoes.ts';
import {
    animatePickups,
    animateHalos,
    animateShots,
    animateRopes,
    animateSprings,
    animateTerrain,
    animateUpdrafts,
} from './worldview/Animate.ts';
import { animateWaters } from './worldview/Water.ts';
import { animateFringe } from './worldview/Fringe.ts';
import type { TexturedMaterial, TextureSlot, ViewState, WispView } from './worldview/Types.ts';

export async function createWorldView(host: HTMLElement) {
    // Anti-aliasing is the scene pass's MSAA (PostFx), not the canvas'.
    const renderer = new WebGPURenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    configureRenderer(renderer);
    renderer.info.autoReset = false;
    watchGpuLoss(renderer);
    // The device is requested once; nothing can be drawn or compiled before it resolves.
    await renderer.init();
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-16, 16, 9, -9, 0.1, 95);
    const rig = createLightRig(scene, { theme: 'jardins' });
    const post = createPostFx(renderer, scene, camera, { quality: 'high', theme: 'jardins' });
    // Measured frame times step the post chain down on slow GPUs and back up when there is room.
    const governor = createQualityGovernor({
        quality: 'high',
        onChange: (quality) => {
            post.setQuality(quality);
            rig.setShadowQuality?.(quality === 'high' ? 'high' : 'medium');
        },
    });
    let lastFrame = 0;
    let world: World | null = null;
    let level: Level | null = null;
    let disposed = false;
    const view: ViewState = {
        width: 1,
        height: 1,
        baseW: 32,
        baseH: 18,
        zoom: 1,
        appliedZoom: 1,
        fallTime: 0,
        viewW: 32,
        viewH: 18,
        cameraX: 8,
        cameraY: 2.2,
        footY: 0,
        reduced: false,
        poseFrame: '',
        hitAge: 10,
        waveAge: 10,
        waveRadius: 3.8,
        shake: 0,
        shakePhase: 0,
    };
    let progressData: Progress | null = null;
    const resize = () => {
        if (disposed) return;
        const bounds = host.getBoundingClientRect();
        view.width = Math.max(1, bounds.width);
        view.height = Math.max(1, bounds.height);
        const aspect = view.width / view.height;
        // A course is framed wider than the gallery: the next jump and the route above must be readable.
        const span = level && level.kind !== 'hub' ? 18.5 : 15;
        view.baseH = aspect < 0.85 ? Math.max(20, 10.5 / aspect) : span;
        view.baseW = view.baseH * aspect;
        applyZoom(view, camera);
        post.setSize(view.width, view.height);
    };
    const particles = createParticles();
    const fx = createFxRenderer({});
    scene.add(fx.object);
    // Freed wisps are born mid-run, so they draw from a small shared pool instead of level entries.
    const wispRoot = new THREE.Group();
    wispRoot.name = 'wisp-pool';
    scene.add(wispRoot);
    const wispPool: WispView[] = [];
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    return {
        load(next: Level, preserveCamera = false) {
            if (disposed) return;
            const previous = world;
            if (previous) scene.remove(previous.root);
            level = next;
            resize();
            world = createWorld(
                next,
                preserveCamera && previous ? { backdrop2d: previous.backdrop2d, heroActor: previous.heroActor } : null,
                progressData
            );
            previous?.dispose(preserveCamera);
            scene.background =
                world.scenery?.root.userData['background'] ??
                new THREE.Color(required(world.palette, 'world.palette').sky);
            scene.add(world.root);
            rig.setTheme(next.theme, true);
            post.setTheme(next.theme, true);
            if (!preserveCamera) {
                view.zoom = 1;
                view.fallTime = 0;
                applyZoom(view, camera);
                view.cameraX = next.spawn.x + view.viewW * 0.19;
                view.footY = next.spawn.y;
                view.cameraY = next.spawn.y + frameLift(view, next);
                view.poseFrame = '';
                view.hitAge = 10;
                view.waveAge = 10;
                view.shake = 0;
                particles.clear();
            }
            for (const visual of wispPool) visual.group.visible = false;
        },
        setSettings(settings: { reducedMotion: boolean }) {
            view.reduced = settings.reducedMotion;
            post.setReducedMotion(view.reduced);
        },
        setProgress(progress: Progress | null) {
            progressData = progress;
        },
        // How many particles a burst makes: fewer for reduced motion, never zero for feedback that matters.
        particleScale() {
            return view.reduced ? 0.4 : 1;
        },
        effect(event: SimEvent, player: FxPlayer | null = null) {
            if (!world) return;
            fxForEvent(event, player, particles, { reduced: view.reduced, theme: level?.theme });
            applyEventFeedback(world, view, event);
        },
        render(state: SimState, delta = 0) {
            if (disposed || !world || !level) return;
            const dt = Math.min(0.05, Math.max(0, delta));
            followCamera(view, camera, level, state, dt);
            animateBackdrops(world, view, state);
            animateFringe(world.fringe, view);
            animateHero(world, view, state, dt);
            animateTerrain(world, state, view.reduced);
            animateSprings(world, state);
            animateRopes(world, state);
            animateUpdrafts(world, state, dt, view.reduced);
            animateWaters(world.waters, state, dt, view.reduced);
            animateShots(world, state);
            animateHalos(world, state, view.reduced);
            world.kit?.update(state, dt, view.reduced);
            animatePickups(world, state, view.reduced);
            animateFoes(world, state, dt, view.reduced);
            animateCheckpoints(world, state);
            animateLanterns(world);
            animateGates(world, state, view.reduced);
            animateChaseWall(world, state, dt, view.reduced);
            animateClimbMarks(world, state, view.reduced);
            animateJets(world, state, view.reduced);
            animateWispPool(world, wispPool, wispRoot, state, view.reduced);
            animateWave(world, view, dt);
            // Continuous effects (run dust, wall-run streaks, glide trail, ambient motes), then draw.
            // Update before drawing: fresh spawns start at alpha 0 until their first update.
            fxContinuous(state.player, state, particles, dt, { reduced: view.reduced });
            particles.update(dt);
            fx.update(particles, camera);
            animateForeground(world, view);
            animateHitGlow(world, view, dt);
            const now = performance.now();
            if (lastFrame) governor.push(now - lastFrame);
            lastFrame = now;
            rig.update({ cameraX: view.cameraX, cameraY: view.cameraY, time: state.time });
            renderer.info.reset();
            post.render(dt);
        },
        prepare: prepareTheme,
        ready: themeReady,
        models: prepareModels,
        // Uploads every texture and compiles every shader of the loaded level, then draws two frames, so the first
        // seconds of play never stutter. Runs behind the loading screen; onProgress gets 0..1.
        async warm(onProgress: (fraction: number) => void = () => {}) {
            if (disposed || !world) return;
            const textures = new Set<THREE.Texture>();
            const slots: TextureSlot[] = [
                'map',
                'normalMap',
                'emissiveMap',
                'alphaMap',
                'roughnessMap',
                'metalnessMap',
                'aoMap',
                'gradientMap',
            ];
            scene.traverse((node) => {
                const object = node as THREE.Object3D & { material?: TexturedMaterial | TexturedMaterial[] };
                for (const material of Array.isArray(object.material)
                    ? object.material
                    : object.material
                      ? [object.material]
                      : []) {
                    for (const key of slots) if (material[key]?.isTexture) textures.add(material[key]);
                }
            });
            const list = [...textures];
            // oxlint-disable-next-line no-unmodified-loop-condition -- `disposed` is set asynchronously while the loop yields.
            for (let index = 0; index < list.length && !disposed; index++) {
                try {
                    renderer.initTexture(required(list[index], 'list[index]'));
                } catch {
                    /* a texture that cannot upload is skipped, not fatal */
                }
                onProgress((0.55 * (index + 1)) / list.length);
                if (index % 3 === 2) await frame();
            }
            try {
                await withTimeout(renderer.compileAsync(scene, camera), 8000);
            } catch {
                /* compiled lazily instead */
            }
            onProgress(0.8);
            if (disposed) return;
            post.render(0);
            await frame();
            post.render(0);
            await frame();
            onProgress(1);
        },
        // QA only: lets a browser check inspect what is in the scene.
        get scene() {
            return scene;
        },
        snapshot: () => ({
            width: view.width,
            height: view.height,
            viewW: view.viewW,
            viewH: view.viewH,
            cameraX: view.cameraX,
            cameraY: view.cameraY,
            calls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
            geometries: renderer.info.memory.geometries,
            textures: renderer.info.memory.textures,
        }),
        dispose() {
            if (disposed) return;
            disposed = true;
            observer.disconnect();
            world?.dispose();
            scene.remove(wispRoot);
            scene.clear();
            disposeLook();
            void renderer.dispose().catch((error) => console.warn('Echo renderer dispose failed:', error));
            fx.dispose();
            post.dispose();
            rig.dispose();
            renderer.domElement.remove();
        },
    };
}
