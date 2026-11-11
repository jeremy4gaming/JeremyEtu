// Grade: tilt-shift softening -> bloom -> saturation -> S-curve -> split tone -> gamma -> vignette (linear HDR), then the
// RenderPipeline applies tone mapping + sRGB.
import * as THREE from 'three/webgpu';
import type { Node, TextureNode } from 'three/webgpu';
import {
    Fn,
    abs,
    dot,
    float,
    fract,
    length,
    max,
    min,
    mix,
    pow,
    select,
    sin,
    smoothstep,
    sqrt,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';

// 8 taps on a golden-angle spiral (unit disc), plus the centre tap.
const TAPS: readonly (readonly [number, number])[] = [
    [0.25, 0],
    [-0.3193, 0.2925],
    [0.0489, -0.5569],
    [0.4024, 0.5249],
    [-0.7385, -0.1306],
    [0.6996, -0.445],
    [-0.234, 0.8705],
    [-0.4463, -0.8593],
];
export const LUMA = vec3(0.2126, 0.7152, 0.0722);

// Uniforms are shared by every pipeline build, so a quality change only rebuilds the node graph.
export function createGradeUniforms() {
    return {
        lift: uniform(new THREE.Vector3(0, 0, 0)),
        gain: uniform(new THREE.Vector3(1, 1, 1)),
        gamma: uniform(1),
        sat: uniform(1),
        contrast: uniform(0),
        vignette: uniform(0),
        blur: uniform(0),
        band: uniform(0.5),
        aspect: uniform(1.6),
        grain: uniform(0),
        time: uniform(0),
        bloomStrength: uniform(0.5),
        bloomRadius: uniform(0.6),
        bloomThreshold: uniform(0.92),
        bloomKnee: uniform(0.35),
    };
}
export type GradeUniforms = ReturnType<typeof createGradeUniforms>;

export function gradeNode(u: GradeUniforms, sceneTex: TextureNode, glow: Node<'vec4'> | null, blurred: boolean) {
    return Fn(() => {
        const coords = uv();
        const centre = vec4(sceneTex.sample(coords));
        let colour: Node<'vec3'> = centre.rgb;
        if (blurred) {
            // Tilt-shift feel: the screen centre stays crisp, the top and bottom edges soften.
            const edge = smoothstep(u.band, 1, abs(coords.y.sub(0.5)).mul(2));
            const radius = u.blur.mul(edge).mul(edge);
            let sum: Node<'vec3'> = centre.rgb;
            for (const [x, y] of TAPS)
                sum = sum.add(
                    sceneTex.sample(coords.add(vec2(float(x).mul(radius).div(u.aspect), float(y).mul(radius)))).rgb
                );
            colour = select(radius.lessThan(0.00012), centre.rgb, sum.div(9));
        }
        const c = colour.toVar();
        if (glow) c.addAssign(glow.rgb);
        c.assign(max(c, vec3(0)));
        const l = dot(c, LUMA).toVar();
        c.assign(mix(vec3(l), c, u.sat));
        // Gentle S-curve on perceptual luminance (hue preserving, highlights above 1.0 untouched).
        const p = sqrt(l);
        const t = min(p, 1);
        const p2 = p.add(
            t
                .mul(t)
                .mul(float(3).sub(t.mul(2)))
                .sub(t)
                .mul(u.contrast)
        );
        c.mulAssign(p2.mul(p2).div(max(l, 0.0001)));
        // Split tone: cool lift in the shadows, warm gain in the highlights.
        l.assign(dot(c, LUMA));
        c.addAssign(u.lift.mul(float(1).sub(smoothstep(0, 0.25, l))));
        c.mulAssign(mix(vec3(1), u.gain, smoothstep(0.25, 1.2, l)));
        c.assign(pow(max(c, vec3(0)), vec3(float(1).div(u.gamma))));
        // Soft oval vignette.
        const q = coords.sub(0.5).mul(vec2(2, 1.8));
        c.mulAssign(float(1).sub(u.vignette.mul(smoothstep(0.45, 1.1, length(q).mul(0.7071)))));
        const noise = fract(
            sin(dot(coords.mul(vec2(1731.7, 913.3)).add(u.time), vec2(12.9898, 78.233))).mul(43758.5453)
        );
        c.mulAssign(float(1).add(noise.sub(0.5).mul(u.grain)));
        return vec4(c, centre.a);
    })();
}
