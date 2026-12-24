// Ground: sand, sand walls, and the high road (tint of the deck of the aqueduct).
import * as THREE from 'three/webgpu';
import {
    float,
    positionWorld,
    normalWorld,
    cameraPosition,
    uniform,
    vec3,
    sin,
    cos,
    max,
    pow,
    length,
    smoothstep,
    mix,
    clamp,
} from 'three/tsl';
import { createSurfaceTextures } from '../surface-textures.ts';
import { patternOrigin, patternPhase } from '../time-of-day.ts';
import { RUINS_LIGHT, SAND, WEATHER_LOOK } from './tuning.ts';
import type { Look } from './types.ts';
import type { SharedUniforms, WeatherUniforms } from './uniforms.ts';

export function createGroundSurfaces(
    textureSize: number,
    lookA: Look,
    shared: SharedUniforms,
    weatherLook: WeatherUniforms
) {
    const sandBump = createSurfaceTextures('sand', textureSize);
    const sandMaterial = new THREE.MeshStandardNodeMaterial({
        side: THREE.DoubleSide,
        roughness: 0.94,
        metalness: 0,
        bumpMap: sandBump,
        bumpScale: 0.13,
    });
    // Palette uniforms own their colours; transitions rewrite them in place.
    const sandDark = uniform(lookA.sandDark.clone());
    const sandBase = uniform(lookA.sandBase.clone());
    const sandLight = uniform(lookA.sandLight.clone());
    const sandHighlight = uniform(lookA.accent.clone());
    // Far from the start, `sin(x * 33)` loses its precision in float32, and the grain shimmers as the camera moves. World x
    // is therefore counted from an origin kept on the CPU (a multiple of PATTERN_WRAP), and each frequency has a phase of its
    // own in float64: the arguments stay small at any distance, and nothing shows when the origin moves.
    const patternBase = uniform(0);
    const patternX = positionWorld.x.sub(patternBase).toVarying('v_journeyPatternX');
    const patternPhases: Array<{ frequency: number; phase: ReturnType<typeof uniform> }> = [];
    const phaseOf = (frequency: number) => {
        const phase = uniform(0);
        patternPhases.push({ frequency, phase });
        return phase;
    };
    // f * x in pattern space; `Math.fround` matches the float32 shader constant.
    const waveX = (frequency: number) => patternX.mul(frequency).add(phaseOf(Math.fround(frequency)));
    const wind = patternX.mul(2.1).add(positionWorld.z.mul(0.85));
    const ripple = sin(wind.add(phaseOf(Math.fround(2.1))).add(sin(waveX(0.31)).mul(0.7)))
        .mul(0.5)
        .add(sin(wind.mul(2.14).add(phaseOf(Math.fround(2.1) * Math.fround(2.14)))).mul(0.24));
    const grain = sin(waveX(33).add(sin(positionWorld.z.mul(17)).mul(2))).mul(
        sin(positionWorld.z.mul(27).sub(waveX(9)))
    );
    const detailFade = smoothstep(36, 10, length(positionWorld.sub(cameraPosition)));
    const variation = sin(waveX(0.17).add(positionWorld.z.mul(0.21)))
        .mul(cos(waveX(0.47).sub(positionWorld.z.mul(0.31))))
        .mul(0.5)
        .add(0.5);
    const palette = clamp(float(0.22).add(variation.mul(SAND.noise).mul(2.8)).add(ripple.mul(0.23)), 0, 1);
    const slope = normalWorld.y.abs();
    const litSand = mix(
        mix(sandDark, sandBase, palette),
        sandLight,
        clamp(slope.mul(SAND.slope).mul(2).add(variation.mul(0.13)), 0, 0.42)
    );
    const layeredStrata = sin(positionWorld.y.mul(11).add(waveX(0.8))).mul(
        sin(positionWorld.y.mul(5.7).sub(positionWorld.z.mul(1.9)))
    );
    sandMaterial.colorNode = litSand
        .add(ripple.mul(SAND.detail).mul(1.8))
        .add(grain.mul(SAND.detail).mul(0.95).mul(detailFade))
        .add(layeredStrata.mul(SAND.detail).mul(0.8).mul(detailFade))
        .add(sandHighlight.mul(pow(max(normalWorld.dot(shared.sunDirection), 0), 5)).mul(0.025))
        .mul(mix(vec3(1), vec3(0.42, 0.55, 0.82), shared.nightFactor.mul(0.65)));
    const sandWallMaterial = sandMaterial.clone();
    // A shared, restrained route tint distinguishes the upper surface in all
    // three palettes without adding a new texture or geometry per chunk.
    const skywayMaterial = sandMaterial.clone();
    // The deck of the ruins, as a weight (deckAmount: 1 there, 0 elsewhere). It is the upper route, and a darkened sand
    // would vanish against the night sky. From front to back, so from top to bottom on the screen: a warm lip (what is warm
    // can be touched), a pale moonlit tread, a darker face of stone. The colours have the night tint of the sand, and the
    // emissive peaks around 0.5, under the threshold of the bloom.
    const deckAmount = uniform(lookA.deckAmount);
    const routeTint = sandMaterial.colorNode.mul(0.78).add(sandHighlight.mul(0.18));
    const deckNight = mix(vec3(1), vec3(0.42, 0.55, 0.82), shared.nightFactor.mul(0.65));
    const deckStone = uniform(new THREE.Color(RUINS_LIGHT.deckStone));
    const deckBody = uniform(new THREE.Color(RUINS_LIGHT.deckBody));
    const lipZ = RUINS_LIGHT.deckLipZ;
    const deckLip = smoothstep(lipZ - RUINS_LIGHT.deckLipWidth, lipZ - 0.01, positionWorld.z);
    const deckFace = smoothstep(lipZ - 0.16, lipZ - 0.36, positionWorld.z);
    skywayMaterial.colorNode = mix(
        mix(routeTint, sandMaterial.colorNode, deckAmount),
        mix(deckStone, deckBody, deckFace).mul(deckNight),
        deckAmount.mul(RUINS_LIGHT.deckMix)
    );
    skywayMaterial.emissiveNode = sandHighlight
        .mul(deckLip.mul(RUINS_LIGHT.deckRim))
        .add(deckStone.mul(deckFace.oneMinus().mul(RUINS_LIGHT.deckStoneGlow)))
        .mul(deckAmount)
        // Weather beacon: the route lip stays readable in storms (0 in clear weather).
        .add(sandHighlight.mul(deckLip.mul(weatherLook.beacon.mul(WEATHER_LOOK.beaconLip))));
    skywayMaterial.bumpScale = 0.065;
    const layers = sin(positionWorld.y.mul(2.2).add(sin(waveX(0.22)).mul(0.8)))
        .mul(0.5)
        .add(sin(positionWorld.y.mul(6.8).add(waveX(0.32))).mul(0.18));
    const depthShade = mix(0.94, 0.55, smoothstep(-0.5, -11, positionWorld.y));
    sandWallMaterial.colorNode = sandMaterial.colorNode.mul(depthShade.add(layers.mul(0.075)));
    sandWallMaterial.bumpScale = 0.1;

    // Moves the sand and rock patterns in world space, one step every PATTERN_WRAP units.
    function rebasePattern(distance: number) {
        const origin = patternOrigin(distance);
        if (origin !== patternBase.value) {
            patternBase.value = origin;
            for (const { frequency, phase } of patternPhases) {
                phase.value = patternPhase(frequency, origin);
            }
        }
    }

    return {
        sandBump,
        sandMaterial,
        sandWallMaterial,
        skywayMaterial,
        sandDark,
        sandBase,
        sandLight,
        sandHighlight,
        deckAmount,
        waveX,
        rebasePattern,
    };
}

export type GroundSurfaces = ReturnType<typeof createGroundSurfaces>;
