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
import {
    Fn,
    abs,
    dot,
    float,
    fract,
    length,
    max,
    min,
    mix,
    pass,
    pow,
    select,
    sin,
    smoothstep,
    sqrt,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { Camera, Scene } from 'three';

export type PostFxThemes = typeof POSTFX_THEMES;
export type ThemeName = keyof PostFxThemes;
export type ParamKey =
    | 'bloomStrength'
    | 'bloomThreshold'
    | 'bloomRadius'
    | 'bloomKnee'
    | 'liftR'
    | 'liftG'
    | 'liftB'
    | 'gainR'
    | 'gainG'
    | 'gainB'
    | 'gamma'
    | 'saturation'
    | 'contrast'
    | 'vignette'
    | 'blur'
    | 'band';
export type ThemeParams = Record<ParamKey, number>;
export interface Vec3 {
    x: number;
    y: number;
    z: number;
}
export interface LightBasis {
    right: Vec3;
    up: Vec3;
}
const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object') {
        for (const item of Object.values(value)) freeze(item);
        Object.freeze(value);
    }
    return value;
};

const POSTFX_QUALITIES = Object.freeze(['high', 'medium', 'low', 'off']);
const AUTO_LEVELS = ['high', 'medium', 'low'];
const DEFAULT_THEME = 'jardins';

// Per-theme look. bloom.threshold is where glow starts (linear, before tone mapping), bloom.knee how softly;
// only the light above the threshold glows, so lit surfaces stay clean and emissives (>~1.5) bloom.
// grade.lift tints the shadows (added), grade.gain tints the highlights (multiplied), contrast is a luminance S-curve.
// blur is the tilt-shift radius at the very top/bottom edge (fraction of the screen height), band the sharp middle zone.
export const POSTFX_THEMES = freeze({
    jardins: {
        bloom: { strength: 0.5, threshold: 0.92, radius: 0.6, knee: 0.35 },
        grade: {
            lift: [-0.004, 0.009, 0.006],
            gamma: 1.02,
            gain: [1.05, 1.02, 0.94],
            saturation: 1.14,
            contrast: 0.26,
        },
        vignette: 0.28,
        blur: 0.0042,
        band: 0.5,
    },
    marees: {
        bloom: { strength: 0.48, threshold: 0.92, radius: 0.62, knee: 0.35 },
        grade: { lift: [-0.006, 0.007, 0.011], gamma: 1.02, gain: [1.08, 1.0, 0.88], saturation: 1.17, contrast: 0.24 },
        vignette: 0.28,
        blur: 0.0042,
        band: 0.5,
    },
    orage: {
        bloom: { strength: 0.58, threshold: 0.85, radius: 0.66, knee: 0.35 },
        grade: { lift: [0.005, 0.004, 0.016], gamma: 1.04, gain: [0.95, 0.98, 1.1], saturation: 1.08, contrast: 0.26 },
        vignette: 0.36,
        blur: 0.0046,
        band: 0.48,
    },
    galerie: {
        bloom: { strength: 0.52, threshold: 0.88, radius: 0.6, knee: 0.35 },
        grade: { lift: [0.006, 0.003, -0.002], gamma: 1.03, gain: [1.09, 1.0, 0.84], saturation: 1.12, contrast: 0.26 },
        vignette: 0.4,
        blur: 0.0038,
        band: 0.52,
    },
});

