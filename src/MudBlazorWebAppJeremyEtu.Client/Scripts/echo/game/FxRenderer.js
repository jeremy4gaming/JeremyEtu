// @ts-check
// Draws the particles: ONE instanced draw call per blend mode (additive, then normal), in front of the
// action (z 5.2) and over everything else (depth test off, high render order).
//
//   const fx = createFxRenderer({ capacity: 320 });
//   scene.add(fx.object);
//   fx.update(particles, camera);   // each frame, after particles.update(dt): fills the instance buffers
//   fx.dispose();
//
// Per instance: centre + size (x, y, width, height), an atlas rectangle (the sprite), colour + alpha and a
// rotation. Velocity-aligned kinds (streaks, sparks) are rotated along their velocity and stretched with
// their speed; fades, grow and twinkle come from `particleLook`. The buffers are filled in place, so a frame
// allocates nothing; instances outside the (orthographic) view are skipped.
import * as THREE from 'three';
import { particleLook } from './Particles.js';
import { createAtlas } from './FxArt.js';

export const FX_Z = 5.2;
const MIN_ALPHA = 0.004;

/**
 * @typedef {{ mesh: THREE.Mesh, geometry: THREE.InstancedBufferGeometry, material: THREE.ShaderMaterial,
 *   pos: THREE.InstancedBufferAttribute, uv: THREE.InstancedBufferAttribute, col: THREE.InstancedBufferAttribute,
 *   rot: THREE.InstancedBufferAttribute, count: number }} FxLayer
 * @typedef {{ items: readonly import('./Particles.js').Particle[] }} FxParticleSource
 * @typedef {{ texture: THREE.Texture, rects: Record<string, import('./FxArt.js').AtlasRect>, dispose?: () => void }} FxAtlas
 */

const VERTEX = /* glsl */ `
attribute vec4 iPos;
attribute vec4 iUv;
attribute vec4 iCol;
attribute float iRot;
varying vec2 vUv;
varying vec4 vCol;
void main() {
    float c = cos(iRot); float s = sin(iRot);
    vec2 q = position.xy * iPos.zw;
    vec2 p = iPos.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    vUv = iUv.xy + (position.xy + 0.5) * iUv.zw;
    // colours are authored in sRGB; the working space is linear
    vCol = vec4(pow(iCol.rgb, vec3(2.2)), iCol.a);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vCol;
void main() {
    vec4 texel = texture2D(uMap, vUv);
    gl_FragColor = vec4(texel.rgb * vCol.rgb * vCol.a, texel.a * vCol.a);
    #include <colorspace_fragment>
}`;

/**
 * @param {number} capacity
 * @param {THREE.Texture} texture
 * @param {boolean} additive
 * @param {number} order
 * @returns {FxLayer}
 */
function createLayer(capacity, texture, additive, order) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    /** @param {number} size */
    const instanced = size => { const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size); attribute.setUsage(THREE.DynamicDrawUsage); return attribute; };
    const pos = instanced(4); const uv = instanced(4); const col = instanced(4); const rot = instanced(1);
    geometry.setAttribute('iPos', pos); geometry.setAttribute('iUv', uv); geometry.setAttribute('iCol', col); geometry.setAttribute('iRot', rot);
    geometry.instanceCount = 0;
    // Premultiplied alpha: the atlas is uploaded premultiplied, so edges stay clean for both blend modes.
    const material = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: texture } }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
        transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true, toneMapped: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false; mesh.name = additive ? 'fx-additive' : 'fx-normal';
    return { mesh, geometry, material, pos, uv, col, rot, count: 0 };
}

/** @param {FxLayer} layer */
function flush(layer) {
    const count = layer.count;
    layer.geometry.instanceCount = count; layer.mesh.visible = count > 0;
    for (const attribute of [layer.pos, layer.uv, layer.col, layer.rot]) { attribute.clearUpdateRanges(); attribute.addUpdateRange(0, count * attribute.itemSize); attribute.needsUpdate = true; }
}

/** @param {{ capacity?: number, atlas?: FxAtlas | null, order?: number }} [options] */
export function createFxRenderer({ capacity = 320, atlas = null, order = 40 } = {}) {
    const art = atlas ?? createAtlas();
    // Light first, painted shapes on top: an outlined impact star keeps its silhouette over the glow behind it.
    const additive = createLayer(capacity, art.texture, true, order);
    const normal = createLayer(capacity, art.texture, false, order + 1);
    const object = new THREE.Group(); object.name = 'fx'; object.position.z = FX_Z; object.add(additive.mesh, normal.mesh);
    const look = { width: 0, height: 0, rot: 0, alpha: 0, r: 0, g: 0, b: 0 };
    // The most recent frame: how many instances went to each draw (for the debug overlay and tests).
    const stats = { normal: 0, additive: 0, culled: 0 };
    let disposed = false;
    return {
        object, stats,
        /**
         * @param {FxParticleSource} particles
         * @param {THREE.OrthographicCamera | THREE.PerspectiveCamera | null} [camera]
         */
        update(particles, camera = null) {
            if (disposed) return;
            const items = particles.items; const rects = art.rects;
            let ortho = false; let minX = 0; let maxX = 0; let minY = 0; let maxY = 0;
            if (camera && 'isOrthographicCamera' in camera && camera.isOrthographicCamera) {
                const halfW = (camera.right - camera.left) / (2 * camera.zoom); const halfH = (camera.top - camera.bottom) / (2 * camera.zoom);
                minX = camera.position.x - halfW; maxX = camera.position.x + halfW; minY = camera.position.y - halfH; maxY = camera.position.y + halfH; ortho = true;
            }
            normal.count = 0; additive.count = 0; let culled = 0;
            for (let index = 0; index < items.length; index++) {
                const item = items[index];
                const rect = rects[item.sprite];
                if (!rect) continue;
                particleLook(item, look);
                if (look.alpha < MIN_ALPHA) continue;
                const width = look.width * rect.ax; const height = look.height * rect.ay;
                if (ortho) { const reach = (width > height ? width : height) * 0.75; if (item.x < minX - reach || item.x > maxX + reach || item.y < minY - reach || item.y > maxY + reach) { culled++; continue; } }
                const layer = item.base.blend === 'add' ? additive : normal;
                if (layer.count >= capacity) continue;
                const at = layer.count++;
                const pos = layer.pos.array; const uv = layer.uv.array; const col = layer.col.array;
                const p4 = at * 4;
                pos[p4] = item.x; pos[p4 + 1] = item.y; pos[p4 + 2] = width; pos[p4 + 3] = height;
                uv[p4] = rect.u0; uv[p4 + 1] = rect.v0; uv[p4 + 2] = rect.du; uv[p4 + 3] = rect.dv;
                col[p4] = look.r; col[p4 + 1] = look.g; col[p4 + 2] = look.b; col[p4 + 3] = look.alpha;
                layer.rot.array[at] = look.rot;
            }
            flush(normal); flush(additive);
            stats.normal = normal.count; stats.additive = additive.count; stats.culled = culled;
        },
        dispose() {
            if (disposed) return; disposed = true;
            for (const layer of [normal, additive]) { layer.geometry.dispose(); layer.material.dispose(); }
            object.removeFromParent(); object.clear();
            art.dispose?.();
        }
    };
}
