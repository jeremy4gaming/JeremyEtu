// @ts-check
// Lighting rig and post-processing for the lit Journey Next renderer.
//   configureRenderer(renderer)       tone mapping, colour space, shadows, pixel ratio
//   createLightRig(scene, { theme })  hemisphere + shadow-casting key + rim, retinted per theme
//   createPostFx(renderer, scene, camera, { quality, theme })
//       scene -> bloom -> grade (split tone, S-curve, vignette, tilt-shift) -> tone map + sRGB
//   autoQuality / createQualityGovernor   pure frame-time driven quality steps
// Everything except the WebGL objects is plain data, so the tables and the helpers are unit-tested in node.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * @typedef {typeof POSTFX_THEMES} PostFxThemes
 * @typedef {keyof PostFxThemes} ThemeName
 * @typedef {'bloomStrength' | 'bloomThreshold' | 'bloomRadius' | 'bloomKnee' | 'liftR' | 'liftG' | 'liftB' | 'gainR' | 'gainG' | 'gainB'
 *   | 'gamma' | 'saturation' | 'contrast' | 'vignette' | 'blur' | 'band'} ParamKey
 * @typedef {Record<ParamKey, number>} ThemeParams
 * @typedef {{ x: number, y: number, z: number }} Vec3
 * @typedef {{ right: Vec3, up: Vec3 }} LightBasis
 * @typedef {import('three').WebGLRenderer} WebGLRenderer
 * @typedef {import('three').WebGLRenderTarget} WebGLRenderTarget
 * @typedef {{ tDiffuse: { value: import('three').Texture | null }, luminosityThreshold: { value: number }, smoothWidth: { value: number } }} HighPassUniforms
 * @typedef {object} BloomInternals UnrealBloomPass members three's typings do not declare
 * @property {import('three/addons/postprocessing/Pass.js').FullScreenQuad} _fsQuad
 * @property {import('three').Color} _oldClearColor
 * @property {number} _oldClearAlpha
 * @property {HighPassUniforms} highPassUniforms
 * @typedef {FoldedBloomPass & BloomInternals} BloomPass
 */

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
const freeze = value => {
    if (value && typeof value === 'object') { for (const item of Object.values(value)) freeze(item); Object.freeze(value); }
    return value;
};

export const POSTFX_QUALITIES = Object.freeze(['high', 'medium', 'low', 'off']);
const AUTO_LEVELS = ['high', 'medium', 'low'];
const DEFAULT_THEME = 'jardins';

// Per-theme look. bloom.threshold is where glow starts (linear, before tone mapping), bloom.knee how softly;
// only the light above the threshold glows, so lit surfaces stay clean and emissives (>~1.5) bloom.
// grade.lift tints the shadows (added), grade.gain tints the highlights (multiplied), contrast is a luminance S-curve.
// blur is the tilt-shift radius at the very top/bottom edge (fraction of the screen height), band the sharp middle zone.
export const POSTFX_THEMES = freeze({
    jardins: {
        bloom: { strength: 0.5, threshold: 0.92, radius: 0.6, knee: 0.35 },
        grade: { lift: [-0.004, 0.009, 0.006], gamma: 1.02, gain: [1.05, 1.02, 0.94], saturation: 1.14, contrast: 0.26 },
        vignette: 0.28, blur: 0.0042, band: 0.5
    },
    marees: {
        bloom: { strength: 0.48, threshold: 0.92, radius: 0.62, knee: 0.35 },
        grade: { lift: [-0.006, 0.007, 0.011], gamma: 1.02, gain: [1.08, 1.0, 0.88], saturation: 1.17, contrast: 0.24 },
        vignette: 0.28, blur: 0.0042, band: 0.5
    },
    orage: {
        bloom: { strength: 0.58, threshold: 0.85, radius: 0.66, knee: 0.35 },
        grade: { lift: [0.005, 0.004, 0.016], gamma: 1.04, gain: [0.95, 0.98, 1.1], saturation: 1.08, contrast: 0.26 },
        vignette: 0.36, blur: 0.0046, band: 0.48
    },
    galerie: {
        bloom: { strength: 0.52, threshold: 0.88, radius: 0.6, knee: 0.35 },
        grade: { lift: [0.006, 0.003, -0.002], gamma: 1.03, gain: [1.09, 1.0, 0.84], saturation: 1.12, contrast: 0.26 },
        vignette: 0.4, blur: 0.0038, band: 0.52
    }
});

