import type * as THREE from 'three/webgpu';
import { ACT_LENGTH, biomeKind, forkOfAct, worldAct } from '../WorldSequence.ts';
import type { BiomeKind } from '../WorldSequence.ts';
import { BALLOON } from './animate.ts';
import { requiredNode } from './nodes.ts';
import type { SceneryBuild } from './types.ts';

const forkMarkers: Partial<Record<BiomeKind, string | null>> = { desert: null, canyon: 'CanyonStela_04' };
// [offset from the fork entry, asset, scale]
const FORK_MARKERS: [number, string, number][] = [
    [-9, 'DesertBanner_00', 0.8],
    [2, 'DesertBanner_06', 0.6],
    [16, 'DesertBanner_09', 0.55],
];

// Act hero at local x = 20: [node, scale, fallback node, fallback scale].
// V6 (ISS-041): the desert balloon uses BALLOON.scale (below).
const landmarks: Record<BiomeKind, [string, number] | [string, number, string, number]> = {
    desert: ['DesertBalloon', 1.4],
    canyon: ['CanyonGate', 1.75],
    oasis: ['OasisSanctuary', 1.75],
    ruins: ['RuinsMoonGate', 1.4, 'CanyonArch_11', 2.4],
};

function actKindAt(build: SceneryBuild, x: number): BiomeKind {
    return build.sequence ? biomeKind(build.sequence.levelAt(x).id) : worldAct(build.level.id, x).kind;
}

// Desert banners, canyon stelae; any other biome keeps the lantern.
function markerAssetName(kind: BiomeKind, fallback: string) {
    return Object.hasOwn(forkMarkers, kind) ? (forkMarkers[kind] ?? fallback) : 'OasisLantern_03';
}

export function addForkMarkers(build: SceneryBuild) {
    const { group, animated, start, end, heightAt, assets, level, sequence } = build;
    const source = sequence ?? level;
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        // Flow V2: markers telegraph the act's own fork (none: no markers).
        const fork = forkOfAct(source, act);
        if (!fork) continue;
        for (const [offset, name, scale] of FORK_MARKERS) {
            const x = fork.start + offset;
            if (x < start || x >= end) continue;
            const markerName = markerAssetName(actKindAt(build, x), name);
            const marker = requiredNode(assets.scenery, markerName).clone(true);
            marker.position.set(x, heightAt(x) + (offset < 0 ? -0.5 : 0.4), -3.8);
            marker.scale.setScalar(scale);
            group.add(marker);
            if (markerName.includes('Banner') || markerName.includes('Lantern')) {
                marker.userData['sway'] = 0.03;
                marker.userData['phase'] = x;
                animated.push(marker);
            }
        }
    }
}

function landmarkTemplate(
    scenery: THREE.Object3D,
    name: string,
    scale: number,
    fallback: string | undefined,
    fallbackScale: number | undefined
) {
    const template = scenery.getObjectByName(name);
    if (template) return { node: template, scale };
    if (fallback === undefined || fallbackScale === undefined)
        throw new Error(`Journey scenery asset ${name} is missing`);
    return { node: requiredNode(scenery, fallback), scale: fallbackScale };
}

function floatBalloon(landmark: THREE.Object3D, scale: number, animated: THREE.Object3D[]) {
    animated.push(landmark);
    landmark.position.y += BALLOON.altitude;
    landmark.userData['float'] = true;
    landmark.userData['baseY'] = landmark.position.y;
    // Envelope top above the pivot (world u) and the current sky-band lift.
    landmark.userData['top'] = BALLOON.top * scale;
    landmark.userData['lift'] = 0;
}

export function addLandmarks(build: SceneryBuild) {
    const { group, animated, start, end, heightAt, assets } = build;
    const firstAct = Math.max(0, Math.floor(start / ACT_LENGTH));
    for (let index = firstAct; index * ACT_LENGTH < end; index++) {
        const x = index * ACT_LENGTH + 20;
        if (x < start || x >= end) continue;
        const heroKind = actKindAt(build, x);
        const [name, scale, fallback, fallbackScale] = landmarks[heroKind] ?? landmarks.desert;
        const template = landmarkTemplate(assets.scenery, name, scale, fallback, fallbackScale);
        const landmark = template.node.clone(true);
        let ground = heightAt(x);
        // The moon gate is ~6.5 u wide: seat both plinths on the terraces.
        if (heroKind === 'ruins') ground = Math.min(ground, heightAt(x - 3), heightAt(x + 4));
        landmark.position.set(x, ground - 0.35, -10);
        landmark.scale.setScalar(template.scale);
        group.add(landmark);
        if (landmark.name === 'DesertBalloon') floatBalloon(landmark, template.scale, animated);
    }
}
