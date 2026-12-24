// The sky dome: gradient of the A/B palette, clouds, stars, sun or moon, storm front and mist.
import * as THREE from 'three/webgpu';
import {
    Fn,
    If,
    exp,
    float,
    uv,
    vec2,
    vec3,
    sin,
    length,
    smoothstep,
    mix,
    floor,
    fract,
    dot,
    step,
    uniform,
} from 'three/tsl';
import { DAWN_HUE, HORIZON_TINT, NIGHT_HUE, NIGHT_TINT, SUNSET_HUE } from '../time-of-day.ts';
import { RUINS_LIGHT } from './tuning.ts';
import type { SharedUniforms, SkyLookUniforms, WeatherUniforms } from './uniforms.ts';
import { required } from '../../shared/required.ts';

// The sky dome. Returns its material and its mesh, and the aspect uniform that resize() writes.
export function createSkyDome(
    skyAsset: THREE.Object3D,
    shared: SharedUniforms,
    weatherLook: WeatherUniforms,
    skyLook: SkyLookUniforms
) {
    const skyMaterial = new THREE.MeshBasicNodeMaterial({ depthWrite: false, fog: false, side: THREE.DoubleSide });
    const coordinates = uv();
    const aspect = uniform(1);
    const height = coordinates.y;
    // mix(A, B, 0) is exactly A: blend 0 keeps today's pixels.
    const skyTop = mix(skyLook.topA, skyLook.topB, skyLook.blend);
    const skyBottom = mix(skyLook.bottomA, skyLook.bottomB, skyLook.blend);
    const sky = mix(skyBottom, skyTop, smoothstep(0.12, 0.88, height));
    // Horizon glow mask shared by sunset and dawn (horizonColor of time-of-day.ts is
    // the CPU copy of this chain at the horizon, used for the fog).
    const horizon = smoothstep(0.1, 0.8, height).oneMinus();
    const sunset = horizon.mul(shared.sunsetFactor);
    const dusk = mix(sky, vec3(...SUNSET_HUE), sunset.mul(HORIZON_TINT));
    const dawn = mix(dusk, vec3(...DAWN_HUE), horizon.mul(shared.dawnFactor).mul(HORIZON_TINT));
    const night = mix(dawn, vec3(...NIGHT_HUE), shared.nightFactor.mul(NIGHT_TINT));
    const sunHeight = float(0.78)
        .sub(shared.sunsetFactor.mul(0.28))
        .sub(shared.nightFactor.mul(0.43))
        .sub(shared.dawnFactor.mul(0.28));
    const sunDistance = length(coordinates.sub(vec2(0.74, sunHeight)).mul(vec2(aspect, 1)));
    // Two slanted, gently warped frequencies make long painted cloud strokes,
    // rather than screen-wide horizontal stripes or a scrolling noise texture.
    // Keep them in the middle sky, off the horizon, zenith HUD and solar disc.
    const drift = shared.time.mul(0.009);
    const sweep = coordinates.x.mul(aspect);
    const bend = sin(sweep.mul(3.1).add(drift)).mul(0.65);
    const broad = sin(height.mul(18).add(sweep.mul(2.2)).add(bend).sub(drift));
    const detail = sin(height.mul(43).add(sweep.mul(4.6)).add(bend.mul(1.7)).sub(drift.mul(1.3)));
    // Moonlit ruins keep the sky clear: cloudScale .5 (half strength, never removed).
    const cloudEnvelope = smoothstep(0.35, 0.5, height)
        .mul(smoothstep(0.88, 0.73, height))
        .mul(smoothstep(0.13, 0.28, sunDistance))
        .mul(shared.nightFactor.mul(0.62).oneMinus())
        .mul(skyLook.cloudScale);
    const cloudShadow = smoothstep(0.12, 0.76, broad.add(detail.mul(0.18))).mul(cloudEnvelope);
    const cloudEdge = smoothstep(0.5, 0.86, detail)
        .mul(smoothstep(0.05, 0.62, broad))
        .mul(cloudEnvelope);
    const solarFade = shared.nightFactor.oneMinus();
    // Bright against the disc, then a long faint tail: an even halo would turn the blue of the sky into a grey stain.
    const corona = exp(sunDistance.mul(-11))
        .mul(0.42)
        .mul(smoothstep(0.55, 0.2, sunDistance));
    const disc = smoothstep(0.034, 0.029, sunDistance).mul(0.65);
    // Palette-derived shade and narrow warm edges stay behind white HUD text;
    // subtract no light from the sun and retain the original day/night gradient.
    // `skyColor` (which reads sunDistance, sweep and cloudShadow) must stay the
    // first operand of the final sum below, so those shared temporaries are
    // assigned before the star branch reads them.
    const skyColor = mix(mix(night, skyTop, cloudShadow.mul(0.32)), skyBottom, cloudEdge.mul(0.075));
    // Shader stars: one hashed cell per ~1/96 screen height, ~1.5 % lit, a
    // jittered soft point per lit cell. Screen-space and camera-attached, so
    // they never crawl; banded above the terrain and below the HUD, hidden by
    // the moon halo and clouds. No texture, no draw call. Behind a coherent
    // uniform branch, so skies without stars (starAmount 0) skip the ~20 ALU.
    const starLight = Fn(() => {
        const light = float(0).toVar();
        If(skyLook.starAmount.greaterThan(0), () => {
            const starGrid = vec2(sweep, height).mul(96);
            const cell = floor(starGrid);
            const seed = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453));
            // Lit cells have seed in [0.985, 1): re-spread that range for jitter.
            const rank = seed.sub(0.985).mul(66.7);
            const jitter = fract(vec2(rank.mul(7.31), rank.mul(13.7)))
                .mul(0.5)
                .add(0.25);
            const point = smoothstep(0.17, 0.04, length(fract(starGrid).sub(jitter)));
            const twinkle = sin(shared.time.mul(1.7).add(seed.mul(611)))
                .mul(0.2)
                .add(0.8);
            // Lower edge kept above ~half height so no star sits by the rider's head.
            const band = smoothstep(
                required(RUINS_LIGHT.starBand[0], 'starBand[0]'),
                required(RUINS_LIGHT.starBand[1], 'starBand[1]'),
                height
            ).mul(smoothstep(0.95, 0.88, height));
            light.assign(
                step(0.985, seed)
                    .mul(point)
                    .mul(twinkle)
                    .mul(band)
                    .mul(smoothstep(0.07, 0.14, sunDistance))
                    .mul(cloudShadow.oneMinus())
            );
        });
        return light;
    })();
    const starTerm = uniform(new THREE.Color(RUINS_LIGHT.stars)).mul(starLight.mul(0.85).mul(skyLook.starAmount));
    // Sun or moon: moonAmount 0 is the warm sun that sets with the night, its light redder around it; 1 is the
    // ruins' cool moon that stays up at night, its halo softened (x0.7) so it does not wash out the HUD on a dark sky.
    const moonTint = uniform(new THREE.Color(RUINS_LIGHT.moon));
    const discTint = mix(uniform(new THREE.Color('#ffebc7')), moonTint, skyLook.moonAmount);
    const coronaTint = mix(uniform(new THREE.Color('#ffbd82')), moonTint, skyLook.moonAmount);
    const orb = discTint.mul(disc).add(coronaTint.mul(corona).mul(mix(float(1), float(0.7), skyLook.moonAmount)));
    const orbFade = mix(solarFade, float(1), skyLook.moonAmount);
    // Storm front (weather `front`): a dust / rain wall rising on the horizon
    // ahead (screen right) during the act before the storm, spreading left as it
    // nears. Behind a coherent uniform branch like the stars; reads `sweep` and
    // `height`, already assigned by `skyColor` (the first operand below).
    const frontMask = Fn(() => {
        const amount = float(0).toVar();
        If(weatherLook.front.greaterThan(0), () => {
            const front = weatherLook.front;
            const wobble = sin(sweep.mul(4.3).add(shared.time.mul(0.05)))
                .mul(0.035)
                .add(sin(sweep.mul(11.7).sub(shared.time.mul(0.11))).mul(0.014));
            const top = front.mul(0.3).add(0.26).add(wobble);
            const edge = float(1).sub(front.mul(1.35));
            amount.assign(
                smoothstep(top, top.sub(0.14), height)
                    .mul(smoothstep(edge, edge.add(0.4), coordinates.x))
                    .mul(front)
                    .mul(0.85)
            );
        });
        return amount;
    })();
    // Weather haze: stronger toward the horizon; the moon (moonAmount 1) is never
    // veiled, so the ruins keep their moon in mist.
    const hazeMask = weatherLook.haze.mul(horizon.mul(0.55).add(0.45));
    const weatherSky = mix(
        mix(skyColor.add(starTerm), weatherLook.hazeColor, hazeMask),
        weatherLook.frontColor,
        frontMask
    );
    const orbVeil = float(1).sub(weatherLook.veil.mul(skyLook.moonAmount.oneMinus()));
    skyMaterial.colorNode = weatherSky.add(orb.mul(orbFade).mul(orbVeil));
    const skyTemplate = skyAsset.getObjectByName('Sky_gradient') as THREE.Mesh; // named mesh of the sky GLB
    const skyMesh = new THREE.Mesh(skyTemplate.geometry, skyMaterial);
    skyMesh.position.z = -130;
    skyMesh.renderOrder = -100;
    return { skyMaterial, skyMesh, aspect };
}