// Light colours per theme. Intensities stay close to the shared brief (hemisphere 1.6, key 2.4, rim 1.2).
export const LIGHT_THEMES = freeze({
    jardins: { hemi: { sky: '#fbefc5', ground: '#2f6b5c', intensity: 1.6 }, key: { color: '#ffe2a0', intensity: 2.4 }, rim: { color: '#9fd8ff', intensity: 1.2 } },
    marees: { hemi: { sky: '#ffe9d2', ground: '#1f8a98', intensity: 1.6 }, key: { color: '#ffc58f', intensity: 2.4 }, rim: { color: '#8ff0ff', intensity: 1.3 } },
    orage: { hemi: { sky: '#8590dc', ground: '#191748', intensity: 1.3 }, key: { color: '#a3b6ff', intensity: 2.1 }, rim: { color: '#c0a6ff', intensity: 1.5 } },
    galerie: { hemi: { sky: '#e0b985', ground: '#3b2619', intensity: 1.45 }, key: { color: '#ffcf8c', intensity: 2.4 }, rim: { color: '#ffd9a8', intensity: 1.0 } }
});

/** @param {unknown} theme @returns {ThemeName} */
const themeName = theme => (typeof theme === 'string' && /** @type {Record<string, unknown>} */ (POSTFX_THEMES)[theme] ? /** @type {ThemeName} */ (theme) : DEFAULT_THEME);

// Flat numeric view of a theme so two themes can be blended without allocating.
/** @type {ParamKey[]} */
const PARAM_KEYS = ['bloomStrength', 'bloomThreshold', 'bloomRadius', 'bloomKnee', 'liftR', 'liftG', 'liftB', 'gainR', 'gainG', 'gainB', 'gamma', 'saturation', 'contrast', 'vignette', 'blur', 'band'];

/** @param {unknown} theme @param {ThemeParams} [out] @returns {ThemeParams} */
export function themeParams(theme, out = /** @type {ThemeParams} */ ({})) {
    const { bloom, grade, vignette, blur, band } = POSTFX_THEMES[themeName(theme)];
    out.bloomStrength = bloom.strength; out.bloomThreshold = bloom.threshold; out.bloomRadius = bloom.radius; out.bloomKnee = bloom.knee;
    out.liftR = grade.lift[0]; out.liftG = grade.lift[1]; out.liftB = grade.lift[2];
    out.gainR = grade.gain[0]; out.gainG = grade.gain[1]; out.gainB = grade.gain[2];
    out.gamma = grade.gamma; out.saturation = grade.saturation; out.contrast = grade.contrast;
    out.vignette = vignette; out.blur = blur; out.band = band;
    return out;
}

// Moves `current` toward `target` by fraction k (0..1); snaps when close. Returns true while still moving.
/** @param {ThemeParams} current @param {ThemeParams} target @param {number} k */
export function mixParams(current, target, k) {
    let moving = false;
    for (const key of PARAM_KEYS) {
        const delta = target[key] - current[key];
        if (k < 1 && Math.abs(delta) > 1e-5) { current[key] += delta * k; moving = true; } else current[key] = target[key];
    }
    return moving;
}

