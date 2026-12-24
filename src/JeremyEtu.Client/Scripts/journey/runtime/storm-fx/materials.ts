import * as THREE from 'three/webgpu';
import {
    uniform,
    uv,
    attribute,
    positionLocal,
    smoothstep,
    mix,
    vec2,
    float,
    sin,
    clamp,
    abs,
    max,
    mx_noise_float,
} from 'three/tsl';
import type { StormUniforms } from '../storm-fx.ts';

const STORM_DARK = 0x2c1c11,
    STORM_LIGHT = 0xb27b49,
    STORM_RIM = 0xffb36b,
    STORM_OCHRE = 0x6a4527;

export function bodyMaterial(u: StormUniforms) {
    const A = attribute('stormA', 'vec4'),
        B = attribute('stormB', 'vec4'),
        C = attribute('stormC', 'vec4');
    const p = positionLocal;
    const drift = u.time.mul(B.z);
    // Billows roll up and forward inside the wall; p.z decorrelates the layers.
    // C.w: noise frequency (finer tendrils on the plume); C.x: the quad's ground
    // relative to the mesh (plume quads sit at the screen edge, not at the front);
    // C.z: height scale (the plume spans the view); C.y: strength (plume fade-in).
    const q = vec2(p.x.mul(0.1).sub(drift.mul(0.06)), p.y.mul(0.12).sub(drift.mul(0.09)))
        .mul(C.w)
        .add(p.z.mul(1.7));
    const n1 = mx_noise_float(q);
    const n2 = mx_noise_float(q.mul(2.6).add(vec2(5.2, u.time.mul(0.05))));
    const n = n1.add(n2.mul(u.detail.mul(0.5)));
    const py = p.y.sub(C.x);
    const v = clamp(py.div(B.x.mul(C.z)), 0, 1);
    const edge = A.x.add(A.y.mul(v)).add(n.mul(A.z).mul(0.66));
    const front = smoothstep(edge.add(A.w), edge.sub(A.w), p.x);
    const wall = front.mul(smoothstep(1, 0.5, v.add(n.mul(0.1)))).mul(n.mul(0.2).add(0.85));
    // Ground band: lifted sand, dense on the dunes, streaking forward.
    const bandTop = smoothstep(B.x, B.x.mul(0.1), py.add(n.mul(0.5)));
    const streaky = sin(p.x.mul(0.8).sub(u.time.mul(5.5)).add(n.mul(3)).add(p.y.mul(2.1)))
        .mul(0.3)
        .add(0.7);
    const density = mix(wall, front.mul(bandTop).mul(streaky).mul(0.75), B.w).mul(C.y);
    const rim = smoothstep(A.w.mul(2.2), 0, abs(p.x.sub(edge))).mul(float(1).sub(B.w));
    const light = clamp(n.mul(0.28).add(0.32).add(v.mul(0.3)).add(rim.mul(0.3)), 0, 1);
    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
    });
    // A transparent DoubleSide material renders in two passes (back, then front
    // faces); the billboards face the camera, so one pass is enough (−1 draw).
    material.forceSinglePass = true;
    material.colorNode = mix(u.dark, u.light, light)
        .mul(B.y)
        .mul(u.tint)
        .add(u.rim.mul(rim.mul(u.pulse).mul(0.35)));
    material.opacityNode = density.mul(u.opacity);
    return material;
}

export function overlayMaterial(u: StormUniforms) {
    const coord = uv();
    const sx = coord.x.mul(u.span),
        sy = coord.y;
    const wob = sin(sy.mul(9).add(u.time.mul(1.7)))
        .mul(0.035)
        .add(sin(sy.mul(23).sub(u.time.mul(2.6))).mul(0.018));
    const left = smoothstep(u.clear, 0, sx.add(wob)).mul(u.vignette.mul(u.pulse.mul(0.3).add(1)));
    const edge = u.engulf.mul(1.5).sub(0.25);
    const sweep = smoothstep(edge.add(0.14), edge.sub(0.14), sx.add(wob.mul(3)));
    const fill = mix(u.engulf, sweep, u.sweep);
    const material = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        fog: false,
    });
    material.colorNode = mix(u.dark, u.ochre, clamp(sy.mul(0.45).add(wob.mul(4)).add(0.1), 0, 1)).mul(u.tint);
    material.opacityNode = clamp(max(left, fill), 0, 1);
    return material;
}

// Created with the feedback objects (once per level); scene children, so
// clearScene of world.ts disposes them. Returns the meshes for the warm-up.
export function createUniforms() {
    return {
        time: uniform(0),
        detail: uniform(1),
        opacity: uniform(0.92),
        pulse: uniform(0),
        tint: uniform(1),
        dark: uniform(new THREE.Color(STORM_DARK)),
        light: uniform(new THREE.Color(STORM_LIGHT)),
        rim: uniform(new THREE.Color(STORM_RIM)),
        ochre: uniform(new THREE.Color(STORM_OCHRE)),
        vignette: uniform(0),
        engulf: uniform(0),
        sweep: uniform(1),
        span: uniform(0.5),
        clear: uniform(0.46),
    };
}
