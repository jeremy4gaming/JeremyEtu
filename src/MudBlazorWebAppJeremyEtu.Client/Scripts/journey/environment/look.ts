// Palette d'un biome (« look ») : dérivation depuis le niveau, poids et mélange A/B.
import * as THREE from 'three/webgpu';
import { biomeKind } from '../WorldSequence.ts';
import { DEFAULT_LIGHT, RUINS_LIGHT, SKYWAY_FASCIA } from './tuning.ts';
import { lerp } from './math.ts';
import type { EnvLevel, Look, LookColorKey, LookScalarKey, LookWeights } from './types.ts';
import { LAYER_LEADS, layerBlend } from '../TimeOfDay.ts';
import { required } from '../../shared/required.ts';

export const skywayFasciaFor = (level: EnvLevel | null | undefined) =>
    level ? (biomeKind(level.id) === 'ruins' ? RUINS_LIGHT.deckFascia : SKYWAY_FASCIA) : 0;
const STONE_CREAM = new THREE.Color(0xe6d9c3);
const scratchColor = new THREE.Color();
// The entry of a ridge layer (far to near); a look always holds three.
export const ridgeAt = <T>(layers: readonly T[], layer: number) => required(layers[layer], 'ridge layer');

export function createLook(): Look {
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
export function stoneBase(target: THREE.Color, level: EnvLevel) {
    return target.set(level.midColor).lerp(STONE_CREAM, 0.55);
}

export function writeLook(look: Look, level: EnvLevel, baseStone: THREE.Color) {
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
    ridgeAt(look.ridgeDays, 0).copy(look.bottom).lerp(look.mid, 0.23);
    ridgeAt(look.ridgeDays, 1).copy(look.bottom).lerp(look.mid, 0.55);
    ridgeAt(look.ridgeDays, 2).copy(look.mid).lerp(look.ground, 0.46);
    ridgeAt(look.ridgeNights, 0).copy(look.top).lerp(look.bottom, 0.35).multiplyScalar(0.16);
    ridgeAt(look.ridgeNights, 1).copy(look.top).lerp(look.mid, 0.25).multiplyScalar(0.12);
    ridgeAt(look.ridgeNights, 2).copy(look.top).lerp(look.ground, 0.3).multiplyScalar(0.09);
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
export function createWeights(): LookWeights {
    return { sky: 0, light: 0, ground: 0, ridges: [0, 0, 0] };
}

export function computeWeights(weights: LookWeights, blend: number) {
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
export function mixLooks(target: Look, a: Look, b: Look, weights: LookWeights) {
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
    for (const [i, weight] of ridges.entries()) {
        ridgeAt(target.ridgeDays, i).copy(ridgeAt(a.ridgeDays, i)).lerp(ridgeAt(b.ridgeDays, i), weight);
        ridgeAt(target.ridgeNights, i).copy(ridgeAt(a.ridgeNights, i)).lerp(ridgeAt(b.ridgeNights, i), weight);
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

const copyWeights = createWeights();

export function copyLook(target: Look, source: Look) {
    return mixLooks(target, source, source, computeWeights(copyWeights, 0));
}
