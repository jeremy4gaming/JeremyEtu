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
import { MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    cos,
    instancedBufferAttribute,
    positionGeometry,
    pow,
    sin,
    texture as tslTexture,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';
import { particleLook } from './Particles.ts';
import type { Particle, ParticleLook } from './Particles.ts';
import { createAtlas } from './FxArt.ts';
import type { AtlasRect } from './FxArt.ts';

const FX_Z = 5.2;
const MIN_ALPHA = 0.004;

export type FxLayer = {
    mesh: THREE.Mesh;
    geometry: THREE.InstancedBufferGeometry;
    material: MeshBasicNodeMaterial;
    pos: THREE.InstancedBufferAttribute;
    uv: THREE.InstancedBufferAttribute;
    col: THREE.InstancedBufferAttribute;
    rot: THREE.InstancedBufferAttribute;
    count: number;
};
export type FxParticleSource = { items: readonly Particle[] };
export type FxAtlas = { texture: THREE.Texture; rects: Record<string, AtlasRect>; dispose?: () => void };
type FxCamera = THREE.OrthographicCamera | THREE.PerspectiveCamera;
type ViewBounds = { minX: number; maxX: number; minY: number; maxY: number };

// Instanced quads: per-instance position/size (iPos), atlas rect (iUv), colour + alpha (iCol, authored in sRGB) and rotation (iRot).
// The atlas is uploaded premultiplied, so the shader emits premultiplied colour and both blends use explicit factors.
function createLayerMaterial(
    texture: THREE.Texture,
    additive: boolean,
    attributes: Pick<FxLayer, 'pos' | 'uv' | 'col' | 'rot'>
) {
    const iPos = instancedBufferAttribute(attributes.pos) as unknown as Node<'vec4'>;
    const iUv = instancedBufferAttribute(attributes.uv) as unknown as Node<'vec4'>;
    const iCol = instancedBufferAttribute(attributes.col) as unknown as Node<'vec4'>;
    const iRot = instancedBufferAttribute(attributes.rot) as unknown as Node<'float'>;
    const c = cos(iRot);
    const s = sin(iRot);
    const q = positionGeometry.xy.mul(iPos.zw);
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
    });
    material.positionNode = vec3(iPos.xy.add(vec2(c.mul(q.x).sub(s.mul(q.y)), s.mul(q.x).add(c.mul(q.y)))), 0);
    const texel = tslTexture(texture, iUv.xy.add(positionGeometry.xy.add(0.5).mul(iUv.zw)));
    const color = vec4(pow(iCol.rgb, vec3(2.2)), iCol.a);
    material.fragmentNode = vec4(texel.rgb.mul(color.rgb).mul(color.a), texel.a.mul(color.a));
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
    return material;
}

function createLayer(capacity: number, texture: THREE.Texture, additive: boolean, order: number): FxLayer {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const instanced = (size: number) => {
        const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
        attribute.setUsage(THREE.DynamicDrawUsage);
        return attribute;
    };
    const pos = instanced(4);
    const uv = instanced(4);
    const col = instanced(4);
    const rot = instanced(1);
    geometry.setAttribute('iPos', pos);
    geometry.setAttribute('iUv', uv);
    geometry.setAttribute('iCol', col);
    geometry.setAttribute('iRot', rot);
    geometry.instanceCount = 0;
    const material = createLayerMaterial(texture, additive, { pos, uv, col, rot });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.visible = false;
    mesh.name = additive ? 'fx-additive' : 'fx-normal';
    return { mesh, geometry, material, pos, uv, col, rot, count: 0 };
}

function flush(layer: FxLayer) {
    const count = layer.count;
    layer.geometry.instanceCount = count;
    layer.mesh.visible = count > 0;
    for (const attribute of [layer.pos, layer.uv, layer.col, layer.rot]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = true;
    }
}

function viewBounds(camera: FxCamera | null): ViewBounds | null {
    if (!camera || !('isOrthographicCamera' in camera) || !camera.isOrthographicCamera) return null;
    const halfW = (camera.right - camera.left) / (2 * camera.zoom);
    const halfH = (camera.top - camera.bottom) / (2 * camera.zoom);
    return {
        minX: camera.position.x - halfW,
        maxX: camera.position.x + halfW,
        minY: camera.position.y - halfH,
        maxY: camera.position.y + halfH,
    };
}

function isOutside(item: Particle, bounds: ViewBounds, width: number, height: number) {
    const reach = (width > height ? width : height) * 0.75;
    return (
        item.x < bounds.minX - reach ||
        item.x > bounds.maxX + reach ||
        item.y < bounds.minY - reach ||
        item.y > bounds.maxY + reach
    );
}

function writeInstance(layer: FxLayer, item: Particle, rect: AtlasRect, look: ParticleLook) {
    const at = layer.count++;
    const pos = layer.pos.array;
    const uv = layer.uv.array;
    const col = layer.col.array;
    const p4 = at * 4;
    pos[p4] = item.x;
    pos[p4 + 1] = item.y;
    pos[p4 + 2] = look.width * rect.ax;
    pos[p4 + 3] = look.height * rect.ay;
    uv[p4] = rect.u0;
    uv[p4 + 1] = rect.v0;
    uv[p4 + 2] = rect.du;
    uv[p4 + 3] = rect.dv;
    col[p4] = look.r;
    col[p4 + 1] = look.g;
    col[p4 + 2] = look.b;
    col[p4 + 3] = look.alpha;
    layer.rot.array[at] = look.rot;
}

export function createFxRenderer({
    capacity = 320,
    atlas = null,
    order = 40,
}: { capacity?: number; atlas?: FxAtlas | null; order?: number } = {}) {
    const art = atlas ?? createAtlas();
    // Light first, painted shapes on top: an outlined impact star keeps its silhouette over the glow behind it.
    const additive = createLayer(capacity, art.texture, true, order);
    const normal = createLayer(capacity, art.texture, false, order + 1);
    const object = new THREE.Group();
    object.name = 'fx';
    object.position.z = FX_Z;
    object.add(additive.mesh, normal.mesh);
    const look = { width: 0, height: 0, rot: 0, alpha: 0, r: 0, g: 0, b: 0 };
    // The most recent frame: how many instances went to each draw (for the debug overlay and tests).
    const stats = { normal: 0, additive: 0, culled: 0 };
    let disposed = false;
    return {
        object,
        stats,
        update(particles: FxParticleSource, camera: FxCamera | null = null) {
            if (disposed) return;
            const items = particles.items;
            const rects = art.rects;
            const bounds = viewBounds(camera);
            normal.count = 0;
            additive.count = 0;
            let culled = 0;
            for (let index = 0; index < items.length; index++) {
                const item = items[index];
                const rect = rects[item.sprite];
                if (!rect) continue;
                particleLook(item, look);
                if (look.alpha < MIN_ALPHA) continue;
                if (bounds && isOutside(item, bounds, look.width * rect.ax, look.height * rect.ay)) {
                    culled++;
                    continue;
                }
                const layer = item.base.blend === 'add' ? additive : normal;
                if (layer.count >= capacity) continue;
                writeInstance(layer, item, rect, look);
            }
            flush(normal);
            flush(additive);
            stats.normal = normal.count;
            stats.additive = additive.count;
            stats.culled = culled;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const layer of [normal, additive]) {
                layer.geometry.dispose();
                layer.material.dispose();
            }
            object.removeFromParent();
            object.clear();
            art.dispose?.();
        },
    };
}
