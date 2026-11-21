// Matières de l'eau (WebGPU, TSL).
// Surface : éclairage physique (reflet du ciel photographié et éclat du soleil, Fresnel), relief de vagues calculé dans
// le shader (deux houles de bruit qui défilent à des vitesses et des sens différents, plus de fines rides), le fond vu
// à travers l'eau et déformé par les vagues (réfraction), assombri et teinté selon l'épaisseur d'eau réelle (lue dans
// la profondeur de la scène), et une écume qui frémit le long des rives, des pierres et des nénuphars.
// Rides : anneaux qui s'élargissent depuis les points où Brin tombe à l'eau ou marche (Water.ts les lance), avec un
// liseré d'écume sur la crête des plus fortes.
// Pluie : anneaux des gouttes sur toute la surface (Wetness.ts), selon l'intensité de l'averse ; la surface arrête les
// gouttes de la pluie (carte de hauteur, RainMap.ts) bien qu'elle soit transparente.
// Cascade : rideau de filets rapides qui accélèrent en tombant, lèvre blanche où l'eau bascule, mousse au pied, bords
// qui se déchirent, éclairé comme le reste du monde.

import * as THREE from 'three/webgpu';
import type { Node, UniformArrayNode, UniformNode } from 'three/webgpu';
import {
    abs,
    cameraFar,
    cos,
    cameraNear,
    clamp,
    color,
    exp,
    float,
    Fn,
    fract,
    length,
    linearDepth,
    Loop,
    mix,
    mx_noise_float,
    normalize,
    positionWorld,
    screenUV,
    smoothstep,
    step,
    texture,
    transformNormalToView,
    uv,
    vec2,
    vec3,
    viewportLinearDepth,
    viewportSharedTexture,
} from 'three/tsl';

import { rainRipples } from './Wetness.ts';

type Time = UniformNode<'float', number>;

export interface SurfaceOptions {
    /**
     * Sans `rect` : distance au rivage selon les coordonnées de texture (rouge, 0 au bord, 1 au large). Avec `rect` :
     * carte de l'eau posée sur ce rectangle du monde (rouge : rivage, vert et bleu : courant, alpha : vagues).
     */
    shore: THREE.Texture;
    rect?: { x: number; z: number; w: number; d: number };
    /** Sans carte : courant (cases/s) et force des vagues (1 : rivière). */
    flow?: [number, number];
    chop?: number;
    /** Rides (vec4 : x, z, instant de départ, force), voir `RIPPLES`. */
    ripples?: UniformArrayNode<'vec4'>;
}

/** Nombre de rides suivies à la fois ; vitesse du front (cases/s). */
export const RIPPLES = 10;
const RIPPLE_SPEED = 1.5;

/** Pente (x, z) des rides en ce point, et écume sur la crête (z). */
function rippleField(list: UniformArrayNode<'vec4'>, p: Node<'vec2'>, t: Node<'float'>): Node<'vec3'> {
    return Fn(() => {
        const acc = vec3(0).toVar();
        Loop(RIPPLES, ({ i }: { i: Node<'int'> }) => {
            const r = list.element(i) as unknown as Node<'vec4'>;
            const age = t.sub(r.z);
            const off = p.sub(r.xy);
            const d = length(off).max(1e-3);
            const front = d.sub(age.mul(RIPPLE_SPEED));
            // Paquet d'ondes étroit autour du front, qui s'affaiblit avec le temps et en s'élargissant.
            const env = exp(front.mul(front).mul(-5))
                .mul(exp(age.mul(-1.4)))
                .mul(r.w)
                .mul(step(0, age))
                .div(d.mul(0.6).add(1));
            const wave = cos(front.mul(13)).mul(env);
            // Écume sur la crête : seulement pour les rides fortes (force au carré : les pas n'en font presque pas).
            const crest = env.mul(r.w).mul(smoothstep(0.4, 1, cos(front.mul(13))));
            acc.addAssign(vec3(off.div(d).mul(wave), crest));
        });
        return acc;
    })() as unknown as Node<'vec3'>;
}

/** Hauteur de la surface en un point (deux houles qui dérivent lentement, fines rides). */
const waveHeight = Fn(([p, t]: [Node<'vec2'>, Node<'float'>]) => {
    const a = mx_noise_float(vec3(p.mul(0.45), t.mul(0.18)));
    const b = mx_noise_float(vec3(p.mul(1.3).add(vec2(t.mul(0.21), t.mul(-0.17))), t.mul(0.35)));
    const c = mx_noise_float(vec3(p.mul(4.1).sub(vec2(t.mul(0.5), t.mul(0.37))), t.mul(0.9)));
    return a.mul(0.5).add(b.mul(0.28)).add(c.mul(0.09));
});

/** Rivage, courant et vagues en ce point : lus dans la carte de l'eau, ou donnés. */
function waterAt(o: SurfaceOptions, p: Node<'vec2'>) {
    if (!o.rect) {
        return { shore: texture(o.shore, uv()).r, flow: vec2(...(o.flow ?? [0, 0])), chop: float(o.chop ?? 1) };
    }
    const r = o.rect;
    const f = texture(o.shore, p.sub(vec2(r.x, r.z)).div(vec2(r.w, r.d)));
    return { shore: f.r, flow: f.gb.sub(0.5).mul(4), chop: f.a.mul(2) };
}