// Light colours per theme. Intensities stay close to the shared brief (hemisphere 1.6, key 2.4, rim 1.2).
export const LIGHT_THEMES = freeze({
    jardins: {
        hemi: { sky: '#fbefc5', ground: '#2f6b5c', intensity: 1.6 },
        key: { color: '#ffe2a0', intensity: 2.4 },
        rim: { color: '#9fd8ff', intensity: 1.2 },
    },
    marees: {
        hemi: { sky: '#ffe9d2', ground: '#1f8a98', intensity: 1.6 },
        key: { color: '#ffc58f', intensity: 2.4 },
        rim: { color: '#8ff0ff', intensity: 1.3 },
    },
    orage: {
        hemi: { sky: '#8590dc', ground: '#191748', intensity: 1.3 },
        key: { color: '#a3b6ff', intensity: 2.1 },
        rim: { color: '#c0a6ff', intensity: 1.5 },
    },
    galerie: {
        hemi: { sky: '#e0b985', ground: '#3b2619', intensity: 1.45 },
        key: { color: '#ffcf8c', intensity: 2.4 },
        rim: { color: '#ffd9a8', intensity: 1.0 },
    },
});

const themeName = (theme: unknown) =>
    typeof theme === 'string' && (POSTFX_THEMES as Record<string, unknown>)[theme]
        ? (theme as ThemeName)
        : DEFAULT_THEME;

// Flat numeric view of a theme so two themes can be blended without allocating.
const PARAM_KEYS: ParamKey[] = [
    'bloomStrength',
    'bloomThreshold',
    'bloomRadius',
    'bloomKnee',
    'liftR',
    'liftG',
    'liftB',
    'gainR',
    'gainG',
    'gainB',
    'gamma',
    'saturation',
    'contrast',
    'vignette',
    'blur',
    'band',
];

export function themeParams(theme: unknown, out: ThemeParams = {} as ThemeParams): ThemeParams {
    const { bloom: bloomLook, grade, vignette, blur, band } = POSTFX_THEMES[themeName(theme)];
    out.bloomStrength = bloomLook.strength;
    out.bloomThreshold = bloomLook.threshold;
    out.bloomRadius = bloomLook.radius;
    out.bloomKnee = bloomLook.knee;
    out.liftR = grade.lift[0];
    out.liftG = grade.lift[1];
    out.liftB = grade.lift[2];
    out.gainR = grade.gain[0];
    out.gainG = grade.gain[1];
    out.gainB = grade.gain[2];
    out.gamma = grade.gamma;
    out.saturation = grade.saturation;
    out.contrast = grade.contrast;
    out.vignette = vignette;
    out.blur = blur;
    out.band = band;
    return out;
}

// Moves `current` toward `target` by fraction k (0..1); snaps when close. Returns true while still moving.
export function mixParams(current: ThemeParams, target: ThemeParams, k: number) {
    let moving = false;
    for (const key of PARAM_KEYS) {
        const delta = target[key] - current[key];
        if (k < 1 && Math.abs(delta) > 1e-5) {
            current[key] += delta * k;
            moving = true;
        } else current[key] = target[key];
    }
    return moving;
}

export interface ConfigurableRenderer {
    outputColorSpace: string;
    toneMapping: THREE.ToneMapping;
    toneMappingExposure: number;
    shadowMap: { enabled: boolean; type: THREE.ShadowMapType };
    setPixelRatio(value: number): void;
}

export function configureRenderer<T extends ConfigurableRenderer>(renderer: T): T {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral keeps the painted pictures' colours (they are already display-referred) while still rolling highlights off.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    // three r186 removed PCFSoftShadowMap (it warns and falls back); PCFShadowMap + light.shadow.radius is the soft one.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
    return renderer;
}

// ---------------------------------------------------------------------------------------------------------------------
// Light rig
// ---------------------------------------------------------------------------------------------------------------------

const KEY_OFFSET = Object.freeze({ x: -6, y: 10, z: 14 });
export const SHADOW = Object.freeze({
    width: 40,
    height: 24,
    near: 1,
    far: 48,
    bias: -0.0004,
    normalBias: 0.045,
    radius: 2.5,
    maps: Object.freeze({ high: 2048, medium: 1024, low: 1024 }),
});
const THEME_FADE = 0.8;

