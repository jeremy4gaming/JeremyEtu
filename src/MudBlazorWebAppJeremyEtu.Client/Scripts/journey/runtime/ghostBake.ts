// Ghost bake (ISS-040, split out of Ghost.ts): the rider template's visible parts
// baked in their rest pose into one set of CPU arrays (position + baked-shade
// colour + index), shared read-only by every ghost of that template. Ghost.ts
// re-exports bakeGhostRider and GhostBake.
import * as THREE from 'three/webgpu';
import { required } from '../../shared/required.ts';

export interface GhostBake {
    position: Float32Array;
    color: Float32Array;
    index: Uint16Array | Uint32Array;
    parts: number;
}
const GHOST_COLOR = '#c6eff7';
// Parts left out of the bake: the hand wing is hidden unless gliding.
const SKIPPED_PARTS = new Set(['HandWing']);
// Baked light (rider-local; the ghost only turns about z, the camera looks down −z).
const LIGHT = (() => {
    const l = [0.35, 0.8, 0.5],
        n = Math.hypot(...l);
    return l.map((v) => v / n);
})();
const SHADE_MIN = 0.62; // shade = SHADE_MIN + (1 − SHADE_MIN)·max(0, n·L)

// Matrix or vector element (column-major 4×4, 16-element matrixWorld, or a fixed-size vector): always in range.
const element = (values: readonly number[], index: number) => required(values[index], 'elements[index]');

// ---------------------------------------------------------------- bake (once per rider template)
function multiply4(a: number[], b: number[], out: number[]) {
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
            out[c * 4 + r] =
                element(a, r) * element(b, c * 4) +
                element(a, 4 + r) * element(b, c * 4 + 1) +
                element(a, 8 + r) * element(b, c * 4 + 2) +
                element(a, 12 + r) * element(b, c * 4 + 3);
        }
    }
    return out;
}

// Inverse of an affine column-major 4×4 (the template root's world matrix).
function invertAffine(m: number[]): number[] {
    const a = element(m, 0),
        b = element(m, 1),
        c = element(m, 2),
        d = element(m, 4),
        e = element(m, 5),
        f = element(m, 6),
        g = element(m, 8),
        h = element(m, 9),
        i = element(m, 10);
    const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
    if (!det) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const k = 1 / det;
    const r = [
        (e * i - f * h) * k,
        (c * h - b * i) * k,
        (b * f - c * e) * k,
        0,
        (f * g - d * i) * k,
        (a * i - c * g) * k,
        (c * d - a * f) * k,
        0,
        (d * h - e * g) * k,
        (b * g - a * h) * k,
        (a * e - b * d) * k,
        0,
        0,
        0,
        0,
        1,
    ];
    const tx = element(m, 12),
        ty = element(m, 13),
        tz = element(m, 14);
    r[12] = -(element(r, 0) * tx + element(r, 4) * ty + element(r, 8) * tz);
    r[13] = -(element(r, 1) * tx + element(r, 5) * ty + element(r, 9) * tz);
    r[14] = -(element(r, 2) * tx + element(r, 6) * ty + element(r, 10) * tz);
    return r;
}

function visibleParts(object: THREE.Object3D, out: THREE.Mesh[]) {
    if (!object.visible || SKIPPED_PARTS.has(object.name) || SKIPPED_PARTS.has(object.userData?.['name'])) return out;
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry?.getAttribute?.('position')) out.push(mesh);
    for (const child of object.children) visibleParts(child, out);
    return out;
}

// Rider template → { position: Float32Array, color: Float32Array, index, parts }.
// Every visible mesh in the template's rest pose, relative to the template root,
// ordered back to front (translucent overlaps blend in depth order with
// depthWrite off); colour = ghost tint × part lightness × baked lambert.
export function bakeGhostRider(template: THREE.Object3D, tint = GHOST_COLOR): GhostBake {
    template.updateMatrixWorld(true);
    const toRoot = invertAffine(template.matrixWorld.elements);
    const tintColor = new THREE.Color(tint);
    const parts = visibleParts(template, [])
        .map((mesh) => bakePartTransform(mesh, toRoot))
        .sort((a, b) => a.depth - b.depth);
    const { vertices, indices } = bakeSize(parts);
    const bake: GhostBake = {
        position: new Float32Array(vertices * 3),
        color: new Float32Array(vertices * 3),
        index: vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
        parts: parts.length,
    };
    let v = 0,
        n = 0;
    for (const { mesh, matrix } of parts) {
        const geometry = mesh.geometry;
        const source = geometry.getAttribute('position');
        bakePartVertices(bake, mesh, matrix, tintColor, v);
        n = bakePartIndices(bake.index, geometry, n, v);
        v += source.count;
    }
    return bake;
}

