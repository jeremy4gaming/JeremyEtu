import type { BufferAttribute } from 'three/webgpu';
import { attribute, length, smoothstep, mix, step } from 'three/tsl';
import type { BurstPreset, RgbColor, ThreeLib } from './types.ts';
import { required } from '../../shared/required.ts';

// ---------------------------------------------------------------------------
// Horizons 3.0 V4 (VfxAgent): pooled event bursts. One plain Mesh of merged
// quads, i.e. one draw call while anything is alive and 0 draws when idle
// (visible false and an empty draw range, ISS-032). The CPU writes the live
// quads compacted at the front each frame. The layout is: position (anchored at
// the caller's anchor for float32 precision), fxColor rgba (colours may exceed 1
// so sparks reach the bloom), fxShape (0 soft disc, 1 thin ring, 2 hard chip) and
// a static fxCorner. Spawning never allocates: presets are frozen tables, and
// colour overrides are reused {r,g,b}. When the pool is full, the oldest slot of
// the tier limit is overwritten.
//   life (s), size0 → size1 (u, ease-out), stretch (length / width), gravity
//   (u/s², negative rises), drag (1/s), alpha, shape, colour, align (1 = the long
//   axis follows the velocity).
const preset = (
    values: Omit<BurstPreset, 'stretch' | 'gravity' | 'drag' | 'shape' | 'align'> & Partial<BurstPreset>
): Readonly<BurstPreset> => Object.freeze({ stretch: 1, gravity: 0, drag: 0, shape: 0, align: 0, ...values });
export const BURST = Object.freeze({
    dust: preset({
        life: 0.55,
        size0: 0.32,
        size1: 0.95,
        gravity: -0.5,
        drag: 2.4,
        alpha: 0.5,
        r: 0.93,
        g: 0.8,
        b: 0.62,
    }),
    // R2 grind chips (formerly Feedback's 24-slot InstancedMesh), pale stone gold.
    grindSpark: preset({
        life: 0.3,
        size0: 0.15,
        size1: 0.02,
        gravity: 9,
        alpha: 0.9,
        shape: 2,
        r: 1.0,
        g: 0.8,
        b: 0.52,
    }),
    spark: preset({
        life: 0.3,
        size0: 0.1,
        size1: 0.03,
        stretch: 3.4,
        gravity: 7,
        drag: 0.6,
        alpha: 1,
        r: 2.4,
        g: 1.9,
        b: 1.1,
        align: 1,
    }),
    crestRing: preset({ life: 0.26, size0: 0.35, size1: 1.35, shape: 1, alpha: 0.85, r: 2.0, g: 1.6, b: 0.95 }),
    speedLine: preset({
        life: 0.3,
        size0: 0.08,
        size1: 0.05,
        stretch: 13,
        drag: 1.2,
        alpha: 0.55,
        r: 1.05,
        g: 1.0,
        b: 0.92,
        align: 1,
    }),
    flash: preset({ life: 0.16, size0: 0.15, size1: 0.1, alpha: 0.95, r: 2.2, g: 2.2, b: 2.2 }),
    chip: preset({
        life: 0.7,
        size0: 0.13,
        size1: 0.08,
        gravity: 12,
        drag: 0.4,
        alpha: 1,
        shape: 2,
        r: 0.36,
        g: 0.27,
        b: 0.2,
    }),
    debris: preset({
        life: 0.7,
        size0: 0.45,
        size1: 1.35,
        gravity: -0.3,
        drag: 2.8,
        alpha: 0.46,
        r: 0.62,
        g: 0.5,
        b: 0.4,
    }),
    grain: preset({
        life: 1.3,
        size0: 0.08,
        size1: 0.05,
        gravity: 2.4,
        drag: 0.3,
        alpha: 0.62,
        r: 0.9,
        g: 0.78,
        b: 0.6,
    }),
    lift: preset({
        life: 1.1,
        size0: 0.28,
        size1: 0.8,
        gravity: -1.1,
        drag: 0.8,
        alpha: 0.36,
        r: 0.72,
        g: 0.55,
        b: 0.38,
    }),
    flowRing: preset({ life: 0.55, size0: 0.7, size1: 3.6, shape: 1, alpha: 0.7, r: 2.2, g: 1.5, b: 0.7 }),
    flowGlow: preset({ life: 0.35, size0: 0.9, size1: 2.0, alpha: 0.32, r: 2.0, g: 1.4, b: 0.7 }),
});

