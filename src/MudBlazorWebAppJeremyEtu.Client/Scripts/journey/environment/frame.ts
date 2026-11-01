// Mise à jour par frame de l'environnement : horloge, lumières, brouillard et ajustement de vue (plan du ciel et boîte d'ombre).
import * as THREE from 'three/webgpu';
import {
    advanceTimeOverride,
    applyTimeOverride,
    createTimeOverride,
    dayCycle,
    horizonColor,
    setTimeTarget,
    shadowHalfWidth,
    skyPlaneScale,
} from '../TimeOfDay.ts';
import type { Landscape } from './landscape.ts';
import type { GroundSurfaces } from './ground.ts';
import type { Transition } from './transition.ts';
import type { Weather } from './weather.ts';
import type { Look, ViewCamera } from './types.ts';
import type { SharedUniforms, SkyLookUniforms } from './uniforms.ts';

export interface FrameDeps {
    bottom: THREE.Color;
    fogColor: THREE.Color;
    lookA: Look;
    lookB: Look;
    shared: SharedUniforms;
    skyLook: SkyLookUniforms;
    skyMesh: THREE.Mesh;
    aspect: { value: number };
    sunlight: THREE.DirectionalLight;
    hemisphere: THREE.HemisphereLight;
    transition: Transition;
    weather: Weather;
    landscape: Landscape;
    ground: GroundSurfaces;
}

export function createFrame(deps: FrameDeps) {
    const { bottom, fogColor, lookA, lookB, shared, skyLook, skyMesh, aspect, sunlight, hemisphere } = deps;
    const { transition, weather, landscape, ground } = deps;
    const { mixed } = transition;
    // Allocation-free per-frame state: the clock factors, the fog colour (a CPU
    // copy of the sky at the horizon) and the blended horizon base colour.
    const clock = { t: 0, cycle: 0, sunset: 0, night: 0, dawn: 0 };
    const horizonBase = bottom.clone();
    // `?debug` only: clock offset in world units (QA: force night, dawn, cycle 2).
    const debugClock = { offset: 0 };
    const timeOverride = createTimeOverride();
    let updates = 0;

    // Flow V4 (CameraAgent): per frame, the sky plane covers the zoomed
    // orthographic frustum (TimeOfDay.skyPlaneScale) and the sun shadow box the
    // visible width. Only touches three objects when the zoom / aspect changed.
    // Returns the x the shadow box centres on (the view centre, else `distance`).
    const skyFit = { x: 0, y: 0, zoom: 0, left: 0, top: 0, shadow: 18 };
    function fitView(camera: ViewCamera | null | undefined, distance: number) {
        if (!camera?.isOrthographicCamera) return distance;
        const zoom = camera.zoom || 1;
        if (zoom !== skyFit.zoom || camera.left !== skyFit.left || camera.top !== skyFit.top) {
            skyFit.zoom = zoom;
            skyFit.left = camera.left;
            skyFit.top = camera.top;
            skyPlaneScale(camera.left, camera.right, camera.top, camera.bottom, zoom, skyFit);
            skyMesh.scale.set(skyFit.x, skyFit.y, 1);
            const half = shadowHalfWidth(2 * skyFit.x);
            if (Math.abs(half - skyFit.shadow) > 0.25) {
                skyFit.shadow = half;
                sunlight.shadow.camera.left = -half;
                sunlight.shadow.camera.right = half;
                sunlight.shadow.camera.updateProjectionMatrix();
            }
        }
        return camera.position.x;
    }

    // Voyage chapters: 'aube' | 'jour' | 'crépuscule' | 'nuit' | 'aube retrouvée'
    // or null (distance clock). Eased over TIME_EASE_SECONDS; snaps before the
    // first frame or with { immediate: true }.
    function setTimeOverride(time: string | null | undefined, options?: { immediate?: boolean }) {
        setTimeTarget(timeOverride, time ?? null, updates === 0 || options?.immediate === true);
    }

    // `camera` (optional) is the scene camera: the fog of its parent scene
    // follows the sky. `scene` (optional) takes precedence when passed.
    function update(deltaTime: number, distance: number, camera?: ViewCamera | null, scene?: THREE.Scene | null) {
        updates++;
        shared.time.value += deltaTime;
        transition.advance(deltaTime);
        // Caps are 1 outside the ruins, i.e. the historical cycle unchanged.
        const sunsetCap = mixed.sunsetCap,
            nightCap = mixed.nightCap;
        dayCycle(distance + debugClock.offset, sunsetCap, nightCap, clock);
        if (timeOverride.progress < 1 || timeOverride.mix > 0) {
            advanceTimeOverride(timeOverride, deltaTime);
            applyTimeOverride(timeOverride, clock, sunsetCap, nightCap);
        }
        const sunsetLevel = clock.sunset,
            nightFactor = clock.night,
            dawnLevel = clock.dawn;
        shared.sunsetFactor.value = sunsetLevel;
        shared.nightFactor.value = nightFactor;
        shared.dawnFactor.value = dawnLevel;
        // Flow V4: the shadow box follows the view centre (the camera leads the
        // rider) and widens with the zoom; the light direction is unchanged.
        const shadowX = fitView(camera, distance);
        sunlight.position.x = shadowX - 12;
        sunlight.target.position.x = shadowX;
        // Dawn lights like a sunset (a low, dimmer sun); it is 0 before 3255 u.
        sunlight.position.y = 18 - sunsetLevel * 10 - nightFactor * 6 - dawnLevel * 10;
        sunlight.intensity =
            shared.sunIntensity.value *
            (1 - sunsetLevel * 0.225 - nightFactor * 0.575 - dawnLevel * 0.225) *
            mixed.directionalScale;
        hemisphere.intensity = mixed.hemisphereBase - nightFactor * 0.7;
        shared.sunDirection.value.copy(sunlight.position).sub(sunlight.target.position).normalize();
        // Fog fades distant layers toward the current horizon (day: exactly
        // level.skyBottom as before; night: the night sky), not the day colour.
        horizonBase.copy(lookA.bottom).lerp(lookB.bottom, skyLook.blend.value);
        horizonColor(fogColor, horizonBase, sunsetLevel, dawnLevel, nightFactor);
        weather.applyWeather(nightFactor);
        landscape.updateParallax(camera, distance);
        const parent = camera?.parent as
            (THREE.Object3D & { isScene?: boolean; fog?: THREE.Fog | THREE.FogExp2 | null }) | null | undefined;
        const fog = scene?.fog ?? (parent?.isScene ? parent.fog : null);
        if (fog?.color) fog.color.copy(fogColor);
        ground.rebasePattern(distance);
    }

    // The plane lives in camera space; its extent must cover the orthographic frustum.
    function resize(width: number, canvasHeight: number) {
        const viewHeight = width < 700 && width / canvasHeight < 0.85 ? 17.25 : width < 700 ? 15 : 18;
        skyMesh.scale.set((viewHeight * width) / Math.max(canvasHeight, 1) / 2, viewHeight / 2, 1);
        aspect.value = width / Math.max(canvasHeight, 1);
        // Resting size until the next update() refits it to the camera's zoom.
        skyFit.zoom = 0;
    }

    return { clock, fogColor, debugClock, timeOverride, setTimeOverride, update, resize };
}
