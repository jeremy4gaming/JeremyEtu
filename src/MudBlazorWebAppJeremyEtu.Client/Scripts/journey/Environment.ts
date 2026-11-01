import * as THREE from 'three/webgpu';
import {
    Fn,
    If,
    float,
    uv,
    positionWorld,
    positionLocal,
    normalWorld,
    cameraPosition,
    instanceColor,
    uniform,
    vec2,
    vec3,
    sin,
    cos,
    max,
    pow,
    length,
    smoothstep,
    mix,
    clamp,
    floor,
    fract,
    dot,
    step,
} from 'three/tsl';
import { createSurfaceTextures } from './SurfaceTextures.ts';
import type { JourneyLevel } from './runtime/State.ts';
import type { JourneyAssets } from './Assets.ts';
import type { WeatherState, WeatherFx } from './Weather.ts';
import { biomeKind } from './WorldSequence.ts';
import {
    dayCycle,
    horizonColor,
    patternOrigin,
    patternPhase,
    SUNSET_HUE,
    DAWN_HUE,
    NIGHT_HUE,
    HORIZON_TINT,
    NIGHT_TINT,
    LAYER_LEADS,
    layerBlend,
    createTimeOverride,
    setTimeTarget,
    advanceTimeOverride,
    applyTimeOverride,
    PARALLAX_FACTORS,
    PARALLAX_TILE,
    PARALLAX_TILES,
    parallaxLayout,
    skyPlaneScale,
    shadowHalfWidth,
} from './TimeOfDay.ts';

export type EnvLevel = JourneyLevel;
export type LookColorKey =
    | 'top'
    | 'bottom'
    | 'hemisphereSky'
    | 'hemisphereGround'
    | 'directional'
    | 'accent'
    | 'mid'
    | 'ground'
    | 'sandDark'
    | 'sandBase'
    | 'sandLight'
    | 'rockTint'
    | 'brassColor';
export type LookScalarKey =
    | 'cloudScale'
    | 'starAmount'
    | 'moonAmount'
    | 'hemisphereBase'
    | 'directionalScale'
    | 'nightCap'
    | 'sunsetCap'
    | 'deckAmount'
    | 'brass';
export interface Look {
    id: string | null;
    level: EnvLevel | null;
    top: THREE.Color;
    bottom: THREE.Color;
    accent: THREE.Color;
    mid: THREE.Color;
    ground: THREE.Color;
    sandDark: THREE.Color;
    sandBase: THREE.Color;
    sandLight: THREE.Color;
    ridgeDays: THREE.Color[];
    ridgeNights: THREE.Color[];
    hemisphereSky: THREE.Color;
    hemisphereGround: THREE.Color;
    hemisphereBase: number;
    directional: THREE.Color;
    directionalScale: number;
    nightCap: number;
    sunsetCap: number;
    cloudScale: number;
    starAmount: number;
    moonAmount: number;
    deckAmount: number;
    brass: number;
    brassColor: THREE.Color;
    fascia: number;
    rockTint: THREE.Color;
    ruins: boolean;
}
export interface LookWeights {
    sky: number;
    light: number;
    ground: number;
    ridges: number[];
}
export type ParallaxMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
export type ViewCamera = THREE.OrthographicCamera | (THREE.Camera & { isOrthographicCamera?: undefined });

// Biome-specific lighting. Only 'ruins' (arches-de-lune) differs; every other
// biome uses the historical values.
const RUINS_LIGHT = Object.freeze({
    nightCap: 0.35,
    sunsetCap: 0.15,
    moon: '#e9ecff',
    stars: '#dfe3ff',
    hemisphereSky: '#b4acec',
    hemisphereGround: '#6a4a2e',
    hemisphereIntensity: 1.2,
    directional: '#cdd2ff',
    directionalScale: 0.65,
    brassName: 'Relic brass',
    brassEmissive: 0.45,
    // Upper route (aqueduct deck): a warm lantern-lit lip, a pale moonlit tread
    // and a darker stone face (same family as the piers) that separates from
    // the pale lower sky. `deckLipZ` is the front row z of buildSkywayGeometry
    // (runtime/World.js, -2.57 - row * .23; back row at -3.03); if that moves
    // the gradient shifts but the stone tint remains.
    deckStone: '#c9c3e6',
    deckBody: '#4f4566',
    deckMix: 0.8,
    deckStoneGlow: 0.05,
    deckLipZ: -2.57,
    deckLipWidth: 0.16,
    deckRim: 0.5,
    // Visual deck thickness (world units) read by buildSkywayGeometry (see SKYWAY_FASCIA).
    deckFascia: 0.55,
    starBand: [0.5, 0.58],
});

// "Look" of a biome: every palette colour and feature weight the environment
// needs, derived from the level JSON. Slot A is the current level, slot B the
// target of a seamless transition (R2b). Both are preallocated and rewritten in
// place, only when the level changes. Ruins features (clouds x.5, stars,
// permanent moon, caps, cool lights, aqueduct deck, brass glow, deck fascia)
// are weights, so a run can blend into and out of them; with a single level
// every value equals the historical creation-time constant.
const DEFAULT_LIGHT = Object.freeze({ directional: '#fff2d4', hemisphereIntensity: 1.35 });
// Deck thickness outside the ruins (ArtDirection R4 P1): the upper route reads
// as a surface in every biome, not a 1-2 px hairline. Same vertices, no cost.
const SKYWAY_FASCIA = 0.3;
const skywayFasciaFor = (level: EnvLevel | null | undefined) =>
    level ? (biomeKind(level.id) === 'ruins' ? RUINS_LIGHT.deckFascia : SKYWAY_FASCIA) : 0;
// Relic / fork-marker night beacon (R4 P3): up to .4 at full night, quantized
// like the weather beacon (50 steps) so writeBrass runs at most ~20 times a night.
const NIGHT_BEACON = 0.4;
const STONE_CREAM = new THREE.Color(0xe6d9c3);
const scratchColor = new THREE.Color();