/** @param {WebGLRenderer} renderer */
export function configureRenderer(renderer) {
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
export const SHADOW = Object.freeze({ width: 40, height: 24, near: 1, far: 48, bias: -0.0004, normalBias: 0.045, radius: 2.5, maps: Object.freeze({ high: 2048, medium: 1024, low: 1024 }) });
const THEME_FADE = 0.8;

// Light-space right/up axes of a directional light looking along `forward` (world up is +Y).
/** @param {Vec3} forward @returns {LightBasis} */
export function lightBasis(forward) {
    const length = Math.hypot(forward.x, forward.y, forward.z) || 1;
    const f = { x: forward.x / length, y: forward.y / length, z: forward.z / length };
    // The shadow camera's axes: right = normalize(f x up), up' = right x f
    const rl = Math.hypot(f.z, f.x) || 1;
    const right = { x: -f.z / rl, y: 0, z: f.x / rl };
    const up = { x: right.y * f.z - right.z * f.y, y: right.z * f.x - right.x * f.z, z: right.x * f.y - right.y * f.x };
    return { right, up };
}

// Snaps a shadow-camera target to the shadow texel grid in light space so shadow edges do not crawl while the camera scrolls.
/** @param {Vec3} point @param {LightBasis} basis @param {number} texelX @param {number} texelY @param {Vec3} [out] */
export function snapToTexel(point, basis, texelX, texelY, out = { x: 0, y: 0, z: 0 }) {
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

/** @param {import('three').Scene} scene @param {{ theme?: string, shadowQuality?: string }} [options] */
export function createLightRig(scene, { theme = DEFAULT_THEME, shadowQuality = 'high' } = {}) {
    const hemi = new THREE.HemisphereLight('#fbefc5', '#385764', 1.6);
    const key = new THREE.DirectionalLight('#ffedc6', 2.4);
    const rim = new THREE.DirectionalLight('#9fd8ff', 1.2);
    key.position.set(KEY_OFFSET.x, KEY_OFFSET.y, KEY_OFFSET.z);
    key.target.position.set(0, 0, 0);
    rim.position.set(8, 6, -10);
    key.castShadow = true;
    const shadow = key.shadow;
    const camera = shadow.camera;
    camera.left = -SHADOW.width / 2; camera.right = SHADOW.width / 2; camera.top = SHADOW.height / 2; camera.bottom = -SHADOW.height / 2;
    camera.near = SHADOW.near; camera.far = SHADOW.far; camera.updateProjectionMatrix();
    shadow.bias = SHADOW.bias; shadow.normalBias = SHADOW.normalBias; shadow.radius = SHADOW.radius;
    shadow.mapSize.set(SHADOW.maps.high, SHADOW.maps.high);
    scene.add(hemi, key, key.target, rim);

    const basis = lightBasis({ x: -KEY_OFFSET.x, y: -KEY_OFFSET.y, z: -KEY_OFFSET.z });
    const snapped = { x: 0, y: 0, z: 0 };
    const focus = { x: 0, y: 0, z: 0 };
    let texel = SHADOW.width / SHADOW.maps.high; let texelY = SHADOW.height / SHADOW.maps.high;

    // Theme fade: colours and intensities blend from -> to over THEME_FADE seconds, driven by the `time` given to update().
    const colors = [hemi.color, hemi.groundColor, key.color, rim.color];
    const fromColors = colors.map(() => new THREE.Color()); const toColors = colors.map(() => new THREE.Color());
    const lights = [hemi, key, rim];
    const fromIntensity = [0, 0, 0]; const toIntensity = [0, 0, 0];
    let progress = 1; let lastTime = NaN; let name = themeName(theme);
    const blend = () => {
        const eased = progress * progress * (3 - 2 * progress);
        for (let index = 0; index < colors.length; index++) colors[index].lerpColors(fromColors[index], toColors[index], eased);
        for (let index = 0; index < lights.length; index++) lights[index].intensity = fromIntensity[index] + (toIntensity[index] - fromIntensity[index]) * eased;
    };
    /** @param {ThemeName} next @param {boolean} snap */
    const retint = (next, snap) => {
        const t = LIGHT_THEMES[next];
        name = next;
        for (let index = 0; index < colors.length; index++) fromColors[index].copy(colors[index]);
        for (let index = 0; index < lights.length; index++) fromIntensity[index] = lights[index].intensity;
        toColors[0].set(t.hemi.sky); toColors[1].set(t.hemi.ground); toColors[2].set(t.key.color); toColors[3].set(t.rim.color);
        toIntensity[0] = t.hemi.intensity; toIntensity[1] = t.key.intensity; toIntensity[2] = t.rim.intensity;
        progress = snap ? 1 : 0;
        blend();
    };
    retint(name, true);

    /** @param {string} quality */
    const setShadowQuality = quality => {
        const size = /** @type {Readonly<Record<string, number | undefined>>} */ (SHADOW.maps)[quality];
        key.castShadow = quality !== 'off' && Boolean(size);
        if (!size || shadow.mapSize.x === size) return;
        shadow.mapSize.set(size, size);
        texel = SHADOW.width / size; texelY = SHADOW.height / size;
        if (shadow.map) { shadow.map.dispose(); shadow.map = null; }
    };
    setShadowQuality(shadowQuality);

    return {
        hemi, key, rim,
        // cameraX/cameraY: the point the camera looks at. The shadow frustum follows it, snapped to the shadow texel grid.
        /** @param {{ cameraX?: number, cameraY?: number, time?: number }} [options] */
        update({ cameraX = 0, cameraY = 0, time = NaN } = {}) {
            focus.x = cameraX; focus.y = cameraY; focus.z = 0;
            snapToTexel(focus, basis, texel, texelY, snapped);
            key.target.position.set(snapped.x, snapped.y, snapped.z);
            key.position.set(snapped.x + KEY_OFFSET.x, snapped.y + KEY_OFFSET.y, snapped.z + KEY_OFFSET.z);
            if (progress < 1) {
                const dt = Number.isFinite(time) && Number.isFinite(lastTime) ? Math.min(Math.max(time - lastTime, 0), 0.1) : 1 / 60;
                progress = Math.min(1, progress + dt / THEME_FADE);
                blend();
            }
            if (Number.isFinite(time)) lastTime = time;
        },
        // Fades to the theme's light colours (snap = true applies them at once).
        /** @param {string} next @param {boolean} [snap] */
        setTheme(next, snap = false) { const target = themeName(next); if (target !== name || progress < 1) retint(target, snap); },
        // 'high' 2048, 'medium' / 'low' 1024, 'off' no shadows.
        setShadowQuality,
        dispose() {
            scene.remove(hemi, key, key.target, rim);
            key.dispose();
            hemi.dispose?.(); rim.dispose?.();
        }
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Grade pass: tilt-shift softening -> saturation -> S-curve -> split tone -> gamma -> vignette (linear HDR, before OutputPass)
// ---------------------------------------------------------------------------------------------------------------------

const GRADE_SHADER = {
    name: 'JourneyGrade',
    uniforms: {
        tDiffuse: { value: null }, tBloom: { value: null }, uBloomOn: { value: 0 },
        uLift: { value: new THREE.Vector3(0, 0, 0) },
        uGain: { value: new THREE.Vector3(1, 1, 1) },
        uGamma: { value: 1 }, uSat: { value: 1 }, uContrast: { value: 0 }, uVignette: { value: 0 },
        uBlur: { value: 0 }, uBand: { value: 0.5 }, uAspect: { value: 1.6 }, uGrain: { value: 0 }, uTime: { value: 0 }
    },
    vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse;
        uniform sampler2D tBloom;
        uniform float uBloomOn;
        uniform vec3 uLift;
        uniform vec3 uGain;
        uniform float uGamma;
        uniform float uSat;
        uniform float uContrast;
        uniform float uVignette;
        uniform float uBlur;
        uniform float uBand;
        uniform float uAspect;
        uniform float uGrain;
        uniform float uTime;
        varying vec2 vUv;

        const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
        // 8 taps on a golden-angle spiral (unit disc), plus the centre tap.
        const vec2 TAPS[8] = vec2[8](
            vec2(0.2500, 0.0000), vec2(-0.3193, 0.2925), vec2(0.0489, -0.5569), vec2(0.4024, 0.5249),
            vec2(-0.7385, -0.1306), vec2(0.6996, -0.4450), vec2(-0.2340, 0.8705), vec2(-0.4463, -0.8593));

        vec3 sceneColor(out float alpha) {
            vec4 centre = texture2D(tDiffuse, vUv);
            alpha = centre.a;
            // Tilt-shift feel: the screen centre stays crisp, the top and bottom edges soften.
            float edge = smoothstep(uBand, 1.0, abs(vUv.y - 0.5) * 2.0);
            float radius = uBlur * edge * edge;
            if (radius < 0.00012) return centre.rgb;
            vec3 sum = centre.rgb;
            for (int i = 0; i < 8; i++) sum += texture2D(tDiffuse, vUv + TAPS[i] * vec2(radius / uAspect, radius)).rgb;
            return sum / 9.0;
        }

        void main() {
            float alpha;
            vec3 c = sceneColor(alpha);
            if (uBloomOn > 0.5) c += texture2D(tBloom, vUv).rgb;
            c = max(c, vec3(0.0));
            float l = dot(c, LUMA);
            c = mix(vec3(l), c, uSat);
            // Gentle S-curve on perceptual luminance (hue preserving, highlights above 1.0 untouched).
            float p = sqrt(l);
            float t = min(p, 1.0);
            float p2 = p + (t * t * (3.0 - 2.0 * t) - t) * uContrast;
            c *= (p2 * p2) / max(l, 0.0001);
            // Split tone: cool lift in the shadows, warm gain in the highlights.
            l = dot(c, LUMA);
            c += uLift * (1.0 - smoothstep(0.0, 0.25, l));
            c *= mix(vec3(1.0), uGain, smoothstep(0.25, 1.2, l));
            c = pow(max(c, vec3(0.0)), vec3(1.0 / uGamma));
            // Soft oval vignette.
            vec2 q = (vUv - 0.5) * vec2(2.0, 1.8);
            c *= 1.0 - uVignette * smoothstep(0.45, 1.1, length(q) * 0.7071);
            if (uGrain > 0.0) c *= 1.0 + (fract(sin(dot(vUv * vec2(1731.7, 913.3) + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uGrain;
            gl_FragColor = vec4(c, alpha);
        }`
};

// Replaces the stock luminosity high-pass: only the part of a pixel above the threshold feeds the bloom (soft knee).
const BRIGHT_PASS = /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float luminosityThreshold;
    uniform float smoothWidth;
    varying vec2 vUv;
    void main() {
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float knee = max(smoothWidth, 0.0001);
        float soft = clamp(l - luminosityThreshold + knee, 0.0, 2.0 * knee);
        soft = soft * soft / (4.0 * knee);
        gl_FragColor = vec4(c * (max(soft, l - luminosityThreshold) / max(l, 0.0001)), 1.0);
    }`;

// UnrealBloomPass that stops after compositing the mips: the glow stays in `texture` and the grade pass adds it. The stock pass
// blends it additively back over the (multisampled, half-float) scene target, which costs a full-screen blend plus a second MSAA resolve.
class FoldedBloomPass extends UnrealBloomPass {
    get texture() { return this.renderTargetsHorizontal[0].texture; }

    /** @param {WebGLRenderer} renderer @param {WebGLRenderTarget} writeBuffer @param {WebGLRenderTarget} readBuffer */
    render(renderer, writeBuffer, readBuffer) {
        const self = /** @type {this & BloomInternals} */ (this);
        const blurDirection = /** @type {typeof UnrealBloomPass & { BlurDirectionX: import('three').Vector2, BlurDirectionY: import('three').Vector2 }} */ (UnrealBloomPass);
        renderer.getClearColor(self._oldClearColor);
        self._oldClearAlpha = renderer.getClearAlpha();
        const oldAutoClear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.setClearColor(self.clearColor, 0);
        self.highPassUniforms.tDiffuse.value = readBuffer.texture;
        self.highPassUniforms.luminosityThreshold.value = self.threshold;
        self._fsQuad.material = self.materialHighPassFilter;
        renderer.setRenderTarget(self.renderTargetBright);
        renderer.clear();
        self._fsQuad.render(renderer);
        let input = self.renderTargetBright;
        for (let index = 0; index < self.nMips; index++) {
            const material = self.separableBlurMaterials[index];
            self._fsQuad.material = material;
            material.uniforms.colorTexture.value = input.texture;
            material.uniforms.direction.value = blurDirection.BlurDirectionX;
            renderer.setRenderTarget(self.renderTargetsHorizontal[index]);
            renderer.clear();
            self._fsQuad.render(renderer);
            material.uniforms.colorTexture.value = self.renderTargetsHorizontal[index].texture;
            material.uniforms.direction.value = blurDirection.BlurDirectionY;
            renderer.setRenderTarget(self.renderTargetsVertical[index]);
            renderer.clear();
            self._fsQuad.render(renderer);
            input = self.renderTargetsVertical[index];
        }
        self._fsQuad.material = self.compositeMaterial;
        self.compositeMaterial.uniforms.bloomStrength.value = self.strength;
        self.compositeMaterial.uniforms.bloomRadius.value = self.radius;
        self.compositeMaterial.uniforms.bloomTintColors.value = self.bloomTintColors;
        renderer.setRenderTarget(self.renderTargetsHorizontal[0]);
        renderer.clear();
        self._fsQuad.render(renderer);
        renderer.setClearColor(self._oldClearColor, self._oldClearAlpha);
        renderer.autoClear = oldAutoClear;
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Post chain
// ---------------------------------------------------------------------------------------------------------------------

// Samples of the scene target: dense screens (pixel ratio >= 1.5) need fewer, and each level costs ~1.5 ms per 4 MP on a fast GPU.
/** @param {string} level @param {number} pixelRatio */
export const msaaSamples = (level, pixelRatio) => (level === 'high' ? (pixelRatio < 1.5 ? 4 : 2) : level === 'medium' ? (pixelRatio < 1.5 ? 2 : 0) : 0);
const BREATH = { rate: 1.3, depth: 0.05 };

/** @param {WebGLRenderer} renderer @param {import('three').Scene} scene @param {import('three').Camera} camera @param {{ quality?: string, theme?: string }} [options] */
export function createPostFx(renderer, scene, camera, { quality = 'high', theme = DEFAULT_THEME } = {}) {
    let level = POSTFX_QUALITIES.includes(quality) ? quality : 'high';
    const size = renderer.getSize(new THREE.Vector2());
    let cssWidth = Math.max(1, size.x); let cssHeight = Math.max(1, size.y);
    /** @type {EffectComposer | null} */
    let composer = null;
    /** @type {RenderPass | null} */
    let renderPass = null;
    /** @type {BloomPass | null} */
    let bloomPass = null;
    /** @type {ShaderPass | null} */
    let gradePass = null;
    /** @type {OutputPass | null} */
    let outputPass = null;
    /** @type {WebGLRenderTarget | null} */
    let sceneTarget = null;
    let failed = false; let disposed = false; let reduced = false; let time = 0; let grain = 0; let pixelRatio = renderer.getPixelRatio();
    const current = themeParams(theme); const target = themeParams(theme);

    // Every part is created together by build() (before applyQuality / resize / writeUniforms run) and cleared together by teardown().
    /**
     * @template T
     * @param {T | null} part
     * @returns {T}
     */
    const built = part => {
        if (part === null) throw new TypeError('PostFx chain is not built');
        return part;
    };

    const resize = () => {
        if (!composer) return;
        const ratio = renderer.getPixelRatio();
        if (ratio !== pixelRatio) { pixelRatio = ratio; composer.setPixelRatio(ratio); }
        composer.setSize(cssWidth, cssHeight);
        // Medium: bloom works at half the composer resolution (a quarter of the pixels internally).
        if (level === 'medium') built(bloomPass).setSize(Math.max(2, Math.round(cssWidth * ratio * 0.5)), Math.max(2, Math.round(cssHeight * ratio * 0.5)));
        built(gradePass).uniforms.uAspect.value = cssWidth / cssHeight;
    };

    const applyQuality = () => {
        if (!composer) return;
        const samples = Math.min(msaaSamples(level, renderer.getPixelRatio()), renderer.capabilities.maxSamples || 0);
        const scene2 = built(sceneTarget);
        if (scene2.samples !== samples) { scene2.samples = samples; scene2.dispose(); }
        built(bloomPass).enabled = level === 'high' || level === 'medium';
        resize();
    };

    /** @returns {EffectComposer} */
    const build = () => {
        // The scene colour lives in a half-float target (HDR before tone mapping); only the target RenderPass draws into is multisampled.
        const base = new THREE.WebGLRenderTarget(cssWidth, cssHeight, { type: THREE.HalfFloatType });
        composer = new EffectComposer(renderer, base);
        pixelRatio = renderer.getPixelRatio();
        sceneTarget = composer.renderTarget2;
        renderPass = new RenderPass(scene, camera);
        bloomPass = /** @type {BloomPass} */ (new FoldedBloomPass(new THREE.Vector2(cssWidth, cssHeight), current.bloomStrength, current.bloomRadius, current.bloomThreshold));
        bloomPass.materialHighPassFilter.fragmentShader = BRIGHT_PASS;
        bloomPass.materialHighPassFilter.needsUpdate = true;
        gradePass = new ShaderPass(GRADE_SHADER);
        gradePass.uniforms.tBloom.value = bloomPass.texture;
        outputPass = new OutputPass();
        composer.addPass(renderPass); composer.addPass(bloomPass); composer.addPass(gradePass); composer.addPass(outputPass);
        applyQuality();
        return composer;
    };

    const teardown = () => {
        if (!composer) return;
        for (const pass of [renderPass, bloomPass, gradePass, outputPass]) pass?.dispose?.();
        composer.dispose();
        composer = renderPass = bloomPass = gradePass = outputPass = sceneTarget = null;
    };

    const plain = () => { renderer.setRenderTarget(null); renderer.render(scene, camera); };

    const writeUniforms = () => {
        const bloom = built(bloomPass), grade = built(gradePass);
        const breath = reduced ? 1 : 1 + BREATH.depth * Math.sin(time * BREATH.rate);
        bloom.strength = current.bloomStrength * breath;
        bloom.radius = current.bloomRadius;
        bloom.threshold = current.bloomThreshold;
        bloom.highPassUniforms.smoothWidth.value = current.bloomKnee;
        const u = grade.uniforms;
        u.uLift.value.set(current.liftR, current.liftG, current.liftB);
        u.uGain.value.set(current.gainR, current.gainG, current.gainB);
        u.uGamma.value = current.gamma; u.uSat.value = current.saturation; u.uContrast.value = current.contrast;
        u.uVignette.value = current.vignette; u.uBand.value = current.band;
        u.uBlur.value = level === 'low' ? 0 : current.blur; u.uBloomOn.value = bloom.enabled ? 1 : 0;
        u.uGrain.value = grain; u.uTime.value = reduced ? 0 : time % 64;
    };

    return {
        // dt in seconds. Returns true when the post chain drew the frame, false for the plain fallback render.
        /** @param {number} [dt] */
        render(dt = 1 / 60) {
            if (disposed) return false;
            if (level === 'off' || failed) { plain(); return false; }
            try {
                const chain = composer ?? build();
                dt = Math.min(Math.max(dt, 0), 0.1);
                time += dt;
                mixParams(current, target, reduced ? 1 : 1 - Math.exp(-dt * 3.5));
                writeUniforms();
                if (chain.readBuffer !== sceneTarget) chain.swapBuffers();
                chain.render(dt);
                return true;
            } catch {
                failed = true; teardown();
                try { plain(); } catch { /* the game loop must never see a render error from here */ }
                return false;
            }
        },
        // CSS pixels; also sizes the renderer (updateStyle = false) and rebuilds the targets at the renderer's pixel ratio.
        /** @param {number} width @param {number} height */
        setSize(width, height) {
            cssWidth = Math.max(1, width); cssHeight = Math.max(1, height);
            renderer.setSize(cssWidth, cssHeight, false);
            try { applyQuality(); } catch { failed = true; teardown(); }
        },
        /** @param {string} next */
        setQuality(next) {
            if (!POSTFX_QUALITIES.includes(next) || next === level) return;
            level = next;
            if (level === 'off') { teardown(); return; }
            try { applyQuality(); } catch { failed = true; teardown(); }
        },
        /** @param {string} next @param {boolean} [snap] */
        setTheme(next, snap = false) {
            themeParams(next, target);
            if (snap) themeParams(next, current);
        },
        /** @param {unknown} value */
        setReducedMotion(value) { reduced = Boolean(value); },
        // Optional static/animated film grain, 0 (default) .. ~0.08; animation stops under reduced motion.
        /** @param {unknown} amount */
        setGrain(amount) { grain = Math.max(0, Math.min(0.15, Number(amount) || 0)); },
        // Diagnostics: the live composer and passes (null until the first non-'off' frame).
        inspect() { return { composer, renderPass, bloomPass, gradePass, outputPass, sceneTarget }; },
        get quality() { return level; },
        get failed() { return failed; },
        dispose() { if (disposed) return; disposed = true; teardown(); }
    };
}

// ---------------------------------------------------------------------------------------------------------------------
// Automatic quality
// ---------------------------------------------------------------------------------------------------------------------

export const AUTO_QUALITY = Object.freeze({ downMs: 22, upMs: 12, downFrames: 30, upFrames: 120 });
const sorted = new Float64Array(AUTO_QUALITY.downFrames);

// Pure. `frameMs` = recent frame times, oldest first. Steps down one level when the median of the last 30 frames is above
// 22 ms, up one level only after 120 consecutive frames under 12 ms. Never goes to 'off', never leaves 'off', clamps at high/low.
/** @param {{ current: string, frameMs?: ArrayLike<number> | null }} options @returns {string} */
export function autoQuality({ current, frameMs }) {
    const index = AUTO_LEVELS.indexOf(current);
    if (index < 0 || !frameMs) return current;
    const count = frameMs.length;
    const { downFrames, upFrames, downMs, upMs } = AUTO_QUALITY;
    if (count >= downFrames) {
        for (let item = 0; item < downFrames; item++) { const value = frameMs[count - downFrames + item]; sorted[item] = Number.isFinite(value) ? value : downMs; }
        sorted.sort();
        const median = (sorted[downFrames / 2 - 1] + sorted[downFrames / 2]) / 2;
        if (median > downMs) return AUTO_LEVELS[Math.min(index + 1, AUTO_LEVELS.length - 1)];
    }
    if (count >= upFrames) {
        let calm = true;
        for (let item = count - upFrames; item < count; item++) if (!(frameMs[item] < upMs)) { calm = false; break; }
        if (calm) return AUTO_LEVELS[Math.max(index - 1, 0)];
    }
    return current;
}

// Stateful wrapper that makes autoQuality flap-proof: the window is cleared after every change (decisions need fresh frames),
// stalls are capped at 250 ms, and a step up that has to be undone soon after blocks further steps up for longer each time.
/** @param {{ quality?: string, onChange?: (quality: string) => void }} [options] */
export function createQualityGovernor({ quality = 'high', onChange } = {}) {
    let current = AUTO_LEVELS.includes(quality) ? quality : 'high';
    /** @type {number[]} */
    const frames = [];
    let pushes = 0; let lastUp = -Infinity; let blockedUntil = 0; let failures = 0;
    return {
        get quality() { return current; },
        // Feed one frame time (ms); returns the (possibly new) quality.
        /** @param {number} ms */
        push(ms) {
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
            else if (pushes - lastUp < 900) { failures++; blockedUntil = pushes + 1800 * failures; }
            current = next; frames.length = 0;
            onChange?.(current);
            return current;
        },
        /** @param {string} next */
        reset(next) { if (AUTO_LEVELS.includes(next)) current = next; frames.length = 0; }
    };
}