export function createBurstPool(three: ThreeLib, capacity = 64) {
    const cap = Math.max(1, Math.floor(capacity));
    const geometry = new three.BufferGeometry();
    const positions = new Float32Array(cap * 12);
    const colors = new Float32Array(cap * 16);
    const shapes = new Float32Array(cap * 4);
    const corners = new Float32Array(cap * 8);
    const indices = new Uint16Array(cap * 6);
    const cx = [-1, 1, 1, -1],
        cy = [-1, -1, 1, 1];
    for (let q = 0; q < cap; q++) {
        for (let v = 0; v < 4; v++) {
            corners[q * 8 + v * 2] = required(cx[v], 'cx[v]');
            corners[q * 8 + v * 2 + 1] = required(cy[v], 'cy[v]');
        }
        const o = q * 6,
            b = q * 4;
        indices[o] = b;
        indices[o + 1] = b + 1;
        indices[o + 2] = b + 2;
        indices[o + 3] = b;
        indices[o + 4] = b + 2;
        indices[o + 5] = b + 3;
    }
    const dynamic = <T extends BufferAttribute>(bufferAttribute: T): T => {
        if (three.DynamicDrawUsage !== undefined) bufferAttribute.setUsage?.(three.DynamicDrawUsage);
        return bufferAttribute;
    };
    const positionAttribute = dynamic(new three.BufferAttribute(positions, 3));
    const colorAttribute = dynamic(new three.BufferAttribute(colors, 4));
    const shapeAttribute = dynamic(new three.BufferAttribute(shapes, 1));
    geometry.setAttribute('position', positionAttribute);
    geometry.setAttribute('fxColor', colorAttribute);
    geometry.setAttribute('fxShape', shapeAttribute);
    geometry.setAttribute('fxCorner', new three.BufferAttribute(corners, 2));
    geometry.setIndex(new three.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    const material = new three.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: three.DoubleSide,
    });
    const corner = attribute('fxCorner', 'vec2'),
        color = attribute('fxColor', 'vec4'),
        shape = attribute('fxShape', 'float');
    const radius = length(corner);
    const soft = smoothstep(1, 0.1, radius);
    const ring = smoothstep(0.6, 0.82, radius).mul(smoothstep(1, 0.86, radius));
    const hard = smoothstep(1, 0.72, radius);
    material.colorNode = color.xyz;
    material.opacityNode = color.w.mul(mix(mix(soft, ring, step(0.5, shape)), hard, step(1.5, shape)));
    const mesh = new three.Mesh(geometry, material);
    mesh.name = 'JourneyBursts';
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 2;

    // Per-slot state (typed arrays, no objects).
    const px = new Float64Array(cap),
        py = new Float64Array(cap),
        pz = new Float32Array(cap);
    const vx = new Float32Array(cap),
        vy = new Float32Array(cap);
    const age = new Float32Array(cap),
        life = new Float32Array(cap);
    const size0 = new Float32Array(cap),
        size1 = new Float32Array(cap),
        stretch = new Float32Array(cap);
    const gravity = new Float32Array(cap),
        drag = new Float32Array(cap),
        alpha = new Float32Array(cap);
    const red = new Float32Array(cap),
        green = new Float32Array(cap),
        blue = new Float32Array(cap);
    const kind = new Float32Array(cap),
        align = new Uint8Array(cap),
        cosA = new Float32Array(cap),
        sinA = new Float32Array(cap);
    const counters = new Int32Array(3); // [next, live, limit]
    counters[2] = cap;
    let disposed = false;

    function setLimit(count: number) {
        counters[2] = count >= 1 ? Math.min(cap, Math.floor(count)) : cap;
        if (required(counters[0], 'counters[0]') >= required(counters[2], 'counters[2]')) counters[0] = 0;
    }

    // spawn(preset, x, y, z, vx, vy, scale = 1, stretch = NaN (preset), color = null {r,g,b}, angle = 0)
    function spawn(
        p: BurstPreset | null | undefined,
        x: number,
        y: number,
        z: number,
        velocityX = 0,
        velocityY = 0,
        scale = 1,
        stretchOverride = NaN,
        tint: RgbColor | null = null,
        angle = 0
    ) {
        if (disposed || !p) return -1;
        const slot = required(counters[0], 'counters[0]');
        counters[0] = (slot + 1) % required(counters[2], 'counters[2]');
        px[slot] = x;
        py[slot] = y;
        pz[slot] = z;
        vx[slot] = velocityX;
        vy[slot] = velocityY;
        age[slot] = 0;
        life[slot] = p.life;
        size0[slot] = p.size0 * scale;
        size1[slot] = p.size1 * scale;
        stretch[slot] = stretchOverride > 0 ? stretchOverride : p.stretch;
        gravity[slot] = p.gravity;
        drag[slot] = p.drag;
        alpha[slot] = p.alpha;
        red[slot] = tint ? tint.r : p.r;
        green[slot] = tint ? tint.g : p.g;
        blue[slot] = tint ? tint.b : p.b;
        kind[slot] = p.shape;
        align[slot] = p.align;
        cosA[slot] = Math.cos(angle);
        sinA[slot] = Math.sin(angle);
        return slot;
    }

    function update(delta: number, anchorX: number, anchorY: number) {
        if (disposed) return 0;
        const dt = delta > 0 ? delta : 0;
        let n = 0;
        for (let i = 0; i < cap; i++) {
            const lifeI = required(life[i], 'life[i]');
            if (required(age[i], 'age[i]') >= lifeI) continue;
            age[i] = required(age[i], 'age[i]') + dt;
            const ageI = required(age[i], 'age[i]');
            if (ageI >= lifeI) continue;
            vy[i] = required(vy[i], 'vy[i]') - required(gravity[i], 'gravity[i]') * dt;
            const dragI = required(drag[i], 'drag[i]');
            if (dragI > 0) {
                const damp = 1 / (1 + dragI * dt);
                vx[i] = required(vx[i], 'vx[i]') * damp;
                vy[i] = required(vy[i], 'vy[i]') * damp;
            }
            const vxI = required(vx[i], 'vx[i]');
            const vyI = required(vy[i], 'vy[i]');
            const pxI = required(px[i], 'px[i]') + vxI * dt;
            const pyI = required(py[i], 'py[i]') + vyI * dt;
            px[i] = pxI;
            py[i] = pyI;
            const k = ageI / lifeI;
            const ease = 1 - (1 - k) * (1 - k);
            const size0I = required(size0[i], 'size0[i]');
            const size = size0I + (required(size1[i], 'size1[i]') - size0I) * ease;
            const a = required(alpha[i], 'alpha[i]') * Math.min(1, k / 0.12) * (1 - k);
            let ux = required(cosA[i], 'cosA[i]'),
                uy = required(sinA[i], 'sinA[i]');
            if (required(align[i], 'align[i]')) {
                const speed = Math.sqrt(vxI * vxI + vyI * vyI); // Math.hypot boxes its args (not inlined)
                if (speed > 1e-4) {
                    ux = vxI / speed;
                    uy = vyI / speed;
                }
            }
            const hw = size * 0.5,
                hl = hw * required(stretch[i], 'stretch[i]');
            const x = pxI - anchorX,
                y = pyI - anchorY,
                z = required(pz[i], 'pz[i]');
            const lx = ux * hl,
                ly = uy * hl,
                wx = -uy * hw,
                wy = ux * hw;
            const o = n * 12;
            positions[o] = x - lx - wx;
            positions[o + 1] = y - ly - wy;
            positions[o + 2] = z;
            positions[o + 3] = x + lx - wx;
            positions[o + 4] = y + ly - wy;
            positions[o + 5] = z;
            positions[o + 6] = x + lx + wx;
            positions[o + 7] = y + ly + wy;
            positions[o + 8] = z;
            positions[o + 9] = x - lx + wx;
            positions[o + 10] = y - ly + wy;
            positions[o + 11] = z;
            const c = n * 16;
            const redI = required(red[i], 'red[i]'),
                greenI = required(green[i], 'green[i]'),
                blueI = required(blue[i], 'blue[i]'),
                kindI = required(kind[i], 'kind[i]');
            for (let v = 0; v < 4; v++) {
                colors[c + v * 4] = redI;
                colors[c + v * 4 + 1] = greenI;
                colors[c + v * 4 + 2] = blueI;
                colors[c + v * 4 + 3] = a;
                shapes[n * 4 + v] = kindI;
            }
            n++;
        }
        const was = required(counters[1], 'counters[1]');
        counters[1] = n;
        if (n === 0) {
            if (was !== 0 || mesh.visible) {
                mesh.visible = false;
                geometry.setDrawRange(0, 0);
            }
            return 0;
        }
        mesh.position.set(anchorX, anchorY, 0);
        geometry.setDrawRange(0, n * 6);
        mesh.visible = true;
        positionAttribute.needsUpdate = true;
        colorAttribute.needsUpdate = true;
        shapeAttribute.needsUpdate = true;
        return n;
    }

    function clear() {
        age.fill(0);
        life.fill(0);
        counters[0] = 0;
        counters[1] = 0;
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
        spawn,
        update,
        clear,
        setLimit,
        dispose,
        get live() {
            return required(counters[1], 'counters[1]');
        },
        get limit() {
            return required(counters[2], 'counters[2]');
        },
        get capacity() {
            return cap;
        },
    };
}