export function surfaceMaterial(time: Time, o: SurfaceOptions): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.04, metalness: 0, transparent: true });
    m.userData['rainMap'] = true;
    const p = positionWorld.xz;
    const { shore, flow, chop } = waterAt(o, p);
    // Courant : le motif est entraîné dans le sens de l'eau sur deux phases décalées qui se relaient en fondu (sans
    // quoi il se déformerait sans fin là où le courant change).
    const cycle = 4;
    const ph0 = fract(time.div(cycle));
    const ph1 = fract(time.div(cycle).add(0.5));
    const mixPhase = abs(ph0.sub(0.5)).mul(2);
    const slopeAt = (shift: Node<'vec2'>) => {
        const q = p.sub(shift);
        const e = 0.06;
        const h0 = waveHeight(q, time);
        const hx = waveHeight(q.add(vec2(e, 0)), time);
        const hz = waveHeight(q.add(vec2(0, e)), time);
        return vec2(hx.sub(h0), hz.sub(h0)).div(e);
    };
    const ring = o.ripples ? rippleField(o.ripples, p, time) : vec3(0);
    const slope = mix(
        slopeAt(flow.mul(ph0).mul(cycle)),
        slopeAt(flow.mul(ph1).mul(cycle).add(vec2(3.7, 1.9))),
        mixPhase
    )
        .mul(chop)
        .mul(0.16)
        .add(ring.xy.mul(0.45))
        .add(rainRipples(p).mul(0.6));
    const n = normalize(vec3(slope.x.negate(), 1, slope.y.negate()));
    m.normalNode = transformNormalToView(n);
    // Épaisseur d'eau devant le fond (cases), puis le fond vu à travers, déformé par les vagues.
    const thickness = viewportLinearDepth.sub(linearDepth()).mul(cameraFar.sub(cameraNear)).max(0);
    const bend = clamp(thickness.mul(0.6), 0, 1).mul(0.035);
    const behind = viewportSharedTexture(screenUV.add(slope.mul(bend))).rgb;
    // Absorption : le fond se teinte de vert-bleu, puis l'eau devient profonde.
    const shallow = color('#4fb39a');
    const deep = color('#123f40');
    const absorb = float(1).sub(exp(thickness.mul(-0.55)));
    let water: Node<'vec3'> = mix(behind.mul(shallow.mul(1.4)), deep, absorb);
    // Écume au bord, qui frémit et se défait en dentelle vers le large (entraînée par le courant).
    const jitter = mx_noise_float(vec3(p.mul(2.5), time.mul(0.6))).mul(0.04);
    const edge = float(1).sub(smoothstep(0, 0.06, shore.add(jitter)));
    const drift = p.sub(flow.mul(ph0).mul(cycle));
    const lace = smoothstep(0.25, 0.6, mx_noise_float(vec3(drift.mul(3.2), time.mul(0.5)))).mul(
        float(1).sub(smoothstep(0.04, 0.14, shore))
    );
    const foam = clamp(edge.mul(0.38).add(lace.mul(0.18)).add(ring.z.mul(0.5)), 0, 1);
    water = mix(water, vec3(0.6, 0.66, 0.64), foam);
    m.backdropNode = water;
    m.roughnessNode = mix(float(0.04), float(0.6), foam);
    return m;
}

/** Rideau de la cascade : `uv.y` vaut 1 en haut (où l'eau bascule), 0 au pied. */
export function fallMaterial(time: Time): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({
        roughness: 0.35,
        metalness: 0,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const u = uv();
    const fall = float(1).sub(u.y); // 0 en haut, 1 au pied
    // L'eau accélère en tombant : les filets s'étirent vers le bas.
    const drop = fall.mul(fall).mul(2.2).add(fall);
    const streak = smoothstep(
        0.05,
        0.75,
        mx_noise_float(vec3(u.x.mul(28), drop.mul(2.2).sub(time.mul(2.8)), time.mul(0.4)))
    );
    const fine = smoothstep(0.2, 0.9, mx_noise_float(vec3(u.x.mul(70), drop.mul(6).sub(time.mul(5.5)), 1.7)));
    const lip = smoothstep(0.86, 1, u.y);
    const base = smoothstep(0.7, 1, fall);
    const white = clamp(streak.mul(0.55).add(fine.mul(0.3)).add(lip.mul(0.8)).add(base.mul(0.9)), 0, 1);
    m.colorNode = mix(color('#8cc3c2'), color('#f4f9f7'), white);
    // Bords qui se déchirent, rideau plus plein en haut et dans la mousse.
    const tear = mx_noise_float(vec3(u.x.mul(9), drop.mul(1.5).sub(time.mul(1.8)), 3.1)).mul(0.08);
    const sides = smoothstep(0, 0.1, u.x.add(tear)).mul(smoothstep(1, 0.9, u.x.sub(tear)));
    m.opacityNode = clamp(float(0.78).add(white.mul(0.22)), 0, 1).mul(sides);
    m.emissiveNode = color('#d8f2f0').mul(white.mul(0.12)); // la mousse reste claire à l'ombre de la falaise
    return m;
}
