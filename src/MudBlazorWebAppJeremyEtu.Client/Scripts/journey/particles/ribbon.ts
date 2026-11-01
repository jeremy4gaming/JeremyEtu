import { uniform, length, vec2, smoothstep, attribute, mix, float } from 'three/tsl';
import type { ThreeLib } from './types.ts';
import { required } from '../../shared/required.ts';

// ---------------------------------------------------------------------------
// V4 Flow ribbon and aura: one additive plain Mesh, i.e. one draw call while
// Flow shows and 0 when it is off. A ring of recent rider positions (spaced
// ≥ RIBBON.spacing u, aged out after RIBBON.life s) becomes a tapered strip.
// The first quad is the warm aura behind the rider. Attribute `rib` = (alpha,
// cornerX, cornerY, mode): mode 0 ribbon (soft across the width), 1 aura (soft disc).
export const RIBBON = Object.freeze({ spacing: 0.28, life: 0.5, z: 0.45, auraZ: 0.4, auraSize: 1.25 });
const AURA_X = Object.freeze([-1, 1, 1, -1]),
    AURA_Y = Object.freeze([-1, -1, 1, 1]);

export function createFlowRibbon(three: ThreeLib, capacity = 40) {
    const cap = Math.max(3, Math.floor(capacity));
    const vertexCount = 4 + cap * 2;
    const positions = new Float32Array(vertexCount * 3);
    const rib = new Float32Array(vertexCount * 4);
    const indices = new Uint16Array(6 + (cap - 1) * 6);
    indices.set([0, 1, 2, 0, 2, 3], 0);
    for (let s = 0; s < cap - 1; s++) {
        const a = 4 + s * 2,
            o = 6 + s * 6;
        indices[o] = a;
        indices[o + 1] = a + 1;
        indices[o + 2] = a + 3;
        indices[o + 3] = a;
        indices[o + 4] = a + 3;
        indices[o + 5] = a + 2;
    }
    const auraCorners = [-1, -1, 1, -1, 1, 1, -1, 1];
    for (let v = 0; v < 4; v++) {
        rib[v * 4 + 1] = required(auraCorners[v * 2], 'auraCorners[v * 2]');
        rib[v * 4 + 2] = required(auraCorners[v * 2 + 1], 'auraCorners[v * 2 + 1]');
        rib[v * 4 + 3] = 1;
    }
    for (let p = 0; p < cap; p++) {
        rib[(4 + p * 2) * 4 + 2] = -1;
        rib[(5 + p * 2) * 4 + 2] = 1;
    }
    const geometry = new three.BufferGeometry();
    const positionAttribute = new three.BufferAttribute(positions, 3);
    const ribAttribute = new three.BufferAttribute(rib, 4);
    if (three.DynamicDrawUsage !== undefined) {
        positionAttribute.setUsage?.(three.DynamicDrawUsage);
        ribAttribute.setUsage?.(three.DynamicDrawUsage);
    }
    geometry.setAttribute('position', positionAttribute);
    geometry.setAttribute('rib', ribAttribute);
    geometry.setIndex(new three.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const tint = uniform(new three.Color(1.25, 0.78, 0.36));
    const data = attribute('rib', 'vec4');
    const across = float(1).sub(data.z.mul(data.z));
    const disc = smoothstep(1, 0, length(vec2(data.y, data.z)));
    const material = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
        blending: three.AdditiveBlending,
    });
    material.colorNode = tint;
    material.opacityNode = data.x.mul(mix(across, disc.mul(disc), data.w));
    const mesh = new three.Mesh(geometry, material);
    mesh.name = 'JourneyFlowRibbon';
    mesh.frustumCulled = false;
    mesh.visible = false;

    const hx = new Float64Array(cap),
        hy = new Float64Array(cap),
        hage = new Float32Array(cap);
    // Live rider position staged in a typed array: mixing the tagged arguments with
    // the typed-array history reads made V8 box one double per frame (~10 B).
    const live = new Float64Array(2);
    const state = new Int32Array(3); // [head (newest slot), count, limit]
    state[2] = cap;
    let disposed = false;

    function setLimit(count: number) {
        state[2] = count >= 3 ? Math.min(cap, Math.floor(count)) : cap;
    }

    // Ages every point by dt, then drops the expired ones at the old end. Returns the live count.
    function ageHistory(count: number, dt: number) {
        const head = required(state[0], 'state[0]');
        for (let i = 0; i < count; i++) {
            const slot = (head - i + cap) % cap;
            hage[slot] = required(hage[slot], 'hage[slot]') + dt;
        }
        while (count > 0 && required(hage[(head - count + 1 + cap) % cap], 'hage[oldest]') >= RIBBON.life) count--;
        return count;
    }

    // Makes (x, y) the newest point once the rider moved far enough (or the history is empty).
    function pushPoint(x: number, y: number, count: number, limit: number) {
        const head = required(state[0], 'state[0]');
        const mx = x - required(hx[head], 'hx[head]'),
            my = y - required(hy[head], 'hy[head]');
        const moved = count === 0 || mx * mx + my * my >= RIBBON.spacing * RIBBON.spacing;
        if (!moved) return count;
        const slot = count === 0 ? head : (head + 1) % cap;
        hx[slot] = x;
        hy[slot] = y;
        hage[slot] = 0;
        state[0] = slot;
        return Math.min(limit, count + 1);
    }

    // Aura quad (vertices 0..3): always rewritten, the draw range decides whether it shows.
    function writeAura(x: number, y: number, ax: number, ay: number, auraAlpha: number, halfWidth: number) {
        const size = RIBBON.auraSize + halfWidth * 2;
        for (let v = 0; v < 4; v++) {
            positions[v * 3] = x - ax + required(AURA_X[v], 'AURA_X[v]') * size;
            positions[v * 3 + 1] = y - ay + required(AURA_Y[v], 'AURA_Y[v]') * size - 0.05;
            positions[v * 3 + 2] = RIBBON.auraZ - RIBBON.z;
            rib[v * 4] = auraAlpha;
        }
    }

    // Strip: point 0 = the rider (live head), then the history newest → oldest.
    function writeStrip(x: number, y: number, segments: number, ribbonAlpha: number, halfWidth: number) {
        const head = required(state[0], 'state[0]');
        for (let i = 0; i < segments; i++) {
            const slot = (head - i + cap) % cap;
            const px = i === 0 ? x : required(hx[slot], 'hx[slot]'),
                py = i === 0 ? y : required(hy[slot], 'hy[slot]');
            const prev = (slot + 1) % cap,
                next = (slot - 1 + cap) % cap;
            const fromX = i === 0 ? x : required(hx[prev], 'hx[prev]'),
                fromY = i === 0 ? y : required(hy[prev], 'hy[prev]');
            const bx = i === segments - 1 ? px : required(hx[next], 'hx[next]'),
                by = i === segments - 1 ? py : required(hy[next], 'hy[next]');
            let dx = fromX - bx,
                dy = fromY - by;
            const len = Math.sqrt(dx * dx + dy * dy);
            if (len > 1e-5) {
                dx /= len;
                dy /= len;
            } else {
                dx = 1;
                dy = 0;
            }
            const k = i / Math.max(1, segments - 1);
            const fade = (1 - required(hage[slot], 'hage[slot]') / RIBBON.life) * (1 - k);
            const width = halfWidth * (1 - k * 0.8);
            const a = (4 + i * 2) * 3,
                b = a + 3;
            positions[a] = px - fromX - dy * width;
            positions[a + 1] = py - fromY + dx * width;
            positions[a + 2] = 0;
            positions[b] = px - fromX + dy * width;
            positions[b + 1] = py - fromY - dx * width;
            positions[b + 2] = 0;
            rib[(4 + i * 2) * 4] = ribbonAlpha * fade;
            rib[(5 + i * 2) * 4] = ribbonAlpha * fade;
        }
    }

    // update(delta, x, y, ribbonAlpha, halfWidth, auraAlpha): pushes (x, y) while
    // ribbonAlpha > 0, ages the points and rewrites the strip. Returns the live point count.
    function update(
        delta: number,
        riderX: number,
        riderY: number,
        ribbonAlpha: number,
        halfWidth: number,
        auraAlpha: number
    ) {
        if (disposed) return 0;
        live[0] = riderX;
        live[1] = riderY;
        const x = required(live[0], 'live[0]'),
            y = required(live[1], 'live[1]');
        // Integer anchor (small offsets, and Smi arguments to position.set).
        const ax = Math.round(x),
            ay = Math.round(y);
        const dt = delta > 0 ? delta : 0;
        const limit = required(state[2], 'state[2]');
        let count = ageHistory(Math.min(required(state[1], 'state[1]'), limit), dt);
        if (ribbonAlpha > 0.004) count = pushPoint(x, y, count, limit);
        state[1] = count;
        const aura = auraAlpha > 0.004;
        const segments = count >= 2 && ribbonAlpha > 0.004 ? count : 0;
        if (!aura && segments === 0) {
            if (mesh.visible) {
                mesh.visible = false;
                geometry.setDrawRange(0, 0);
            }
            return count;
        }
        mesh.position.set(ax, ay, RIBBON.z);
        writeAura(x, y, ax, ay, auraAlpha, halfWidth);
        writeStrip(x, y, segments, ribbonAlpha, halfWidth);
        const start = aura ? 0 : 6;
        const drawn = (aura ? 6 : 0) + Math.max(0, segments - 1) * 6;
        geometry.setDrawRange(start, drawn);
        mesh.visible = drawn > 0;
        positionAttribute.needsUpdate = true;
        ribAttribute.needsUpdate = true;
        return count;
    }

    function clear() {
        state[1] = 0;
        hage.fill(0);
        mesh.visible = false;
        geometry.setDrawRange(0, 0);
    }

    function dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        mesh.parent?.remove(mesh);
        mesh.dispatchEvent?.({ type: 'dispose' });
        geometry.dispose();
        material.dispose();
    }

    return {
        mesh,
        tint,
        update,
        clear,
        setLimit,
        dispose,
        get points() {
            return required(state[1], 'state[1]');
        },
        get capacity() {
            return cap;
        },
    };
}