// Light-space right/up axes of a directional light looking along `forward` (world up is +Y).
export function lightBasis(forward: Vec3): LightBasis {
    const magnitude = Math.hypot(forward.x, forward.y, forward.z) || 1;
    const f = { x: forward.x / magnitude, y: forward.y / magnitude, z: forward.z / magnitude };
    // The shadow camera's axes: right = normalize(f x up), up' = right x f
    const rl = Math.hypot(f.z, f.x) || 1;
    const right = { x: -f.z / rl, y: 0, z: f.x / rl };
    const up = { x: right.y * f.z - right.z * f.y, y: right.z * f.x - right.x * f.z, z: right.x * f.y - right.y * f.x };
    return { right, up };
}

// Snaps a shadow-camera target to the shadow texel grid in light space so shadow edges do not crawl while the camera scrolls.
export function snapToTexel(
    point: Vec3,
    basis: LightBasis,
    texelX: number,
    texelY: number,
    out: Vec3 = { x: 0, y: 0, z: 0 }
) {
    const { right, up } = basis;
    const px = point.x * right.x + point.y * right.y + point.z * right.z;
    const py = point.x * up.x + point.y * up.y + point.z * up.z;
    const dx = Math.round(px / texelX) * texelX - px;
    const dy = Math.round(py / texelY) * texelY - py;
    out.x = point.x + right.x * dx + up.x * dy;
    out.y = point.y + right.y * dx + up.y * dy;
    out.z = point.z + right.z * dx + up.z * dy;
    return out;
}

