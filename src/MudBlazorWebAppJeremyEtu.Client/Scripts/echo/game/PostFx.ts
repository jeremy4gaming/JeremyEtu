// Lighting rig and post-processing for the lit Journey Next renderer (WebGPURenderer, TSL).
//   configureRenderer(renderer)       tone mapping, colour space, shadows, pixel ratio
//   createLightRig(scene, { theme })  hemisphere + shadow-casting key + rim, retinted per theme
//   createPostFx(renderer, scene, camera, { quality, theme })
//       scene -> bloom -> grade (split tone, S-curve, vignette, tilt-shift) -> tone map + sRGB (RenderPipeline)
//   autoQuality / createQualityGovernor   pure frame-time driven quality steps
// Everything except the GPU objects is plain data, so the tables and the helpers are unit-tested in node.
import * as THREE from 'three';
import { RenderPipeline } from 'three/webgpu';
import type { Node, TextureNode, WebGPURenderer } from 'three/webgpu';
import { dot, max, min, pass, pow, uv, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { Camera, Scene } from 'three';
import { createGradeUniforms, gradeNode, LUMA } from './postfx/Grade.ts';
import type { GradeUniforms } from './postfx/Grade.ts';
import { DEFAULT_THEME, mixParams, themeParams } from './postfx/Themes.ts';
import type { ThemeParams } from './postfx/Themes.ts';
import { msaaSamples, POSTFX_QUALITIES } from './postfx/Quality.ts';

export { POSTFX_THEMES, LIGHT_THEMES, themeParams, mixParams } from './postfx/Themes.ts';
export type { PostFxThemes, ThemeName, ParamKey, ThemeParams } from './postfx/Themes.ts';
export { configureRenderer } from './postfx/Renderer.ts';
export type { ConfigurableRenderer } from './postfx/Renderer.ts';
export { SHADOW, lightBasis, snapToTexel, createLightRig } from './postfx/Lights.ts';
export type { Vec3, LightBasis } from './postfx/Lights.ts';
export { msaaSamples, AUTO_QUALITY, autoQuality, createQualityGovernor } from './postfx/Quality.ts';

const BREATH = { rate: 1.3, depth: 0.05 };

// Only the part of a pixel above the threshold feeds the bloom (soft knee); the glow stays separate and the grade adds it.
function bloomGlow(sceneTexture: TextureNode, u: GradeUniforms, level: string) {
    const c = sceneTexture.sample(uv()).rgb;
    const l = dot(c, LUMA);
    const knee = max(u.bloomKnee, 0.0001);
    const soft = pow(min(max(l.sub(u.bloomThreshold).add(knee), 0), knee.mul(2)), 2).div(knee.mul(4));
    const bright = vec4(c.mul(max(soft, l.sub(u.bloomThreshold)).div(max(l, 0.0001))), 1);
    const node = bloom(bright, u.bloomStrength, u.bloomRadius, 0);
    // UnrealBloom ran its first mip at half the composer resolution; medium halves that again.
    node.setResolutionScale(level === 'high' ? 0.5 : 0.25);
    return node;
}

// La scène, le bloom optionnel (haut et moyen seulement) et l'étalonnage, en un seul pipeline de rendu.
function buildChain(renderer: WebGPURenderer, scene: Scene, camera: Camera, level: string, u: GradeUniforms) {
    const samples = Math.min(msaaSamples(level, renderer.getPixelRatio()), 4);
    const scenePass = pass(scene, camera, { samples });
    const sceneTexture = scenePass.getTextureNode('output') as unknown as TextureNode;
    let glow: Node<'vec4'> | null = null;
    let bloomNode: ReturnType<typeof bloom> | null = null;
    if (level === 'high' || level === 'medium') {
        bloomNode = bloomGlow(sceneTexture, u, level);
        glow = bloomNode as unknown as Node<'vec4'>;
    }
    const pipeline = new RenderPipeline(renderer);
    pipeline.outputNode = gradeNode(u, sceneTexture, glow, level !== 'low');
    return { pipeline, bloomNode, samples };
}

export function createPostFx(
    renderer: WebGPURenderer,
    scene: Scene,
    camera: Camera,
    { quality = 'high', theme = DEFAULT_THEME }: { quality?: string; theme?: string } = {}
) {
    let level = POSTFX_QUALITIES.includes(quality) ? quality : 'high';
    const size = renderer.getSize(new THREE.Vector2());
    let cssWidth = Math.max(1, size.x);
    let cssHeight = Math.max(1, size.y);
    let pipeline: RenderPipeline | null = null;
    let bloomNode: ReturnType<typeof bloom> | null = null;
    let samples = -1;
    let failed = false;
    let disposed = false;
    let reduced = false;
    let time = 0;
    let grain = 0;
    const current: ThemeParams = themeParams(theme);
    const target: ThemeParams = themeParams(theme);
    const u = createGradeUniforms();

    const build = (): RenderPipeline => {
        const chain = buildChain(renderer, scene, camera, level, u);
        samples = chain.samples;
        bloomNode = chain.bloomNode;
        return chain.pipeline;
    };

    const teardown = () => {
        pipeline?.dispose();
        pipeline = null;
        bloomNode = null;
        samples = -1;
    };

    const plain = () => {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
    };

    const writeUniforms = () => {
        const breath = reduced ? 1 : 1 + BREATH.depth * Math.sin(time * BREATH.rate);
        u.bloomStrength.value = current.bloomStrength * breath;
        u.bloomRadius.value = current.bloomRadius;
        u.bloomThreshold.value = current.bloomThreshold;
        u.bloomKnee.value = current.bloomKnee;
        u.lift.value.set(current.liftR, current.liftG, current.liftB);
        u.gain.value.set(current.gainR, current.gainG, current.gainB);
        u.gamma.value = current.gamma;
        u.sat.value = current.saturation;
        u.contrast.value = current.contrast;
        u.vignette.value = current.vignette;
        u.band.value = current.band;
        u.blur.value = level === 'low' ? 0 : current.blur;
        u.aspect.value = cssWidth / cssHeight;
        u.grain.value = grain;
        u.time.value = reduced ? 0 : time % 64;
    };

    return {
        // dt in seconds. Returns true when the post chain drew the frame, false for the plain fallback render.
        render(dt: number = 1 / 60) {
            if (disposed) return false;
            if (level === 'off' || failed) {
                plain();
                return false;
            }
            try {
                // MSAA depends on the pixel ratio, which the renderer can change between frames.
                if (pipeline && samples !== Math.min(msaaSamples(level, renderer.getPixelRatio()), 4)) teardown();
                pipeline ??= build();
                dt = Math.min(Math.max(dt, 0), 0.1);
                time += dt;
                mixParams(current, target, reduced ? 1 : 1 - Math.exp(-dt * 3.5));
                writeUniforms();
                pipeline.render();
                return true;
            } catch {
                failed = true;
                teardown();
                try {
                    plain();
                } catch {
                    /* the game loop must never see a render error from here */
                }
                return false;
            }
        },
        // CSS pixels; also sizes the renderer (updateStyle = false); the pass targets follow the drawing buffer.
        setSize(width: number, height: number) {
            cssWidth = Math.max(1, width);
            cssHeight = Math.max(1, height);
            renderer.setSize(cssWidth, cssHeight, false);
        },
        setQuality(next: string) {
            if (!POSTFX_QUALITIES.includes(next) || next === level) return;
            level = next;
            teardown();
        },
        setTheme(next: string, snap: boolean = false) {
            themeParams(next, target);
            if (snap) themeParams(next, current);
        },
        setReducedMotion(value: unknown) {
            reduced = Boolean(value);
        },
        // Optional static/animated film grain, 0 (default) .. ~0.08; animation stops under reduced motion.
        setGrain(amount: unknown) {
            grain = Math.max(0, Math.min(0.15, Number(amount) || 0));
        },
        // Diagnostics: the live pipeline (null until the first non-'off' frame).
        inspect() {
            return { pipeline, bloomNode, samples };
        },
        get quality() {
            return level;
        },
        get failed() {
            return failed;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            teardown();
        },
    };
}