type BakePart = { mesh: THREE.Mesh; matrix: number[]; depth: number };

// Profondeur moyenne le long de l'axe de vue du gabarit (pose de repos), pour l'ordre arrière → avant.
function bakePartTransform(mesh: THREE.Mesh, toRoot: number[]): BakePart {
    const matrix = multiply4(toRoot, mesh.matrixWorld.elements, new Array(16));
    const position = mesh.geometry.getAttribute('position');
    let z = 0;
    for (let i = 0; i < position.count; i++)
        z +=
            element(matrix, 2) * position.getX(i) +
            element(matrix, 6) * position.getY(i) +
            element(matrix, 10) * position.getZ(i) +
            element(matrix, 14);
    return { mesh, matrix, depth: position.count ? z / position.count : 0 };
}

function bakeSize(parts: BakePart[]) {
    let vertices = 0,
        indices = 0;
    for (const { mesh } of parts) {
        const count = mesh.geometry.getAttribute('position').count;
        vertices += count;
        indices += mesh.geometry.index ? mesh.geometry.index.count : count;
    }
    return { vertices, indices };
}

// Part lightness keeps coat / face / board apart without textures.
function partLightness(mesh: THREE.Mesh) {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const c = (material as THREE.MeshStandardMaterial | undefined)?.color;
    const lum = c ? 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b : 0.25;
    return 0.74 + 0.36 * Math.min(1, Math.sqrt(Math.max(0, lum)));
}

// Positions et couleurs teintées et éclairées (cuites) d'une partie, à partir du sommet `v`.
function bakePartVertices(bake: GhostBake, mesh: THREE.Mesh, m: number[], tintColor: THREE.Color, v: number) {
    const geometry = mesh.geometry;
    const source = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const light = partLightness(mesh);
    // Normal matrix: the upper 3×3 is rotation × axis scale S in the GLB rig,
    // so its inverse-transpose is M·S⁻² (then normalised).
    const sx2 = element(m, 0) * element(m, 0) + element(m, 1) * element(m, 1) + element(m, 2) * element(m, 2) || 1;
    const sy2 = element(m, 4) * element(m, 4) + element(m, 5) * element(m, 5) + element(m, 6) * element(m, 6) || 1;
    const sz2 = element(m, 8) * element(m, 8) + element(m, 9) * element(m, 9) + element(m, 10) * element(m, 10) || 1;
    for (let i = 0; i < source.count; i++) {
        const x = source.getX(i),
            y = source.getY(i),
            z = source.getZ(i);
        bake.position[(v + i) * 3] = element(m, 0) * x + element(m, 4) * y + element(m, 8) * z + element(m, 12);
        bake.position[(v + i) * 3 + 1] = element(m, 1) * x + element(m, 5) * y + element(m, 9) * z + element(m, 13);
        bake.position[(v + i) * 3 + 2] = element(m, 2) * x + element(m, 6) * y + element(m, 10) * z + element(m, 14);
        let shade = 1;
        if (normals) {
            const ax = normals.getX(i) / sx2,
                ay = normals.getY(i) / sy2,
                az = normals.getZ(i) / sz2;
            const nx = element(m, 0) * ax + element(m, 4) * ay + element(m, 8) * az,
                ny = element(m, 1) * ax + element(m, 5) * ay + element(m, 9) * az,
                nz = element(m, 2) * ax + element(m, 6) * ay + element(m, 10) * az;
            const len = Math.hypot(nx, ny, nz) || 1;
            shade =
                SHADE_MIN +
                (1 - SHADE_MIN) *
                    Math.max(0, (nx * element(LIGHT, 0) + ny * element(LIGHT, 1) + nz * element(LIGHT, 2)) / len);
        }
        const k = light * shade;
        bake.color[(v + i) * 3] = Math.min(1, tintColor.r * k);
        bake.color[(v + i) * 3 + 1] = Math.min(1, tintColor.g * k);
        bake.color[(v + i) * 3 + 2] = Math.min(1, tintColor.b * k);
    }
}

// Indices d'une partie, rebasés sur le sommet `v` ; renvoie le prochain emplacement d'index.
function bakePartIndices(index: GhostBake['index'], geometry: THREE.BufferGeometry, n: number, v: number) {
    if (geometry.index) {
        const src = geometry.index;
        for (let i = 0; i < src.count; i++) index[n + i] = src.getX(i) + v;
        return n + src.count;
    }
    const count = geometry.getAttribute('position').count;
    for (let i = 0; i < count; i++) index[n + i] = v + i;
    return n + count;
}
