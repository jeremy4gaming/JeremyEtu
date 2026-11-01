// R2 features (state.featureMeshes, Features.js placement): every visible rail
// (stone body, joint-cut warm top edge, posts and lead-in plinth) is one
// InstancedMesh on the shared rock material; thermal columns (soft haze and
// rising motes) are one additive InstancedMesh. Both live for the level.
import * as THREE from 'three/webgpu';
import type { Color } from 'three/webgpu';
import { uniform, uv, length, vec2, smoothstep } from 'three/tsl';
import { railsInRange, thermalsInRange, railY, RAIL_JOINT } from '../../Features.ts';
import { biomeKind, skywayHeight } from '../../WorldSequence.ts';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { CHUNK_SIZE } from '../State.ts';
import { course, levelAt, terrainHeight } from '../Track.ts';
import { createHazardMesh } from './hazards.ts';
import { featureMeshesOf, required, stoneColor, writeInstance } from './helpers.ts';
import type { FeatureMeshes, RailColors } from './types.ts';

const RAIL_CAPACITY = 96; // ~4 visible rails x (body + <= 12 edges + posts + plinth)
const RAIL_BODY = 0.34,
    RAIL_DEPTH = 0.56,
    RAIL_Z = 0.6;
const EDGE_HEIGHT = 0.07,
    EDGE_GAP = 0.08;
const POST_WIDTH = 0.34,
    POST_SPACING = 9;
const THERMAL_SLOTS = 2,
    THERMAL_HAZE = 2,
    THERMAL_MOTES = 36;
const THERMAL_STRIDE = THERMAL_HAZE + THERMAL_MOTES;
export const THERMAL_DUST = Object.freeze({ desert: 0xf6dcb4, canyon: 0xf3cdbb, oasis: 0xf4ecd8, ruins: 0xefe4d6 });

export function createFeatureMeshes(state: JourneyState, level: JourneyLevel) {
    const material =
        required(state.environment, 'environment').rockMaterial ?? new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, RAIL_CAPACITY);
    rails.name = 'Journey_rails';
    rails.count = 0;
    rails.visible = false;
    rails.receiveShadow = true;
    rails.frustumCulled = false;
    const base = new THREE.Color(level.midColor).lerp(new THREE.Color(0xe6d9c3), 0.55);
    const colors = {
        body: stoneColor(new THREE.Color(), base.getHex()),
        post: stoneColor(new THREE.Color(), base.getHex(), 0.78),
        edge: stoneColor(new THREE.Color(), 0xfbe9c8, 1.05),
    };
    for (let i = 0; i < RAIL_CAPACITY; i++) rails.setColorAt(i, colors.body);
    const dust = new THREE.Color(THERMAL_DUST[biomeKind(level.id)] ?? 0xf6dcb4);
    // Voyage: rail stone per level (built once per level id, never per frame).
    const levelColors = new Map([[level.id, colors]]);
    const thermalMaterial = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
    });
    thermalMaterial.colorNode = uniform(dust);
    thermalMaterial.opacityNode = smoothstep(0.5, 0.08, length(uv().sub(vec2(0.5)))).mul(uniform(0.9));
    const thermals = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        thermalMaterial,
        THERMAL_SLOTS * THERMAL_STRIDE
    );
    thermals.name = 'Journey_thermals';
    thermals.count = 0;
    thermals.visible = false;
    thermals.frustumCulled = false;
    if (THREE.DynamicDrawUsage !== undefined) thermals.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    const white = new THREE.Color();
    for (let slot = 0; slot < THERMAL_SLOTS; slot++) {
        for (let i = 0; i < THERMAL_STRIDE; i++) {
            // Additive: the instance colour is the brightness (haze faint, motes brighter).
            const intensity = i === 0 ? 0.07 : i === 1 ? 0.1 : 0.45 + (i % 5) * 0.08;
            thermals.setColorAt(slot * THERMAL_STRIDE + i, white.setScalar(intensity));
        }
    }
    const hazards = createHazardMesh(material, level);
    required(state.scene, 'scene').add(rails, thermals, hazards);
    state.featureMeshes = { rails, thermals, hazards, colors, levelColors, dust, railList: [], thermalList: [] };
}

function railColors(features: FeatureMeshes, level: JourneyLevel): RailColors {
    let colors = features.levelColors.get(level.id);
    if (!colors) {
        const base = new THREE.Color(level.midColor).lerp(new THREE.Color(0xe6d9c3), 0.55);
        colors = {
            body: stoneColor(new THREE.Color(), base.getHex()),
            post: stoneColor(new THREE.Color(), base.getHex(), 0.78),
            edge: stoneColor(new THREE.Color(), 0xfbe9c8, 1.05),
        };
        features.levelColors.set(level.id, colors);
    }
    return colors;
}

function railSurface(state: JourneyState, rail: { route: string }, x: number) {
    const ground = terrainHeight(state, x);
    return rail.route === 'skyway' ? (skywayHeight(levelAt(state, x), x, ground) ?? ground) : ground;
}