function createLook(): Look {
    const c = () => new THREE.Color();
    return {
        id: null,
        level: null,
        top: c(),
        bottom: c(),
        accent: c(),
        mid: c(),
        ground: c(),
        sandDark: c(),
        sandBase: c(),
        sandLight: c(),
        ridgeDays: [c(), c(), c()],
        ridgeNights: [c(), c(), c()],
        hemisphereSky: c(),
        hemisphereGround: c(),
        hemisphereBase: 1.35,
        directional: c(),
        directionalScale: 1,
        nightCap: 1,
        sunsetCap: 1,
        cloudScale: 1,
        starAmount: 0,
        moonAmount: 0,
        deckAmount: 0,
        brass: 0,
        brassColor: c(),
        fascia: 0,
        rockTint: new THREE.Color(1, 1, 1),
        ruins: false,
    };
}

// Stone base of the rails (runtime/World.js createFeatureMeshes), whose
// instance colours stay those of the creation level: the rock tint is the
// ratio of this level's stone to the creation level's stone (1 for itself).
function stoneBase(target: THREE.Color, level: EnvLevel) {
    return target.set(level.midColor).lerp(STONE_CREAM, 0.55);
}

function writeLook(look: Look, level: EnvLevel, baseStone: THREE.Color) {
    const ruins = biomeKind(level.id) === 'ruins';
    look.id = level.id;
    look.level = level;
    look.ruins = ruins;
    look.top.set(level.skyTop);
    look.bottom.set(level.skyBottom);
    look.accent.set(level.accentColor);
    look.mid.set(level.midColor);
    look.ground.set(level.groundColor);
    look.sandDark.copy(look.ground).multiplyScalar(0.65);
    look.sandBase.copy(look.ground);
    look.sandLight.copy(look.mid);
    // Far is closest to the horizon; the near silhouette is the darkest.
    look.ridgeDays[0].copy(look.bottom).lerp(look.mid, 0.23);
    look.ridgeDays[1].copy(look.bottom).lerp(look.mid, 0.55);
    look.ridgeDays[2].copy(look.mid).lerp(look.ground, 0.46);
    look.ridgeNights[0].copy(look.top).lerp(look.bottom, 0.35).multiplyScalar(0.16);
    look.ridgeNights[1].copy(look.top).lerp(look.mid, 0.25).multiplyScalar(0.12);
    look.ridgeNights[2].copy(look.top).lerp(look.ground, 0.3).multiplyScalar(0.09);
    // Ruins: lavender sky fill with a warm ground bounce, and a cool, weaker
    // moon key, so decor reads cool while warm brass/accent stays interactive.
    look.hemisphereSky.set(ruins ? RUINS_LIGHT.hemisphereSky : level.accentColor);
    look.hemisphereGround.set(ruins ? RUINS_LIGHT.hemisphereGround : level.groundColor);
    look.hemisphereBase = ruins ? RUINS_LIGHT.hemisphereIntensity : DEFAULT_LIGHT.hemisphereIntensity;
    look.directional.set(ruins ? RUINS_LIGHT.directional : DEFAULT_LIGHT.directional);
    look.directionalScale = ruins ? RUINS_LIGHT.directionalScale : 1;
    look.nightCap = ruins ? RUINS_LIGHT.nightCap : 1;
    look.sunsetCap = ruins ? RUINS_LIGHT.sunsetCap : 1;
    look.cloudScale = ruins ? 0.5 : 1;
    look.starAmount = ruins ? 1 : 0;
    look.moonAmount = ruins ? 1 : 0;
    look.deckAmount = ruins ? 1 : 0;
    look.brass = ruins ? 1 : 0;
    look.brassColor.copy(look.accent).multiplyScalar(RUINS_LIGHT.brassEmissive);
    look.fascia = skywayFasciaFor(level);
    const stone = stoneBase(scratchColor, level);
    const ratio = (value: number, base: number) => (base > 1e-4 ? Math.min(2.5, Math.max(0.35, value / base)) : 1);
    look.rockTint.setRGB(ratio(stone.r, baseStone.r), ratio(stone.g, baseStone.g), ratio(stone.b, baseStone.b));
    return look;
}

// Per-layer weights of one blend value (see TimeOfDay.LAYER_LEADS).
function createWeights(): LookWeights {
    return { sky: 0, light: 0, ground: 0, ridges: [0, 0, 0] };
}

function computeWeights(weights: LookWeights, blend: number) {
    weights.sky = layerBlend(blend, LAYER_LEADS.sky);
    weights.light = layerBlend(blend, LAYER_LEADS.light);
    weights.ground = layerBlend(blend, LAYER_LEADS.ground);
    weights.ridges[0] = layerBlend(blend, LAYER_LEADS.ridgeFar);
    weights.ridges[1] = layerBlend(blend, LAYER_LEADS.ridgeMid);
    weights.ridges[2] = layerBlend(blend, LAYER_LEADS.ridgeNear);
    return weights;
}

// target = mix(a, b) with per-layer weights; `target` may be `a` (bakes what
// is currently shown into slot A, so retargeting never pops).
function mixLooks(target: Look, a: Look, b: Look, weights: LookWeights) {
    const lerpC = (key: LookColorKey, w: number) => target[key].copy(a[key]).lerp(b[key], w);
    const lerpS = (key: LookScalarKey, w: number) => {
        target[key] = lerp(a[key], b[key], w);
    };
    const { sky, light, ground, ridges } = weights;
    lerpC('top', sky);
    lerpC('bottom', sky);
    lerpS('cloudScale', sky);
    lerpS('starAmount', sky);
    lerpS('moonAmount', sky);
    lerpC('hemisphereSky', light);
    lerpC('hemisphereGround', light);
    lerpC('directional', light);
    lerpS('hemisphereBase', light);
    lerpS('directionalScale', light);
    lerpS('nightCap', light);
    lerpS('sunsetCap', light);
    for (let i = 0; i < 3; i++) {
        target.ridgeDays[i].copy(a.ridgeDays[i]).lerp(b.ridgeDays[i], ridges[i]);
        target.ridgeNights[i].copy(a.ridgeNights[i]).lerp(b.ridgeNights[i], ridges[i]);
    }
    for (const key of ['accent', 'mid', 'ground', 'sandDark', 'sandBase', 'sandLight', 'rockTint'] as LookColorKey[])
        lerpC(key, ground);
    const brassColor =
        b.brass > 0 && !(a.brass > 0) ? b.brassColor : a.brass > 0 && !(b.brass > 0) ? a.brassColor : null;
    if (brassColor) target.brassColor.copy(brassColor);
    else lerpC('brassColor', ground);
    lerpS('deckAmount', ground);
    lerpS('brass', ground);
    const dominant = ground >= 0.5 ? b : a;
    target.fascia = dominant.fascia;
    target.ruins = dominant.ruins;
    target.id = dominant.id;
    target.level = dominant.level;
    return target;
}

