// Reflet d'objectif (lens flare) du soleil, en TSL, ajouté à la lumière avant le rendu des tons : un éblouissement
// chaud autour du soleil, de fines branches d'étoile, quelques reflets fantômes le long de l'axe soleil → centre de
// l'écran et un léger voile. Discret : il ne se voit que lorsque la caméra regarde vers le soleil, et seulement si
// le soleil est vraiment visible entre les arbres.
//
// Visibilité : la profondeur de la scène est lue autour du soleil (13 points) ; seul le ciel (profondeur 1) le laisse
// passer. Tout se fait sur le GPU, sans lancer de rayon ni relire d'image. Le soleil est celui de la photo du ciel
// (pixel le plus lumineux), pour que le reflet parte bien de son disque.
//
// Inspiré du « R3F Ultimate Lens Flare » et du LensflareNode utilisé dans « threejs-conference » d'Anderson Mancini
// (voir docs/echo/credits.md) : éblouissement, étoile, fantômes le long de l'axe, test d'occlusion. Formes et dosage
// réécrits en TSL pour Echo, sans texture de saleté ni animation.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    atan,
    exp,
    float,
    length,
    max,
    normalize,
    pow,
    smoothstep,
    step,
    uniform,
    uv,
    vec2,
    vec3,
} from 'three/tsl';
import { SUN_DIRECTION } from './Sky.ts';

/** Fantômes : position le long de l'axe (1 = le soleil, -1 = son symétrique), rayon, teinte. */
const GHOSTS: readonly [number, number, [number, number, number]][] = [
    [-0.32, 0.045, [1.0, 0.72, 0.38]],
    [-0.62, 0.075, [0.45, 0.85, 0.7]],
    [-0.95, 0.032, [0.75, 0.55, 1.0]],
    [0.42, 0.028, [1.0, 0.85, 0.55]],
    [-1.35, 0.13, [0.4, 0.6, 1.0]],
];

export interface SunFlare {
    /** Lumière à ajouter (linéaire), pour la profondeur de la passe de la scène. */
    node(depth: THREE.TextureNode): Node<'vec3'>;
    /** À chaque image : où est le soleil à l'écran, et la caméra le regarde-t-elle ? */
    update(camera: THREE.PerspectiveCamera, background: unknown, backgroundTurn: number): void;
}

const _sun = new THREE.Vector3();
const _p = new THREE.Vector3();
const _forward = new THREE.Vector3();

/** Direction du soleil dans une photo du ciel équirectangulaire (pixel le plus lumineux, lecture grossière). */
export function sunInSky(texture: THREE.DataTexture, turn: number, out: THREE.Vector3): boolean {
    const { width, height, data } = texture.image as { width: number; height: number; data: ArrayLike<number> };
    if (!width || !height || !data) return false;
    const half = data instanceof Uint16Array;
    const value = (i: number) => (half ? THREE.DataUtils.fromHalfFloat(data[i]!) : data[i]!);
    let best = -1;
    let bx = 0;
    let by = 0;
    // Le soleil est dans la moitié haute ; un pixel sur quatre suffit (le disque en couvre plusieurs).
    for (let y = 0; y < height / 2; y += 2)
        for (let x = 0; x < width; x += 4) {
            const i = (y * width + x) * 4;
            const lum = value(i) * 0.2126 + value(i + 1) * 0.7152 + value(i + 2) * 0.0722;
            if (lum > best) {
                best = lum;
                bx = x;
                by = y;
            }
        }
    const theta = ((bx + 0.5) / width - 0.5) * Math.PI * 2;
    const lat = (0.5 - (by + 0.5) / height) * Math.PI;
    const azimuth = theta - turn;
    out.set(Math.cos(lat) * Math.cos(azimuth), Math.sin(lat), Math.cos(lat) * Math.sin(azimuth)).normalize();
    return true;
}

