// Flow V2 hazards: obstacles and chasm lip stones, one level-lifetime InstancedMesh
// on the shared rock material (state.featureMeshes.hazards), rewritten with the rails.
import * as THREE from 'three/webgpu';
import type { Color, Material } from 'three/webgpu';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { CHUNK_SIZE } from '../State.ts';
import { course, terrainHeight } from '../Track.ts';
import { ACT_LENGTH, actLayout } from '../../WorldSequence.ts';
import { featureMeshesOf, stoneColor, writeInstance } from './helpers.ts';

export const HAZARD_CAPACITY = 48;
const HAZARD_Z = 0.8,
    HAZARD_DEPTH = 1.3,
    LIP_Z = -1.9;
// Lip edge slab: 1 u along the lip, 0.1 u thick, spanning the playfield depth
// (z −2.6…+0.8, just behind the rider at z 1), with its outer end at the edge.
const LIP_EDGE = Object.freeze({ length: 1, thickness: 0.1, depth: 3.4, z: -0.9 });

type ActLayout = NonNullable<ReturnType<typeof actLayout>>;
type Rock = ActLayout['rocks'][number];
type Gap = ActLayout['gaps'][number];
type HazardColors = { dark: Color; lip: Color; edge: Color };
type PutHazard = (
    color: Color,
    x: number,
    y: number,
    z: number,
    angle: number,
    sx: number,
    sy: number,
    sz: number
) => void;

export function createHazardMesh(material: Material, level: JourneyLevel) {
    const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), material, HAZARD_CAPACITY);
    mesh.name = 'Journey_hazards';
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    // Hazards read dark and matte against the sand (warm stays interactive);
    // the lip stones that mark a chasm's edges are pale.
    const dark = stoneColor(new THREE.Color(), new THREE.Color(level.groundColor).multiplyScalar(0.55).getHex());
    for (let i = 0; i < HAZARD_CAPACITY; i++) mesh.setColorAt(i, dark);
    mesh.userData['colors'] = {
        dark,
        lip: stoneColor(new THREE.Color(), 0xeee4d2, 1.02),
        edge: stoneColor(new THREE.Color(), 0xf6ddb0, 1.08),
    };
    return mesh;
}

// Obstacles and lip stones of the visible chunk range (rewritten with the rails).
export function fillHazards(state: JourneyState, first: number, last: number) {
    const mesh = featureMeshesOf(state)?.hazards;
    if (!mesh || !state.level) return;
    const from = Number.isFinite(first) ? first * CHUNK_SIZE : state.x - 2 * CHUNK_SIZE;
    const to = Number.isFinite(last) ? (last + 1) * CHUNK_SIZE : state.x + 3 * CHUNK_SIZE;
    const source = course(state),
        matrices = mesh.instanceMatrix.array,
        colors: HazardColors = mesh.userData['colors'];
    const anchor = Math.floor(from);
    let count = 0;
    const put: PutHazard = (color, x, y, z, angle, sx, sy, sz) => {
        if (count >= HAZARD_CAPACITY) return;
        writeInstance(matrices, count, x - anchor, y, z, angle, sx, sy, sz);
        mesh.setColorAt(count, color);
        count++;
    };
    for (let act = Math.max(0, Math.floor(from / ACT_LENGTH)); act * ACT_LENGTH < to; act++) {
        const layout = actLayout(source, act);
        if (!layout) continue;
        putRocks(put, state, colors, layout.rocks, from, to);
        putGaps(put, colors, layout.gaps, from, to);
    }
    mesh.position.set(anchor, 0, 0);
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function putRocks(
    put: PutHazard,
    state: JourneyState,
    colors: HazardColors,
    rocks: readonly Rock[],
    from: number,
    to: number
) {
    for (const rock of rocks) {
        if (rock.x1 < from || rock.x0 > to) continue;
        const ground = terrainHeight(state, rock.x);
        const tilt = rock.kind === 'pillar' ? 0.04 : ((rock.id % 5) - 2) * 0.12;
        put(
            colors.dark,
            rock.x,
            ground + rock.height * 0.45,
            HAZARD_Z,
            tilt,
            rock.width,
            rock.height * 1.05,
            HAZARD_DEPTH
        );
    }
}

function putGaps(put: PutHazard, colors: HazardColors, gaps: readonly Gap[], from: number, to: number) {
    for (const gap of gaps) {
        if (gap.x1 + 1 < from || gap.x0 - 1 > to) continue;
        put(colors.lip, gap.x0 - 0.35, gap.lipY0 + 0.5, LIP_Z, 0.1, 0.5, 1.6, 0.5);
        put(colors.lip, gap.x1 + 0.35, gap.lipY1 + 0.5, LIP_Z, -0.1, 0.5, 1.6, 0.5);
        put(
            colors.edge,
            gap.x0 - LIP_EDGE.length / 2,
            gap.lipY0 + 0.02,
            LIP_EDGE.z,
            0,
            LIP_EDGE.length,
            LIP_EDGE.thickness,
            LIP_EDGE.depth
        );
        put(
            colors.edge,
            gap.x1 + LIP_EDGE.length / 2,
            gap.lipY1 + 0.02,
            LIP_EDGE.z,
            0,
            LIP_EDGE.length,
            LIP_EDGE.thickness,
            LIP_EDGE.depth
        );
    }
}
