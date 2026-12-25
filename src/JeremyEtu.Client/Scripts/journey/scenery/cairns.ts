import type * as THREE from 'three/webgpu';
import { requiredNode } from '../../shared/meshes.ts';
import { ACT_LENGTH, actLayout } from '../world-sequence.ts';
import { hash } from '../../shared/random.ts';
import type { LayoutSource } from '../world-sequence.ts';
import type { JourneyLevel } from '../runtime/state.ts';
import type { HeightFn } from '../terrain.ts';
import type { SceneryBuild } from './types.ts';

// Step edges of the ruins terraces, lap-relative (lap = level.length).
const STEP_EDGES: number[] = [14, 68, 88, 152, 174];

// origin/limit: the ruins segment's [start, end) in a Voyage (laps are segment-local).
interface CairnSpan {
    start: number;
    end: number;
    origin: number;
    limit: number;
}
type CairnPlacer = (x: number, key: number) => void;

function cairnPlacer(group: THREE.Group, template: THREE.Object3D, heightAt: HeightFn): CairnPlacer {
    return (x, key) => {
        const cairn = template.clone(true);
        cairn.position.set(x, heightAt(x) - 0.08, -3.6);
        cairn.scale.setScalar(0.45);
        cairn.rotation.y = (hash(key, 11) - 0.5) * 0.9;
        group.add(cairn);
    };
}

function addLapCairns(place: CairnPlacer, level: JourneyLevel, span: CairnSpan, introEnd: number) {
    const { start, end, origin, limit } = span;
    const length = level.length;
    for (
        let lap = Math.max(0, Math.floor((start - origin) / length));
        origin + lap * length < Math.min(end, introEnd);
        lap++
    ) {
        for (const [edge, stepEdge] of STEP_EDGES.entries()) {
            const x = origin + lap * length + stepEdge - 1;
            if (x < start || x >= end || x >= limit || x >= introEnd) continue;
            place(x, lap * 5 + edge);
        }
    }
}

function addPhraseCairns(place: CairnPlacer, source: LayoutSource, span: CairnSpan, introEnd: number) {
    const { start, end, limit } = span;
    for (let act = Math.max(1, Math.floor(start / ACT_LENGTH)); act * ACT_LENGTH < end; act++) {
        if (act * ACT_LENGTH < introEnd || act * ACT_LENGTH >= limit) continue;
        const phrases = actLayout(source, act)?.phrases ?? [];
        for (const [i, phrase] of phrases.entries()) {
            if (phrase.type !== 'step') continue;
            const edge = phrase.edge;
            if (typeof edge !== 'number') continue;
            const x = edge - 1;
            if (x >= start && x < end) place(x, act * 16 + i);
        }
    }
}

// A seeded level keeps the authored edges in its intro act only; its
// generated acts mark each 'step' phrase edge instead (layout in world x).
export function addStepCairns(build: SceneryBuild, span: CairnSpan, level: JourneyLevel, source: LayoutSource) {
    const { group, assets, heightAt } = build;
    const place = cairnPlacer(group, requiredNode(assets.scenery, 'DesertCairn'), heightAt);
    const introEnd = level.plan ? span.origin + ACT_LENGTH : Infinity;
    addLapCairns(place, level, span, introEnd);
    if (level.plan) addPhraseCairns(place, source, span, introEnd);
}
