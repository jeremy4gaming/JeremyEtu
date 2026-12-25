// The shaders of a course: its colours turn with each part of the song, as those of its landscape do, and what comes on
// screen rises to its place.
import * as THREE from 'three/webgpu';
import { attribute, hue, max, mix, positionLocal, smoothstep, uniform, varying, vec3, vertexColor } from 'three/tsl';
import { smooth } from '../../shared/math.ts';
import type { Light } from '../light.ts';

/** Where an object is. */
export interface Place {
    left: number;
    right: number;
    /** Units below its place where it waits to be on screen; less than 0 when it comes from above. */
    rise: number;
}

/** What the screen shows of a course. */
export interface Sight {
    /** The middle of the screen, and its width. */
    x: number;
    width: number;
    /** Everything is already in its place. */
    still: boolean;
}

/** Share of the screen in which an object finds its place, on the right, then leaves it, on the left. */
const DOORSTEP = 0.1;

/** Light added to what is behind. */
const ADDED = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

/** How far an object still is from its place, for those that have their own mesh: the shaders do the same. */
export function awayFrom({ left, right, rise }: Place, { x, width, still }: Sight) {
    const outside = Math.max(left - x, x - right) / width;
    return still ? 0 : rise * smooth((outside - 0.5) / DOORSTEP + 1);
}

/**
 * Writes on each vertex where its object is. `turns`: whether its colours follow the song; what hurts, throws or changes
 * a runner keeps its own.
 */
export function settle(part: THREE.BufferGeometry, { left, right, rise }: Place, turns: boolean) {
    const { count } = part.getAttribute('position');
    const place = new Float32Array(count * 4);
    for (let index = 0; index < count; index += 1) place.set([left, right, rise, turns ? 1 : 0], index * 4);
    part.setAttribute('place', new THREE.BufferAttribute(place, 4));
    if (!part.hasAttribute('jump')) part.setAttribute('jump', new THREE.BufferAttribute(new Float32Array(count), 1));
    return part;
}

/** The top of a shape climbs this far on each beat. */
export function jumping(part: THREE.BufferGeometry, height: number) {
    part.computeBoundingBox();
    const top = (part.boundingBox?.max.y ?? 0) - 0.01;
    const position = part.getAttribute('position');
    const jump = Float32Array.from({ length: position.count }, (_, index) => (position.getY(index) > top ? height : 0));
    part.setAttribute('jump', new THREE.BufferAttribute(jump, 1));
    return part;
}

/** For what stands still on a course. */
export function createCoursePaint() {
    const [turn, flash] = [uniform(0), uniform(0)];
    const [middle, width, rises] = [uniform(0), uniform(1), uniform(0)];
    const place = attribute('place', 'vec4');
    const outside = max(place.x.sub(middle), middle.sub(place.y)).div(width);
    const away = place.z.mul(smoothstep(0.5 - DOORSTEP, 0.5, outside)).mul(rises);
    const positionNode = positionLocal.add(vec3(0, attribute('jump', 'float').mul(flash).sub(away), 0));
    const color = varying(mix(vertexColor().rgb, hue(vertexColor().rgb, turn), place.w));

    const materials = {
        solid: new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.05 }),
        light: new THREE.MeshBasicNodeMaterial(),
        glow: new THREE.MeshBasicNodeMaterial(ADDED),
    };
    materials.solid.colorNode = color;
    materials.light.colorNode = color.mul(flash.mul(0.5).add(1));
    materials.glow.colorNode = color.mul(flash.mul(1.4).add(0.8));
    for (const material of Object.values(materials)) material.positionNode = positionNode;
    return {
        materials,
        show: (light: Light, sight: Sight) => {
            turn.value = light.turn;
            flash.value = light.flash;
            middle.value = sight.x;
            width.value = sight.width;
            rises.value = sight.still ? 0 : 1;
        },
    };
}

/** For a landscape: at 1, its `brightness` is the one that it is painted with. */
export function createLandscapePaint() {
    const [turn, brightness] = [uniform(0), uniform(1)];
    const solid = new THREE.MeshBasicNodeMaterial();
    const glow = new THREE.MeshBasicNodeMaterial(ADDED);
    for (const material of [solid, glow]) {
        material.colorNode = varying(hue(vertexColor().rgb, turn)).mul(brightness);
    }
    return {
        solid,
        glow,
        show: (light: Light) => {
            turn.value = light.turn;
            brightness.value = light.landscape;
        },
    };
}