function copyLook(target: Look, source: Look) {
    return mixLooks(target, source, source, computeWeights(copyWeights, 0));
}
const copyWeights = createWeights();

const lerp = (a: number, b: number, w: number) => a + (b - a) * w;
const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);

// R3 weather look (living-world §2). All weather terms are uniform-weighted and
// exactly neutral at 0 (mix(x, y, 0) = x, + 0), so clear weather keeps today's
// pixels. Colours are derived from the current fog/palette each frame (no new
// texture); dust/rain tints darken with the night like the fog does.
const WEATHER_LOOK = Object.freeze({
    mistTint: [0.92, 0.93, 0.95],
    rainTint: [0.5, 0.56, 0.64],
    rainStreak: [0.86, 0.9, 0.95],
    // Sky haze strength per state, fog pull toward the haze, sun veil, overcast (sun dim).
    haze: Object.freeze({ mist: 0.55, drizzle: 0.4, sandstorm: 0.75, heat: 0.1 }),
    fogPull: 0.7,
    veil: Object.freeze({ mist: 0.4, drizzle: 0.6, sandstorm: 0.8 }),
    overcast: Object.freeze({ mist: 0.25, drizzle: 0.45, sandstorm: 0.55 }),
    // Far layers go hazy first: ridge veil per layer (far, mid, near) for haze and front.
    ridgeHaze: Object.freeze([0.55, 0.4, 0.25]),
    ridgeFront: Object.freeze([0.6, 0.35, 0.1]),
    // Fog density = art density x (1 + fogBoost x (1 - visibility)).
    fogBoost: 1.2,
    // Relic beacon: brass emissive toward accent x beaconGlow as visibility drops.
    beaconGlow: 0.55,
    beaconLip: 0.3,
});

