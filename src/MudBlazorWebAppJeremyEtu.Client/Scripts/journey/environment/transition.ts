// Transitions de look (R2b) : emplacement A (niveau courant) et B (cible), mélangés dans les uniforms et lumières.
import * as THREE from 'three/webgpu';
import type { BiomeMaterials } from './biome.ts';
import { computeWeights, copyLook, createWeights, mixLooks, ridgeAt, writeLook } from './look.ts';
import { lerp } from './math.ts';
import type { GroundSurfaces } from './ground.ts';
import type { Landscape } from './landscape.ts';
import type { EnvironmentView, EnvLevel, Look } from './types.ts';
import type { SkyLookUniforms } from './uniforms.ts';

export interface TransitionDeps {
    lookA: Look;
    lookB: Look;
    baseStone: THREE.Color;
    skyLook: SkyLookUniforms;
    ground: Pick<GroundSurfaces, 'sandDark' | 'sandBase' | 'sandLight' | 'sandHighlight' | 'deckAmount'>;
    landscape: Pick<Landscape, 'rockTint' | 'ridgeDays' | 'ridgeNights'>;
    hemisphere: THREE.HemisphereLight;
    sunlight: THREE.DirectionalLight;
    biome: BiomeMaterials;
    view: EnvironmentView;
}

export function createTransition(deps: TransitionDeps) {
    const { lookA, lookB, baseStone, skyLook, ground, landscape, hemisphere, sunlight, biome, view } = deps;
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
        for (const [i, weight] of w.ridges.entries()) {
            ridgeAt(landscape.ridgeDays, i)
                .value.copy(ridgeAt(lookA.ridgeDays, i))
                .lerp(ridgeAt(lookB.ridgeDays, i), weight);
            ridgeAt(landscape.ridgeNights, i)
                .value.copy(ridgeAt(lookA.ridgeNights, i))
                .lerp(ridgeAt(lookB.ridgeNights, i), weight);
        }
        const g = w.ground;
        ground.sandDark.value.copy(lookA.sandDark).lerp(lookB.sandDark, g);
        ground.sandBase.value.copy(lookA.sandBase).lerp(lookB.sandBase, g);
        ground.sandLight.value.copy(lookA.sandLight).lerp(lookB.sandLight, g);
        ground.sandHighlight.value.copy(lookA.accent).lerp(lookB.accent, g);
        landscape.rockTint.value.copy(lookA.rockTint).lerp(lookB.rockTint, g);
        ground.deckAmount.value = lerp(lookA.deckAmount, lookB.deckAmount, g);
        // Geometry/label fields follow the dominant look (read at chunk build).
        const dominant = g >= 0.5 ? lookB : lookA;
        view.skywayFascia = dominant.fascia;
        view.biome = dominant.ruins ? 'ruins' : 'default';
        view.levelId = dominant.id;
        const brass = lerp(lookA.brass, lookB.brass, g);
        const brassSource =
            lookB.brass > 0 && !(lookA.brass > 0)
                ? lookB.brassColor
                : lookA.brass > 0 && !(lookB.brass > 0)
                  ? lookA.brassColor
                  : null;
        if (brassSource) biome.brassEmissive.copy(brassSource);
        else biome.brassEmissive.copy(lookA.brassColor).lerp(lookB.brassColor, g);
        biome.setBrass(brass);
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

    // Le pilote a quitté la zone : après le milieu, B est le niveau courant ;
    // avant, le rider a fait demi-tour : retour doux vers A.
    function leaveZone() {
        if (!transition.live) return;
        if (transition.blend >= 1) promote();
        else if (transition.blend > 0)
            settleTo((transition.blend >= 0.5 ? lookB.level : lookA.level) as EnvLevel); // both looks were written at creation
        else transition.live = false;
    }

    // Nouvelle cible en cours de route : garder ce qui est affiché et repartir de là.
    function retarget(levelB: EnvLevel) {
        if (transition.live && transition.blend > 0) freeze();
        if (levelB.id !== lookB.id) writeLook(lookB, levelB, baseStone);
        transition.live = true;
        transition.blend = -1;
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
            leaveZone();
            return;
        }
        const b = THREE.MathUtils.clamp(Number(blend) || 0, 0, 1);
        if (levelB.id !== lookB.id || !transition.live) retarget(levelB);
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

    // Par frame, avant l'horloge : termine une transition en cours et applique la palette si elle est sale.
    function advance(deltaTime: number) {
        if (transition.settling) {
            transition.blend = Math.min(1, transition.blend + Math.max(0, deltaTime) / SETTLE_SECONDS);
            transition.dirty = true;
            if (transition.blend >= 1) promote();
        }
        if (transition.dirty) applyPalette();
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

    return {
        transition,
        mixed,
        advance,
        setTransition,
        adoptLevel,
        setSkyLookB,
        setSkyBlend,
        swapSkyLooks,
    };
}

export type Transition = ReturnType<typeof createTransition>;