export function createSunFlare(strength: Node<'float'>): SunFlare {
    const sunUv = uniform(new THREE.Vector2(0.5, 0.5));
    const aspect = uniform(1);
    /** 0 quand le soleil est derrière la caméra ou loin hors de l'écran. */
    const facing = uniform(0);
    const sunDirection = SUN_DIRECTION.clone();
    let seenSky: unknown = null;

    return {
        node(depth) {
            // Part de ciel autour du soleil : centre et deux couronnes de 6 points.
            let open: Node<'float'> = step(0.99995, depth.sample(sunUv).r);
            for (const [radius, turn] of [
                [0.006, 0],
                [0.014, 0.5],
            ] as const)
                for (let i = 0; i < 6; i += 1) {
                    const a = ((i + turn) / 6) * Math.PI * 2;
                    const at = sunUv.add(vec2(Math.cos(a) * radius, Math.sin(a) * radius * 1.6));
                    open = open.add(step(0.99995, depth.sample(at).r));
                }
            const seen = open.div(13).mul(facing).mul(strength);
            const scale = vec2(aspect, 1);
            const q = uv().sub(0.5).mul(scale);
            const s = sunUv.sub(0.5).mul(scale);
            const d = length(q.sub(s));
            const warm = vec3(1.0, 0.82, 0.58);
            // Éblouissement : un cœur serré et une large auréole.
            let light: Node<'vec3'> = warm.mul(
                exp(d.mul(-22))
                    .mul(0.9)
                    .add(exp(d.mul(-4.5)).mul(0.12))
            );
            // Étoile à six branches, fines, qui s'éteignent vite.
            const dir = q.sub(s);
            const angle = atan(dir.y, dir.x);
            const rays = pow(abs(angle.mul(3).add(0.4).sin()), float(90))
                .mul(exp(d.mul(-7)))
                .mul(0.35);
            light = light.add(warm.mul(rays));
            // Fantômes : plus nets quand le soleil approche du centre de l'écran.
            const centred = float(1).sub(length(s).mul(0.8)).max(0.15);
            for (const [k, r, tint] of GHOSTS) {
                const g = length(q.sub(s.mul(k)));
                const disc = smoothstep(float(r), float(r * 0.55), g).mul(0.22);
                const rim = smoothstep(float(r * 0.12), float(0), abs(g.sub(r * 0.9))).mul(0.12);
                light = light.add(
                    vec3(...tint)
                        .mul(disc.add(rim))
                        .mul(centred)
                );
            }
            // Anneau de halo, très pâle, du côté du soleil, frangé de couleur.
            const side = max(normalize(q.add(1e-4)).dot(normalize(s.add(1e-4))), 0).pow(4);
            const ring = (radius: number) => exp(length(q).sub(radius).div(0.018).pow(2).negate());
            light = light.add(vec3(ring(0.565), ring(0.56), ring(0.553)).mul(side).mul(0.1));
            // Voile : le contraste baisse un peu face au soleil, comme dans une vraie optique.
            light = light.add(warm.mul(centred.mul(0.035)));
            return light.mul(seen);
        },
        update(camera, background, turn) {
            if (background !== seenSky) {
                seenSky = background;
                if (!(background instanceof THREE.DataTexture) || !sunInSky(background, turn, sunDirection))
                    sunDirection.copy(SUN_DIRECTION);
            }
            camera.getWorldDirection(_forward);
            const ahead = _forward.dot(sunDirection);
            _sun.copy(sunDirection)
                .multiplyScalar(camera.far * 0.9)
                .add(camera.position);
            _p.copy(_sun).project(camera);
            sunUv.value.set(_p.x * 0.5 + 0.5, _p.y * 0.5 + 0.5);
            aspect.value = camera.aspect;
            // Fondu sur les bords de l'écran (le soleil juste hors champ éblouit encore un peu).
            const out = Math.max(Math.abs(_p.x), Math.abs(_p.y));
            facing.value = ahead <= 0.05 ? 0 : Math.max(0, Math.min(1, (1.25 - out) / 0.35));
        },
    };
}