export function createLightRig(
    scene: Scene,
    { theme = DEFAULT_THEME, shadowQuality = 'high' }: { theme?: string; shadowQuality?: string } = {}
) {
    const hemi = new THREE.HemisphereLight('#fbefc5', '#385764', 1.6);
    const key = new THREE.DirectionalLight('#ffedc6', 2.4);
    const rim = new THREE.DirectionalLight('#9fd8ff', 1.2);
    key.position.set(KEY_OFFSET.x, KEY_OFFSET.y, KEY_OFFSET.z);
    key.target.position.set(0, 0, 0);
    rim.position.set(8, 6, -10);
    key.castShadow = true;
    const shadow = key.shadow;
    const camera = shadow.camera;
    camera.left = -SHADOW.width / 2;
    camera.right = SHADOW.width / 2;
    camera.top = SHADOW.height / 2;
    camera.bottom = -SHADOW.height / 2;
    camera.near = SHADOW.near;
    camera.far = SHADOW.far;
    camera.updateProjectionMatrix();
    shadow.bias = SHADOW.bias;
    shadow.normalBias = SHADOW.normalBias;
    shadow.radius = SHADOW.radius;
    shadow.mapSize.set(SHADOW.maps.high, SHADOW.maps.high);
    scene.add(hemi, key, key.target, rim);

    const basis = lightBasis({ x: -KEY_OFFSET.x, y: -KEY_OFFSET.y, z: -KEY_OFFSET.z });
    const snapped = { x: 0, y: 0, z: 0 };
    const focus = { x: 0, y: 0, z: 0 };
    let texel = SHADOW.width / SHADOW.maps.high;
    let texelY = SHADOW.height / SHADOW.maps.high;

    // Theme fade: colours and intensities blend from -> to over THEME_FADE seconds, driven by the `time` given to update().
    const colors = [hemi.color, hemi.groundColor, key.color, rim.color];
    const fromColors = colors.map(() => new THREE.Color());
    const toColors = colors.map(() => new THREE.Color());
    const lights = [hemi, key, rim];
    const fromIntensity = [0, 0, 0];
    const toIntensity = [0, 0, 0];
    let progress = 1;
    let lastTime = NaN;
    let name = themeName(theme);
    const blend = () => {
        const eased = progress * progress * (3 - 2 * progress);
        for (let index = 0; index < colors.length; index++)
            colors[index].lerpColors(fromColors[index], toColors[index], eased);
        for (let index = 0; index < lights.length; index++)
            lights[index].intensity = fromIntensity[index] + (toIntensity[index] - fromIntensity[index]) * eased;
    };
    const retint = (next: ThemeName, snap: boolean) => {
        const t = LIGHT_THEMES[next];
        name = next;
        for (let index = 0; index < colors.length; index++) fromColors[index].copy(colors[index]);
        for (let index = 0; index < lights.length; index++) fromIntensity[index] = lights[index].intensity;
        toColors[0].set(t.hemi.sky);
        toColors[1].set(t.hemi.ground);
        toColors[2].set(t.key.color);
        toColors[3].set(t.rim.color);
        toIntensity[0] = t.hemi.intensity;
        toIntensity[1] = t.key.intensity;
        toIntensity[2] = t.rim.intensity;
        progress = snap ? 1 : 0;
        blend();
    };
    retint(name, true);

    const setShadowQuality = (quality: string) => {
        const size = (SHADOW.maps as Readonly<Record<string, number | undefined>>)[quality];
        key.castShadow = quality !== 'off' && Boolean(size);
        if (!size || shadow.mapSize.x === size) return;
        shadow.mapSize.set(size, size);
        texel = SHADOW.width / size;
        texelY = SHADOW.height / size;
        if (shadow.map) {
            shadow.map.dispose();
            shadow.map = null;
        }
    };
    setShadowQuality(shadowQuality);

    return {
        hemi,
        key,
        rim,
        // cameraX/cameraY: the point the camera looks at. The shadow frustum follows it, snapped to the shadow texel grid.
        update({ cameraX = 0, cameraY = 0, time = NaN }: { cameraX?: number; cameraY?: number; time?: number } = {}) {
            focus.x = cameraX;
            focus.y = cameraY;
            focus.z = 0;
            snapToTexel(focus, basis, texel, texelY, snapped);
            key.target.position.set(snapped.x, snapped.y, snapped.z);
            key.position.set(snapped.x + KEY_OFFSET.x, snapped.y + KEY_OFFSET.y, snapped.z + KEY_OFFSET.z);
            if (progress < 1) {
                const dt =
                    Number.isFinite(time) && Number.isFinite(lastTime)
                        ? Math.min(Math.max(time - lastTime, 0), 0.1)
                        : 1 / 60;
                progress = Math.min(1, progress + dt / THEME_FADE);
                blend();
            }
            if (Number.isFinite(time)) lastTime = time;
        },
        // Fades to the theme's light colours (snap = true applies them at once).
        setTheme(next: string, snap: boolean = false) {
            const target = themeName(next);
            if (target !== name || progress < 1) retint(target, snap);
        },
        // 'high' 2048, 'medium' / 'low' 1024, 'off' no shadows.
        setShadowQuality,
        dispose() {
            scene.remove(hemi, key, key.target, rim);
            key.dispose();
            hemi.dispose?.();
            rim.dispose?.();
        },
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Grade: tilt-shift softening -> bloom -> saturation -> S-curve -> split tone -> gamma -> vignette (linear HDR), then the
// RenderPipeline applies tone mapping + sRGB.
// ---------------------------------------------------------------------------------------------------------------------

// 8 taps on a golden-angle spiral (unit disc), plus the centre tap.
const TAPS: readonly (readonly [number, number])[] = [
    [0.25, 0],
    [-0.3193, 0.2925],
    [0.0489, -0.5569],
    [0.4024, 0.5249],
    [-0.7385, -0.1306],
    [0.6996, -0.445],
    [-0.234, 0.8705],
    [-0.4463, -0.8593],
];
const LUMA = vec3(0.2126, 0.7152, 0.0722);

// Samples of the scene target: dense screens (pixel ratio >= 1.5) need fewer, and each level costs ~1.5 ms per 4 MP on a fast GPU.
export const msaaSamples = (level: string, pixelRatio: number) =>
    level === 'high' ? (pixelRatio < 1.5 ? 4 : 2) : level === 'medium' ? (pixelRatio < 1.5 ? 2 : 0) : 0;
const BREATH = { rate: 1.3, depth: 0.05 };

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
    const current = themeParams(theme);
    const target = themeParams(theme);

    // Uniforms are shared by every pipeline build, so a quality change only rebuilds the node graph.
    const u = {
        lift: uniform(new THREE.Vector3(0, 0, 0)),
        gain: uniform(new THREE.Vector3(1, 1, 1)),
        gamma: uniform(1),
        sat: uniform(1),
        contrast: uniform(0),
        vignette: uniform(0),
        blur: uniform(0),
        band: uniform(0.5),
        aspect: uniform(1.6),
        grain: uniform(0),
        time: uniform(0),
        bloomStrength: uniform(0.5),
        bloomRadius: uniform(0.6),
        bloomThreshold: uniform(0.92),
        bloomKnee: uniform(0.35),
    };

    const grade = (sceneTex: TextureNode, glow: Node<'vec4'> | null, blurred: boolean) =>
        Fn(() => {
            const coords = uv();
            const centre = vec4(sceneTex.sample(coords));
            let colour: Node<'vec3'> = centre.rgb;
            if (blurred) {
                // Tilt-shift feel: the screen centre stays crisp, the top and bottom edges soften.
                const edge = smoothstep(u.band, 1, abs(coords.y.sub(0.5)).mul(2));
                const radius = u.blur.mul(edge).mul(edge);
                let sum: Node<'vec3'> = centre.rgb;
                for (const [x, y] of TAPS)
                    sum = sum.add(
                        sceneTex.sample(coords.add(vec2(float(x).mul(radius).div(u.aspect), float(y).mul(radius)))).rgb
                    );
                colour = select(radius.lessThan(0.00012), centre.rgb, sum.div(9));
            }
            const c = colour.toVar();
            if (glow) c.addAssign(glow.rgb);
            c.assign(max(c, vec3(0)));
            const l = dot(c, LUMA).toVar();
            c.assign(mix(vec3(l), c, u.sat));
            // Gentle S-curve on perceptual luminance (hue preserving, highlights above 1.0 untouched).
            const p = sqrt(l);
            const t = min(p, 1);
            const p2 = p.add(
                t
                    .mul(t)
                    .mul(float(3).sub(t.mul(2)))
                    .sub(t)
                    .mul(u.contrast)
            );
            c.mulAssign(p2.mul(p2).div(max(l, 0.0001)));
            // Split tone: cool lift in the shadows, warm gain in the highlights.
            l.assign(dot(c, LUMA));
            c.addAssign(u.lift.mul(float(1).sub(smoothstep(0, 0.25, l))));
            c.mulAssign(mix(vec3(1), u.gain, smoothstep(0.25, 1.2, l)));
            c.assign(pow(max(c, vec3(0)), vec3(float(1).div(u.gamma))));
            // Soft oval vignette.
            const q = coords.sub(0.5).mul(vec2(2, 1.8));
            c.mulAssign(float(1).sub(u.vignette.mul(smoothstep(0.45, 1.1, length(q).mul(0.7071)))));
            const noise = fract(
                sin(dot(coords.mul(vec2(1731.7, 913.3)).add(u.time), vec2(12.9898, 78.233))).mul(43758.5453)
            );
            c.mulAssign(float(1).add(noise.sub(0.5).mul(u.grain)));
            return vec4(c, centre.a);
        })();

    const build = (): RenderPipeline => {
        samples = Math.min(msaaSamples(level, renderer.getPixelRatio()), 4);
        const scenePass = pass(scene, camera, { samples });
        const sceneTexture = scenePass.getTextureNode('output') as unknown as TextureNode;
        let glow: Node<'vec4'> | null = null;
        bloomNode = null;
        if (level === 'high' || level === 'medium') {
            // Only the part of a pixel above the threshold feeds the bloom (soft knee); the glow stays separate and the grade adds it.
            const c = sceneTexture.sample(uv()).rgb;
            const l = dot(c, LUMA);
            const knee = max(u.bloomKnee, 0.0001);
            const soft = pow(min(max(l.sub(u.bloomThreshold).add(knee), 0), knee.mul(2)), 2).div(knee.mul(4));
            const bright = vec4(c.mul(max(soft, l.sub(u.bloomThreshold)).div(max(l, 0.0001))), 1);
            bloomNode = bloom(bright, u.bloomStrength, u.bloomRadius, 0);
            // UnrealBloom ran its first mip at half the composer resolution; medium halves that again.
            bloomNode.setResolutionScale(level === 'high' ? 0.5 : 0.25);
            glow = bloomNode as unknown as Node<'vec4'>;
        }
        const next = new RenderPipeline(renderer);
        next.outputNode = grade(sceneTexture, glow, level !== 'low');
        return next;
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

// ---------------------------------------------------------------------------------------------------------------------
// Automatic quality
// ---------------------------------------------------------------------------------------------------------------------

export const AUTO_QUALITY = Object.freeze({ downMs: 22, upMs: 12, downFrames: 30, upFrames: 120 });
const sorted = new Float64Array(AUTO_QUALITY.downFrames);

// Pure. `frameMs` = recent frame times, oldest first. Steps down one level when the median of the last 30 frames is above
// 22 ms, up one level only after 120 consecutive frames under 12 ms. Never goes to 'off', never leaves 'off', clamps at high/low.
export function autoQuality({ current, frameMs }: { current: string; frameMs?: ArrayLike<number> | null }): string {
    const index = AUTO_LEVELS.indexOf(current);
    if (index < 0 || !frameMs) return current;
    const count = frameMs.length;
    const { downFrames, upFrames, downMs, upMs } = AUTO_QUALITY;
    if (count >= downFrames) {
        for (let item = 0; item < downFrames; item++) {
            const value = frameMs[count - downFrames + item];
            sorted[item] = Number.isFinite(value) ? value : downMs;
        }
        sorted.sort();
        const median = (sorted[downFrames / 2 - 1] + sorted[downFrames / 2]) / 2;
        if (median > downMs) return AUTO_LEVELS[Math.min(index + 1, AUTO_LEVELS.length - 1)];
    }
    if (count >= upFrames) {
        let calm = true;
        for (let item = count - upFrames; item < count; item++)
            if (!(frameMs[item] < upMs)) {
                calm = false;
                break;
            }
        if (calm) return AUTO_LEVELS[Math.max(index - 1, 0)];
    }
    return current;
}

// Stateful wrapper that makes autoQuality flap-proof: the window is cleared after every change (decisions need fresh frames),
// stalls are capped at 250 ms, and a step up that has to be undone soon after blocks further steps up for longer each time.
export function createQualityGovernor({
    quality = 'high',
    onChange,
}: { quality?: string; onChange?: (quality: string) => void } = {}) {
    let current = AUTO_LEVELS.includes(quality) ? quality : 'high';
    const frames: number[] = [];
    let pushes = 0;
    let lastUp = -Infinity;
    let blockedUntil = 0;
    let failures = 0;
    return {
        get quality() {
            return current;
        },
        // Feed one frame time (ms); returns the (possibly new) quality.
        push(ms: number) {
            if (!Number.isFinite(ms) || ms <= 0) return current;
            frames.push(Math.min(ms, 250));
            if (frames.length > AUTO_QUALITY.upFrames) frames.shift();
            pushes++;
            if (pushes % 5) return current;
            const next = autoQuality({ current, frameMs: frames });
            if (next === current) return current;
            const up = AUTO_LEVELS.indexOf(next) < AUTO_LEVELS.indexOf(current);
            if (up && pushes < blockedUntil) return current;
            if (up) lastUp = pushes;
            else if (pushes - lastUp < 900) {
                failures++;
                blockedUntil = pushes + 1800 * failures;
            }
            current = next;
            frames.length = 0;
            onChange?.(current);
            return current;
        },
        reset(next: string) {
            if (AUTO_LEVELS.includes(next)) current = next;
            frames.length = 0;
        },
    };
}