// `assets` (optional) is the loaded GLB set; when given, biome material
// overrides are applied at once. Otherwise call applyBiomeMaterials(assets).
export function createEnvironment(
    level: EnvLevel,
    textureSize: number | undefined = 1024,
    skyAsset: THREE.Object3D,
    assets?: JourneyAssets
) {
    const bottom = new THREE.Color(level.skyBottom);
    const ruins = biomeKind(level.id) === 'ruins';
    // Creation level: its stone is the reference of the rock tint (see writeLook).
    const baseStone = stoneBase(new THREE.Color(), level);
    const shared = {
        time: uniform(0),
        nightFactor: uniform(0),
        sunsetFactor: uniform(0),
        // Rose horizon glow while night lifts (0 for the first 3255 u of a run).
        dawnFactor: uniform(0),
        sunIntensity: uniform(2),
        sunDirection: uniform(new THREE.Vector3(-0.45, 0.65, 0.6).normalize()),
    };
    // R3 weather (see WEATHER_LOOK): every term is neutral at 0.
    const weatherLook = {
        haze: uniform(0),
        hazeColor: uniform(new THREE.Color(level.skyBottom)),
        veil: uniform(0),
        front: uniform(0),
        frontColor: uniform(new THREE.Color(level.midColor)),
        heat: uniform(0),
        beacon: uniform(0),
        ridgeVeil: [uniform(0), uniform(0), uniform(0)],
        ridgeVeilColor: uniform(new THREE.Color(level.skyBottom)),
    };
    // Palette slots and feature weights of the unified sky (see writeLook).
    const lookA = writeLook(createLook(), level, baseStone);
    const lookB = writeLook(createLook(), level, baseStone);
    const skyLook = {
        topA: uniform(lookA.top),
        topB: uniform(lookB.top),
        bottomA: uniform(lookA.bottom),
        bottomB: uniform(lookB.bottom),
        blend: uniform(0),
        // CPU-blended scalars (A -> B by the sky weight), rewritten by applyPalette().
        cloudScale: uniform(lookA.cloudScale),
        starAmount: uniform(lookA.starAmount),
        moonAmount: uniform(lookA.moonAmount),
    };
    const skyMaterial = new THREE.MeshBasicNodeMaterial({ depthWrite: false, fog: false, side: THREE.DoubleSide });
    const coordinates = uv();
    const aspect = uniform(1);
    const height = coordinates.y;
    // mix(A, B, 0) is exactly A: blend 0 keeps today's pixels.
    const skyTop = mix(skyLook.topA, skyLook.topB, skyLook.blend);
    const skyBottom = mix(skyLook.bottomA, skyLook.bottomB, skyLook.blend);
    const sky = mix(skyBottom, skyTop, smoothstep(0.12, 0.88, height));
    // Horizon glow mask shared by sunset and dawn (TimeOfDay.horizonColor is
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
    const corona = smoothstep(0.24, 0.015, sunDistance).mul(0.32);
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
            const band = smoothstep(RUINS_LIGHT.starBand[0], RUINS_LIGHT.starBand[1], height).mul(
                smoothstep(0.95, 0.88, height)
            );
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
    // Sun or moon: moonAmount 0 is the warm sun that sets with the night (the
    // historical expression); 1 is the ruins' cool moon that stays up at night,
    // its halo softened (x0.7) so it does not wash out the HUD on a dark sky.
    const orbTint = mix(
        uniform(new THREE.Color('#ffebc7')),
        uniform(new THREE.Color(RUINS_LIGHT.moon)),
        skyLook.moonAmount
    );
    const orbCorona = corona.mul(mix(float(1), float(0.7), skyLook.moonAmount));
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
    skyMaterial.colorNode = weatherSky.add(orbTint.mul(orbCorona.add(disc)).mul(orbFade).mul(orbVeil));
    const skyTemplate = skyAsset.getObjectByName('Sky_gradient') as THREE.Mesh; // named mesh of the sky GLB
    const skyMesh = new THREE.Mesh(skyTemplate.geometry, skyMaterial);
    skyMesh.position.z = -130;
    skyMesh.renderOrder = -100;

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
    const noiseStrength = uniform(0.22),
        detailStrength = uniform(0.026),
        slopeInfluence = uniform(0.13);
    // Float32 precision at large x (long and endless runs): `sin(x * 33)` loses
    // argument precision far from the origin and the grain shimmers as the
    // camera scrolls. World x is re-based on a CPU origin (a multiple of
    // PATTERN_WRAP) in the vertex stage, and every x frequency gets its own
    // float64 phase, so sin(f * x) == sin(f * (x - origin) + phase) with small
    // arguments at any distance and no seam when the origin steps. Origin 0
    // (the first 2048 u) evaluates exactly the historical expressions.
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
    const palette = clamp(float(0.22).add(variation.mul(noiseStrength).mul(2.8)).add(ripple.mul(0.23)), 0, 1);
    const slope = normalWorld.y.abs();
    const litSand = mix(
        mix(sandDark, sandBase, palette),
        sandLight,
        clamp(slope.mul(slopeInfluence).mul(2).add(variation.mul(0.13)), 0, 0.42)
    );
    const layeredStrata = sin(positionWorld.y.mul(11).add(waveX(0.8))).mul(
        sin(positionWorld.y.mul(5.7).sub(positionWorld.z.mul(1.9)))
    );
    sandMaterial.colorNode = litSand
        .add(ripple.mul(detailStrength).mul(1.8))
        .add(grain.mul(detailStrength).mul(0.95).mul(detailFade))
        .add(layeredStrata.mul(detailStrength).mul(0.8).mul(detailFade))
        .add(sandHighlight.mul(pow(max(normalWorld.dot(shared.sunDirection), 0), 5)).mul(0.025))
        .mul(mix(vec3(1), vec3(0.42, 0.55, 0.82), shared.nightFactor.mul(0.65)));
    const sandWallMaterial = sandMaterial.clone();
    // A shared, restrained route tint distinguishes the upper surface in all
    // three palettes without adding a new texture or geometry per chunk.
    const skywayMaterial = sandMaterial.clone();
    // Ruins aqueduct deck as a weight (deckAmount: 1 in ruins, 0 elsewhere).
    // The deck is the playable upper route: a darkened sand tint vanished
    // against the night sky. Front to back (= top to bottom on screen): warm
    // lantern lip (warm = interactive), pale moonlit tread, darker stone face.
    // Colours share the sand's night tint; the emissive peaks ~0.5 linear,
    // under the 1.15 bloom threshold. mix(x, y, 0) is exactly x, so deckAmount
    // 0 is the historical route tint (and a zero emissive), 1 the historical deck.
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
    const rockBump = createSurfaceTextures('rock', textureSize);
    const rockMaterial = new THREE.MeshStandardNodeMaterial({
        roughness: 0.87,
        metalness: 0.03,
        flatShading: true,
        bumpMap: rockBump,
        bumpScale: 0.12,
    });
    const rockVeins = sin(positionWorld.y.mul(7.2).add(sin(waveX(2.4)).mul(1.3)));
    const rockSpeckle = sin(waveX(23).add(positionWorld.y.mul(11))).mul(
        cos(positionWorld.z.mul(17).sub(positionWorld.y.mul(19)))
    );
    // Rail instance colours come from the creation level; the tint (exactly 1
    // for that level) moves them toward the current biome's stone.
    const rockTint = uniform(lookA.rockTint.clone());
    rockMaterial.colorNode = instanceColor
        .mul(float(0.82).add(rockVeins.mul(0.13)).add(rockSpeckle.mul(0.055)))
        .mul(mix(vec3(1), vec3(0.47, 0.59, 0.84), shared.nightFactor.mul(0.6)))
        .mul(rockTint);

    // The three existing GLB ridges share a material with Cliff_fill. Never tint
    // that template: one material per depth is owned here and reused by all chunks.
    // Far is closest to the horizon; the near silhouette is the darkest.
    const ridgeDays = lookA.ridgeDays.map((color) => uniform(color.clone()));
    const ridgeNights = lookA.ridgeNights.map((color) => uniform(color.clone()));
    const ridgeMaterials = ridgeDays.map((day, index) => {
        const material = new THREE.MeshBasicNodeMaterial({ fog: true, toneMapped: true });
        // Weather: haze / storm-front veil (0 = the historical colour).
        material.colorNode = mix(
            mix(day, ridgeNights[index], shared.nightFactor),
            weatherLook.ridgeVeilColor,
            weatherLook.ridgeVeil[index]
        );
        // Heat shimmer on the far layers only (a vertex wobble, + 0 without heat).
        if (index < 2) {
            material.positionNode = positionLocal.add(
                vec3(
                    sin(positionLocal.y.mul(1.7).add(positionLocal.x.mul(0.35)).add(shared.time.mul(2.4))).mul(
                        weatherLook.heat.mul(index === 0 ? 0.12 : 0.07)
                    ),
                    0,
                    0
                )
            );
        }
        // Chunk teardown skips shared materials; Environment.dispose owns these.
        material.userData.sharedJourneyAsset = true;
        return material;
    });

    // Parallax far layers (see PARALLAX_FACTORS): created once per environment
    // when the landscape GLB is given; World adds them to the scene and stops
    // streaming per-chunk ridges. Instance matrices are fixed tile offsets; only
    // mesh.position.x and count change per frame (no upload).
    const parallaxMeshes = assets?.landscape
        ? ridgeMaterials.map((material, layer) => {
              const template = assets.landscape.getObjectByName(`Distant_ridge_${layer}`) as THREE.Mesh | undefined;
              if (!template?.geometry) return null;
              const mesh = new THREE.InstancedMesh(template.geometry, material, PARALLAX_TILES);
              const tile = new THREE.Matrix4();
              for (let i = 0; i < PARALLAX_TILES; i++)
                  mesh.setMatrixAt(i, tile.makeTranslation(i * PARALLAX_TILE, 0, 0));
              mesh.instanceMatrix.needsUpdate = true;
              mesh.name = `Journey_parallax_${layer}`;
              mesh.count = 2;
              mesh.frustumCulled = false;
              mesh.userData.parallaxFactor = PARALLAX_FACTORS[layer];
              return mesh;
          })
        : null;
    const parallax =
        parallaxMeshes && parallaxMeshes.every((mesh): mesh is ParallaxMesh => !!mesh) ? parallaxMeshes : null;
    const parallaxScratch = { offset: 0, count: 0 };

    function updateParallax(camera: ViewCamera | null | undefined, distance: number) {
        if (!parallax) return;
        let cameraX = distance,
            left = -24,
            right = 24;
        if (camera?.isOrthographicCamera) {
            const zoom = camera.zoom || 1;
            cameraX = camera.position.x;
            left = camera.left / zoom;
            right = camera.right / zoom;
        }
        for (let layer = 0; layer < parallax.length; layer++) {
            parallaxLayout(cameraX, left, right, PARALLAX_FACTORS[layer], parallaxScratch);
            parallax[layer].position.x = parallaxScratch.offset;
            parallax[layer].count = parallaxScratch.count;
        }
    }

    // Light colours and bases come from the look (ruins: cool, see writeLook).
    const hemisphere = new THREE.HemisphereLight(lookA.hemisphereSky, lookA.hemisphereGround, lookA.hemisphereBase);
    const sunlight = new THREE.DirectionalLight(lookA.directional, 2.4 * lookA.directionalScale);
    sunlight.position.set(-12, 18, 22);
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(window.innerWidth >= 1000 ? 2048 : 1024, window.innerWidth >= 1000 ? 2048 : 1024);
    sunlight.shadow.camera.left = -18;
    sunlight.shadow.camera.right = 18;
    sunlight.shadow.camera.top = 16;
    sunlight.shadow.camera.bottom = -16;
    sunlight.shadow.camera.near = 1;
    sunlight.shadow.camera.far = 90;
    sunlight.shadow.bias = -0.00015;
    sunlight.shadow.normalBias = 0.035;

    // Biome material overrides on shared GLB materials. The pristine values are
    // stored once on the material itself, so overlapping environments or a
    // repeated apply can never capture an already-lit value as the "original".
    // The glow is a weight (look.brass): 1 in ruins, 0 elsewhere; blended with
    // the ground layer during a transition. Weight 0 never touches the material.
    const brassEmissive = lookA.brassColor.clone();
    const litMaterials = new Set<THREE.MeshStandardMaterial>();
    let brassAssets: JourneyAssets | null = null;
    let brassWeight = 0;
    // Weather beacon (0..1, quantized): brass toward accent x beaconGlow in storms.
    let beaconWeight = 0;
    const beaconEmissive = lookA.accent.clone().multiplyScalar(WEATHER_LOOK.beaconGlow);

    function collectBrass() {
        if (!brassAssets) return;
        for (const model of Object.values(brassAssets))
            model?.traverse?.((child) => {
                if (!('isMesh' in child) || !child.isMesh) return;
                const mesh = child as THREE.Mesh;
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const candidate of materials) {
                    if (candidate?.name !== RUINS_LIGHT.brassName || !('emissive' in candidate) || !candidate.emissive)
                        continue;
                    const material = candidate as THREE.MeshStandardMaterial;
                    if (litMaterials.has(material)) continue;
                    material.userData.journeyBaseEmissive ??= {
                        color: material.emissive.clone(),
                        intensity: material.emissiveIntensity,
                    };
                    litMaterials.add(material);
                }
            });
    }

    function writeBrass() {
        if (brassWeight <= 0 && beaconWeight <= 0) {
            resetBiomeMaterials();
            return;
        }
        if (!litMaterials.size) collectBrass();
        for (const material of litMaterials) {
            const base: { color: THREE.Color; intensity: number } = material.userData.journeyBaseEmissive;
            if (brassWeight >= 1) material.emissive.copy(brassEmissive);
            else material.emissive.copy(base.color).lerp(brassEmissive, brassWeight);
            let intensity = brassWeight >= 1 ? 1 : lerp(base.intensity, 1, brassWeight);
            if (beaconWeight > 0) {
                material.emissive.lerp(beaconEmissive, beaconWeight);
                intensity = lerp(intensity, 1, beaconWeight);
            }
            material.emissiveIntensity = intensity;
        }
    }

    function applyBiomeMaterials(loadedAssets: JourneyAssets | null | undefined) {
        if (!loadedAssets) return;
        brassAssets = loadedAssets;
        brassWeight = lookA.brass;
        if (brassWeight > 0) writeBrass();
    }

    function resetBiomeMaterials() {
        for (const material of litMaterials) {
            const base: { color: THREE.Color; intensity: number } | undefined = material.userData.journeyBaseEmissive;
            if (!base) continue;
            material.emissive.copy(base.color);
            material.emissiveIntensity = base.intensity;
        }
        litMaterials.clear();
    }

    applyBiomeMaterials(assets);

    // Allocation-free per-frame state: the clock factors, the fog colour (a CPU
    // copy of the sky at the horizon) and the blended horizon base colour.
    const clock = { t: 0, cycle: 0, sunset: 0, night: 0, dawn: 0 };
    const fogColor = bottom.clone();
    const horizonBase = bottom.clone();
    // `?debug` only: clock offset in world units (QA: force night, dawn, cycle 2).
    const debugClock = { offset: 0 };
    // Blended scalars read every frame (A while no transition runs).
    const mixed = {
        sunsetCap: lookA.sunsetCap,
        nightCap: lookA.nightCap,
        hemisphereBase: lookA.hemisphereBase,
        directionalScale: lookA.directionalScale,
    };
    // Transition state. `blend` is the Sequence blend (0..1) toward slot B;
    // `settling` means the environment finishes a transition on its own
    // (adoptLevel before blend 1, or a new target mid-way), from a baked slot A.
    const transition = { live: false, blend: 0, settling: false, dirty: false };
    const weights = createWeights();
    const SETTLE_SECONDS = 1.2;
    const timeOverride = createTimeOverride();
    let updates = 0;
    // Weather inputs (World.updateEnvironment -> setWeather) and per-frame colours.
    const weatherInput: { state: WeatherState | null; fx: WeatherFx | null; active: boolean } = {
        state: null,
        fx: null,
        active: false,
    };
    const clearFog = bottom.clone();
    const weatherScratch = new THREE.Color();
    const mistColor = new THREE.Color(),
        rainColor = new THREE.Color(),
        dustColor = new THREE.Color();
    // Read by the weather particles (Particles.createWeatherParticles).
    const weatherColors = {
        rain: new THREE.Color(0xdfe8f2),
        dust: new THREE.Color(level.midColor),
        haze: new THREE.Color(level.skyBottom),
    };

    // Writes the A/B mix into the uniforms, lights and shared materials. Only
    // runs when the blend or a look changed (never in single-level play).
    function applyPalette() {
        transition.dirty = false;
        const w = computeWeights(weights, transition.blend);
        skyLook.blend.value = w.sky;
        skyLook.cloudScale.value = lerp(lookA.cloudScale, lookB.cloudScale, w.sky);
        skyLook.starAmount.value = lerp(lookA.starAmount, lookB.starAmount, w.sky);
        skyLook.moonAmount.value = lerp(lookA.moonAmount, lookB.moonAmount, w.sky);
        mixed.sunsetCap = lerp(lookA.sunsetCap, lookB.sunsetCap, w.light);
        mixed.nightCap = lerp(lookA.nightCap, lookB.nightCap, w.light);
        mixed.hemisphereBase = lerp(lookA.hemisphereBase, lookB.hemisphereBase, w.light);
        mixed.directionalScale = lerp(lookA.directionalScale, lookB.directionalScale, w.light);
        hemisphere.color.copy(lookA.hemisphereSky).lerp(lookB.hemisphereSky, w.light);
        hemisphere.groundColor.copy(lookA.hemisphereGround).lerp(lookB.hemisphereGround, w.light);
        sunlight.color.copy(lookA.directional).lerp(lookB.directional, w.light);
        for (let i = 0; i < 3; i++) {
            ridgeDays[i].value.copy(lookA.ridgeDays[i]).lerp(lookB.ridgeDays[i], w.ridges[i]);
            ridgeNights[i].value.copy(lookA.ridgeNights[i]).lerp(lookB.ridgeNights[i], w.ridges[i]);
        }
        const g = w.ground;
        sandDark.value.copy(lookA.sandDark).lerp(lookB.sandDark, g);
        sandBase.value.copy(lookA.sandBase).lerp(lookB.sandBase, g);
        sandLight.value.copy(lookA.sandLight).lerp(lookB.sandLight, g);
        sandHighlight.value.copy(lookA.accent).lerp(lookB.accent, g);
        rockTint.value.copy(lookA.rockTint).lerp(lookB.rockTint, g);
        deckAmount.value = lerp(lookA.deckAmount, lookB.deckAmount, g);
        // Geometry/label fields follow the dominant look (read at chunk build).
        const dominant = g >= 0.5 ? lookB : lookA;
        environment.skywayFascia = dominant.fascia;
        environment.biome = dominant.ruins ? 'ruins' : 'default';
        environment.levelId = dominant.id;
        const brass = lerp(lookA.brass, lookB.brass, g);
        const brassSource =
            lookB.brass > 0 && !(lookA.brass > 0)
                ? lookB.brassColor
                : lookA.brass > 0 && !(lookB.brass > 0)
                  ? lookA.brassColor
                  : null;
        if (brassSource) brassEmissive.copy(brassSource);
        else brassEmissive.copy(lookA.brassColor).lerp(lookB.brassColor, g);
        if (brassAssets && (brass !== brassWeight || brass > 0)) {
            brassWeight = brass;
            writeBrass();
        }
    }

    // B becomes A (both identical at blend 1: no visible change).
    function promote() {
        copyLook(lookA, lookB);
        transition.blend = 0;
        transition.live = false;
        transition.settling = false;
        transition.dirty = true;
    }

    // Bake what is currently shown into slot A (blend back to 0, no pop).
    function freeze() {
        if (transition.live && transition.blend > 0)
            mixLooks(lookA, lookA, lookB, computeWeights(weights, transition.blend));
        transition.blend = 0;
        transition.live = false;
        transition.settling = false;
        transition.dirty = true;
    }

    // Freeze what is shown into slot A, then ease to `level` on our own.
    function settleTo(targetLevel: EnvLevel) {
        freeze();
        if (lookB.id !== targetLevel.id) writeLook(lookB, targetLevel, baseStone);
        transition.blend = 0;
        transition.live = true;
        transition.settling = true;
        transition.dirty = true;
    }

    // Per frame from World.updateEnvironment (Voyage). `levelB` null = no
    // transition in progress. Cheap when nothing changed (two compares).
    function setTransition(levelB: EnvLevel | null, blend?: number) {
        if (transition.settling) {
            // Finishing on our own: ignore the driver unless it names a new target.
            if (!levelB || levelB.id === lookB.id) return;
            freeze();
        }
        if (!levelB) {
            if (!transition.live) return;
            // Leaving the zone: past the middle, B is the level we are in;
            // before it, the rider turned back: ease back to A.
            if (transition.blend >= 1) promote();
            else if (transition.blend > 0)
                settleTo((transition.blend >= 0.5 ? lookB.level : lookA.level) as EnvLevel); // both looks were written at creation
            else transition.live = false;
            return;
        }
        const b = THREE.MathUtils.clamp(Number(blend) || 0, 0, 1);
        if (levelB.id !== lookB.id || !transition.live) {
            // New target mid-way: keep what is shown and restart from there.
            if (transition.live && transition.blend > 0) freeze();
            if (levelB.id !== lookB.id) writeLook(lookB, levelB, baseStone);
            transition.live = true;
            transition.blend = -1;
        }
        if (b !== transition.blend) {
            transition.blend = b;
            transition.dirty = true;
        }
    }

    // `targetLevel` is now the current biome (a segment was fully entered). Safe to
    // call every frame: the current level (A) never interrupts a transition.
    function adoptLevel(targetLevel: EnvLevel | null | undefined) {
        if (!targetLevel) return;
        if (transition.settling) {
            if (targetLevel.id !== lookB.id) settleTo(targetLevel);
            return;
        }
        if (targetLevel.id === lookA.id) return;
        if (transition.live && targetLevel.id === lookB.id) {
            // Mid-zone (Sequence switches levels at the boundary): the driver
            // finishes it (blend 1, or next = null -> settle from where it is).
            if (transition.blend >= 1) promote();
            return;
        }
        settleTo(targetLevel);
    }

    // Voyage chapters: 'aube' | 'jour' | 'crépuscule' | 'nuit' | 'aube retrouvée'
    // or null (distance clock). Eased over TIME_EASE_SECONDS; snaps before the
    // first frame or with { immediate: true }.
    function setTimeOverride(time: string | null | undefined, options?: { immediate?: boolean }) {
        setTimeTarget(timeOverride, time ?? null, updates === 0 || options?.immediate === true);
    }

    // R3: `state.weather` and the renderer strengths (Weather.createWeatherFx),
    // once per frame before update(). null / never called = clear weather.
    function setWeather(state: WeatherState | null | undefined, fx: WeatherFx | null | undefined) {
        weatherInput.state = state ?? null;
        weatherInput.fx = fx ?? null;
    }

    function resetWeather() {
        weatherInput.active = false;
        weatherLook.haze.value = 0;
        weatherLook.veil.value = 0;
        weatherLook.front.value = 0;
        weatherLook.heat.value = 0;
        weatherLook.beacon.value = 0;
        for (const veil of weatherLook.ridgeVeil) veil.value = 0;
        environment.fogScale = 1;
        if (beaconWeight !== 0) {
            beaconWeight = 0;
            writeBrass();
        }
    }

    // Relic beacon weight: the weather beacon, floored by the night beacon (R4 P3).
    function setBeaconWeight(weatherBeacon: number, nightFactor: number) {
        const weight = Math.max(weatherBeacon, Math.round(clamp01(nightFactor) * NIGHT_BEACON * 50) / 50);
        if (weight === beaconWeight) return;
        beaconWeight = weight;
        beaconEmissive.copy(sandHighlight.value).multiplyScalar(WEATHER_LOOK.beaconGlow);
        if (brassAssets) writeBrass();
    }

    // Weather over the clear-sky result of this frame (fog colour, lights): every
    // term is exactly neutral at zero strength. Allocation-free.
    function applyWeather(nightFactor: number) {
        const state = weatherInput.state,
            fx = weatherInput.fx;
        if (!state || !fx) {
            if (weatherInput.active) resetWeather();
            setBeaconWeight(0, nightFactor);
            return;
        }
        weatherInput.active = true;
        const thin = fx.thin;
        const mist = fx.mist * thin,
            drizzle = fx.drizzle * thin,
            sand = fx.sandstorm * thin,
            heat = fx.heat;
        clearFog.copy(fogColor);
        const tint = WEATHER_LOOK;
        mistColor
            .copy(clearFog)
            .lerp(
                weatherScratch
                    .setRGB(tint.mistTint[0], tint.mistTint[1], tint.mistTint[2])
                    .multiplyScalar(1 - 0.75 * nightFactor),
                0.45
            );
        rainColor
            .copy(clearFog)
            .lerp(
                weatherScratch
                    .setRGB(tint.rainTint[0], tint.rainTint[1], tint.rainTint[2])
                    .multiplyScalar(1 - 0.7 * nightFactor),
                0.5
            );
        dustColor
            .copy(sandLight.value)
            .lerp(clearFog, 0.35)
            .multiplyScalar(1 - 0.6 * nightFactor);
        const wMist = mist,
            wRain = drizzle,
            wSand = sand * 1.3,
            wHeat = heat * 0.3;
        const total = wMist + wRain + wSand + wHeat;
        const hazeColor = weatherLook.hazeColor.value;
        if (total > 1e-5) {
            // THREE.Color has no addScaledVector: weighted sum via scaled copies (no allocation).
            hazeColor
                .setRGB(0, 0, 0)
                .add(weatherScratch.copy(mistColor).multiplyScalar(wMist / total))
                .add(weatherScratch.copy(rainColor).multiplyScalar(wRain / total))
                .add(weatherScratch.copy(dustColor).multiplyScalar(wSand / total))
                .add(
                    weatherScratch
                        .copy(clearFog)
                        .lerp(mistColor, 0.4)
                        .multiplyScalar(wHeat / total)
                );
        } else {
            hazeColor.copy(clearFog);
        }
        const haze = clamp01(
            mist * tint.haze.mist + drizzle * tint.haze.drizzle + sand * tint.haze.sandstorm + heat * tint.haze.heat
        );
        weatherLook.haze.value = haze;
        fogColor.lerp(hazeColor, haze * tint.fogPull);
        weatherLook.veil.value = clamp01(
            mist * tint.veil.mist + drizzle * tint.veil.drizzle + sand * tint.veil.sandstorm
        );
        const overcast = clamp01(
            mist * tint.overcast.mist + drizzle * tint.overcast.drizzle + sand * tint.overcast.sandstorm
        );
        sunlight.intensity *= 1 - overcast * 0.5;
        hemisphere.intensity *= 1 - overcast * 0.1;
        const front = clamp01(state.front);
        weatherLook.front.value = front;
        const frontColor = weatherLook.frontColor.value;
        if (fx.frontKind === 'sandstorm') frontColor.copy(dustColor).multiplyScalar(0.82);
        else frontColor.copy(rainColor).multiplyScalar(0.85);
        const veilTotal = haze + front;
        weatherLook.ridgeVeilColor.value.copy(hazeColor).lerp(frontColor, veilTotal > 0 ? front / veilTotal : 0);
        for (let layer = 0; layer < 3; layer++) {
            weatherLook.ridgeVeil[layer].value = clamp01(haze * tint.ridgeHaze[layer] + front * tint.ridgeFront[layer]);
        }
        weatherLook.heat.value = heat;
        const visibility = Number.isFinite(state.visibility) ? state.visibility : 1;
        environment.fogScale = 1 + tint.fogBoost * (1 - visibility);
        // Relics (shared 'Relic brass') and the route lip glow through the haze.
        const beacon = Math.round(clamp01((1 - visibility) * 2.5 - 0.1) * 50) / 50;
        weatherLook.beacon.value = beacon;
        setBeaconWeight(beacon, nightFactor);
        weatherColors.rain
            .copy(clearFog)
            .lerp(
                weatherScratch
                    .setRGB(tint.rainStreak[0], tint.rainStreak[1], tint.rainStreak[2])
                    .multiplyScalar(1 - 0.6 * nightFactor),
                0.6
            );
        weatherColors.dust.copy(dustColor).multiplyScalar(1.1);
        weatherColors.haze.copy(hazeColor);
    }

    // `camera` (optional) is the scene camera: the fog of its parent scene
    // follows the sky. `scene` (optional) takes precedence when passed.
    function update(deltaTime: number, distance: number, camera?: ViewCamera | null, scene?: THREE.Scene | null) {
        updates++;
        shared.time.value += deltaTime;
        if (transition.settling) {
            transition.blend = Math.min(1, transition.blend + Math.max(0, deltaTime) / SETTLE_SECONDS);
            transition.dirty = true;
            if (transition.blend >= 1) promote();
        }
        if (transition.dirty) applyPalette();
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
        applyWeather(nightFactor);
        updateParallax(camera, distance);
        const parent = camera?.parent as
            (THREE.Object3D & { isScene?: boolean; fog?: THREE.Fog | THREE.FogExp2 | null }) | null | undefined;
        const fog = scene?.fog ?? (parent?.isScene ? parent.fog : null);
        if (fog?.color) fog.color.copy(fogColor);
        // Re-base the world-space sand/rock patterns (one step every PATTERN_WRAP u).
        const origin = patternOrigin(distance);
        if (origin !== patternBase.value) {
            patternBase.value = origin;
            for (let i = 0; i < patternPhases.length; i++) {
                patternPhases[i].phase.value = patternPhase(patternPhases[i].frequency, origin);
            }
        }
    }

    // Legacy LW-1 seam (debug API): thin wrappers over the R2b API.
    function setSkyLookB(nextLevel: EnvLevel | null) {
        setTransition(nextLevel, transition.live ? transition.blend : 0);
    }

    function setSkyBlend(weight: number) {
        if (transition.live && !transition.settling) setTransition(lookB.level, weight);
    }

    function swapSkyLooks() {
        if (transition.live) adoptLevel(lookB.level);
    }

    const debugApi =
        typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').has('debug')
            ? {
                  setClockOffset: (value: unknown) => {
                      debugClock.offset = Number(value) || 0;
                  },
                  setSkyLookB,
                  setSkyBlend,
                  swapSkyLooks,
                  setTransition,
                  adoptLevel,
                  setTimeOverride,
                  snapshot: () => ({
                      ...clock,
                      clockOffset: debugClock.offset,
                      blend: transition.blend,
                      skyBlend: skyLook.blend.value,
                      levelA: lookA.id,
                      levelB: transition.live ? lookB.id : null,
                      settling: transition.settling,
                      timeOverride: timeOverride.target,
                      timeMix: timeOverride.mix,
                      fog: `#${fogColor.getHexString()}`,
                      patternOrigin: patternBase.value,
                      starAmount: skyLook.starAmount.value,
                      moonAmount: skyLook.moonAmount.value,
                      deckAmount: deckAmount.value,
                      brass: brassWeight,
                      weather: weatherInput.state ? { ...weatherInput.state } : null,
                      fogScale: environment.fogScale,
                      haze: weatherLook.haze.value,
                      front: weatherLook.front.value,
                      beacon: beaconWeight,
                      parallax: parallax ? parallax.map((mesh) => ({ x: mesh.position.x, count: mesh.count })) : null,
                  }),
              }
            : null;
    const debugWindow = window as Window & { __JOURNEY_ENVIRONMENT__?: unknown };
    if (debugApi) debugWindow.__JOURNEY_ENVIRONMENT__ = debugApi;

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

    function resize(width: number, canvasHeight: number) {
        // The plane lives in camera space; its extent must cover the orthographic frustum.
        const viewHeight = width < 700 && width / canvasHeight < 0.85 ? 17.25 : width < 700 ? 15 : 18;
        skyMesh.scale.set((viewHeight * width) / Math.max(canvasHeight, 1) / 2, viewHeight / 2, 1);
        aspect.value = width / Math.max(canvasHeight, 1);
        // Resting size until the next update() refits it to the camera's zoom.
        skyFit.zoom = 0;
    }

    function dispose() {
        // Shared GLB materials outlive the environment: restore before leaving.
        resetBiomeMaterials();
        skyMesh.parent?.remove(skyMesh);
        skyMaterial.dispose();
        sandMaterial.dispose();
        sandWallMaterial.dispose();
        skywayMaterial.dispose();
        rockMaterial.dispose();
        for (const mesh of parallax ?? []) {
            mesh.parent?.remove(mesh);
            // Frees the instance buffers; geometry (GLB) and material (below) are owned elsewhere.
            mesh.dispose();
        }
        for (const material of ridgeMaterials) material.dispose();
        sandBump.dispose();
        rockBump.dispose();
        sunlight.shadow.dispose();
        if (debugApi && debugWindow.__JOURNEY_ENVIRONMENT__ === debugApi) delete debugWindow.__JOURNEY_ENVIRONMENT__;
    }

    const environment = {
        shared,
        skyMesh,
        sandMaterial,
        sandWallMaterial,
        skywayMaterial,
        rockMaterial,
        ridgeMaterials,
        rockBump,
        hemisphere,
        sunlight,
        update,
        resize,
        dispose,
        applyBiomeMaterials,
        resetBiomeMaterials,
        // Time of day (read-only, rewritten each update) and the fog colour
        // (linear working space) for callers that own a fog of their own.
        clock,
        fogColor,
        setSkyLookB,
        setSkyBlend,
        swapSkyLooks,
        // R2b: continuous biome sequences and Voyage chapter times.
        setTransition,
        adoptLevel,
        setTimeOverride,
        // R3 weather: setWeather(state.weather, fx) per frame; fogScale multiplies the
        // art fog density (1 in clear weather); weatherColors feed the particles.
        setWeather,
        fogScale: 1,
        weatherColors,
        // Parallax far layers (null without the landscape GLB): World adds them to
        // the scene and drops the per-chunk ridges.
        parallaxMeshes: parallax,
        biome: ruins ? 'ruins' : 'default',
        // Level of the dominant look (the creation level until a transition).
        levelId: level.id as string | null,
        // Extra drop of the deck's back row (a visible front face) for the skyway
        // mesh builder: ruins 0.55, other biomes SKYWAY_FASCIA. Follows the
        // dominant look during a sequence; skywayFasciaFor(level) is per act.
        skywayFascia: lookA.fascia,
        skywayFasciaFor,
        // Edge of the two single-channel surface bump maps (ISS-015, diagnostics).
        surfaceSize: textureSize,
        settings: { noiseStrength, detailStrength, slopeInfluence },
    };
    return environment;
}
