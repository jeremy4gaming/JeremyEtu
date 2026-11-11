// Rig d'éclairage : hémisphère, clé projetant les ombres et contre-jour, reteintés par thème avec un court fondu,
// et un frustum d'ombre qui suit la caméra sur la grille des texels. Les helpers purs (base, accrochage) sont testés en node.
import * as THREE from 'three/webgpu';
import type { Scene } from 'three/webgpu';
import { DEFAULT_THEME, LIGHT_THEMES, themeName } from './Themes.ts';
import type { ThemeName } from './Themes.ts';

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}
export interface LightBasis {
    right: Vec3;
    up: Vec3;
}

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

function configureShadow(key: THREE.DirectionalLight) {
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
}

// Theme fade: colours and intensities blend from -> to over THEME_FADE seconds, driven by the `time` given to update().
function createThemeFade(
    hemi: THREE.HemisphereLight,
    key: THREE.DirectionalLight,
    rim: THREE.DirectionalLight,
    initial: ThemeName
) {
    const colorChannel = (live: THREE.Color) => ({ live, from: new THREE.Color(), to: new THREE.Color() });
    const lightLevel = (light: THREE.Light) => ({ light, from: 0, to: 0 });
    const sky = colorChannel(hemi.color);
    const ground = colorChannel(hemi.groundColor);
    const keyColor = colorChannel(key.color);
    const rimColor = colorChannel(rim.color);
    const colors = [sky, ground, keyColor, rimColor];
    const hemiLevel = lightLevel(hemi);
    const keyLevel = lightLevel(key);
    const rimLevel = lightLevel(rim);
    const lights = [hemiLevel, keyLevel, rimLevel];
    let progress = 1;
    let lastTime = NaN;
    let name = initial;
    const blend = () => {
        const eased = progress * progress * (3 - 2 * progress);
        for (const { live, from, to } of colors) live.lerpColors(from, to, eased);
        for (const { light, from, to } of lights) light.intensity = from + (to - from) * eased;
    };
    const retint = (next: ThemeName, snap: boolean) => {
        const t = LIGHT_THEMES[next];
        name = next;
        for (const color of colors) color.from.copy(color.live);
        for (const level of lights) level.from = level.light.intensity;
        sky.to.set(t.hemi.sky);
        ground.to.set(t.hemi.ground);
        keyColor.to.set(t.key.color);
        rimColor.to.set(t.rim.color);
        hemiLevel.to = t.hemi.intensity;
        keyLevel.to = t.key.intensity;
        rimLevel.to = t.rim.intensity;
        progress = snap ? 1 : 0;
        blend();
    };
    retint(name, true);
    return {
        // Fait avancer le fondu du temps écoulé depuis le dernier appel (1/60 s au premier), plafonné à 0,1 s par pas.
        step(time: number) {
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
        set(next: string, snap: boolean = false) {
            const target = themeName(next);
            if (target !== name || progress < 1) retint(target, snap);
        },
    };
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
    configureShadow(key);
    scene.add(hemi, key, key.target, rim);

    const basis = lightBasis({ x: -KEY_OFFSET.x, y: -KEY_OFFSET.y, z: -KEY_OFFSET.z });
    const snapped = { x: 0, y: 0, z: 0 };
    const focus = { x: 0, y: 0, z: 0 };
    let texel = SHADOW.width / SHADOW.maps.high;
    let texelY = SHADOW.height / SHADOW.maps.high;
    const fade = createThemeFade(hemi, key, rim, themeName(theme));

    const setShadowQuality = (quality: string) => {
        const shadow = key.shadow;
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
            fade.step(time);
        },
        // Fades to the theme's light colours (snap = true applies them at once).
        setTheme(next: string, snap: boolean = false) {
            fade.set(next, snap);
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