// Rails of the visible chunk range; rewritten only when that range changes.
export function fillRails(state: JourneyState, first: number, last: number) {
    const features = featureMeshesOf(state);
    if (!features || !state.level) return;
    const from = Number.isFinite(first) ? first * CHUNK_SIZE : state.x - 2 * CHUNK_SIZE;
    const to = Number.isFinite(last) ? (last + 1) * CHUNK_SIZE : state.x + 3 * CHUNK_SIZE;
    const list = railsInRange(course(state), from, to, features.railList);
    const mesh = features.rails,
        matrices = mesh.instanceMatrix.array;
    let colors = features.colors;
    const [head] = list;
    const anchor = head ? head.plinth : 0;
    let count = 0;
    const put = (color: Color, x: number, y: number, angle: number, sx: number, sy: number, sz: number) => {
        if (count >= RAIL_CAPACITY) return;
        writeInstance(matrices, count, x - anchor, y, RAIL_Z, angle, sx, sy, sz);
        mesh.setColorAt(count, color);
        count++;
    };
    for (const rail of list) {
        if (state.sequence) colors = railColors(features, state.sequence.levelOfAct(rail.act));
        const angle = Math.atan(rail.slope),
            stretch = 1 / Math.cos(angle);
        const midX = (rail.x0 + rail.x1) / 2;
        put(colors.body, midX, railY(rail, midX) - RAIL_BODY / 2, angle, rail.length * stretch, RAIL_BODY, RAIL_DEPTH);
        // Warm top edge cut at every singing joint, so the rhythm is readable.
        for (let start = rail.x0; start < rail.x1 - 0.2; start += RAIL_JOINT) {
            const end = Math.min(rail.x1, start + RAIL_JOINT);
            const a = start + (start > rail.x0 ? EDGE_GAP : 0),
                b = end - (end < rail.x1 ? EDGE_GAP : 0);
            const x = (a + b) / 2;
            put(
                colors.edge,
                x,
                railY(rail, x) + EDGE_HEIGHT / 2 - 0.02,
                angle,
                (b - a) * stretch,
                EDGE_HEIGHT,
                RAIL_DEPTH + 0.04
            );
        }
        const posts = Math.max(1, Math.ceil((rail.length - 1.4) / POST_SPACING));
        for (let p = 0; p <= posts; p++) {
            const x = rail.x0 + 0.7 + ((rail.length - 1.4) * p) / posts;
            const top = railY(rail, x) - RAIL_BODY,
                bottom = railSurface(state, rail, x) - 0.4;
            if (top - bottom > 0.1)
                put(colors.post, x, (top + bottom) / 2, 0, POST_WIDTH, top - bottom, RAIL_DEPTH - 0.12);
        }
        // Low plinth lead-in before the rail: a telegraph that also reads in portrait.
        const plinthGround = railSurface(state, rail, rail.plinth);
        put(colors.body, rail.plinth, plinthGround + 0.1, 0, 1.4, 0.4, RAIL_DEPTH);
    }
    mesh.position.set(anchor, 0, 0);
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// Per frame: thermal haze and motes of the (at most two) visible columns.
export function animateThermals(state: JourneyState) {
    const features = featureMeshesOf(state),
        camera = state.camera;
    if (!features || !state.level || !camera) return;
    const zoom = camera.zoom || 1;
    const left = camera.isOrthographicCamera ? camera.position.x + camera.left / zoom - 8 : state.x - 40;
    const right = camera.isOrthographicCamera ? camera.position.x + camera.right / zoom + 8 : state.x + 60;
    const list = thermalsInRange(course(state), left, right, features.thermalList);
    const mesh = features.thermals;
    const visible = Math.min(THERMAL_SLOTS, list.length);
    if (visible === 0) {
        if (mesh.visible) {
            mesh.visible = false;
            mesh.count = 0;
        }
        return;
    }
    const matrices = mesh.instanceMatrix.array;
    const time = state.environment?.shared.time.value ?? 0;
    const anchor = required(list[0], 'list[0]').center;
    for (let slot = 0; slot < visible; slot++) {
        const thermal = required(list[slot], 'list[slot]'),
            index = slot * THERMAL_STRIDE;
        const height = thermal.top - thermal.base + 1.5,
            middle = thermal.base + height / 2 - 0.5;
        writeInstance(
            matrices,
            index,
            thermal.center - anchor,
            middle,
            -0.95,
            0,
            thermal.width * 1.25,
            height * 1.15,
            1
        );
        writeInstance(matrices, index + 1, thermal.center - anchor, middle, -0.9, 0, thermal.width * 0.5, height, 1);
        for (let i = 0; i < THERMAL_MOTES; i++) {
            const rate = 0.16 + (i % 7) * 0.025;
            const phase = (time * rate + i * 0.618034) % 1;
            const across = (i * 0.381966) % 1;
            // Motes rise and lean slightly ahead, so the column shows before its base.
            const x = thermal.x0 + across * thermal.width + Math.sin(time * 1.3 + i * 2.1) * 0.3 + phase * 0.9;
            const y = thermal.base + phase * height;
            const size = (0.1 + (i % 4) * 0.035) * Math.sin(Math.PI * phase);
            writeInstance(matrices, index + THERMAL_HAZE + i, x - anchor, y, -0.8 + (i % 6) * 0.1, 0, size, size, 1);
        }
    }
    mesh.position.set(anchor, 0, 0);
    mesh.count = visible * THERMAL_STRIDE;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
}
