// Nuages du Bois des Sources : une couche qui défile au-dessus du ciel photographié (dôme qui suit la caméra), tirée
// d'une texture de bruit fractal raccordable générée au lancement (aucun fichier) ; leur couverture monte quand le ciel
// se couvre jusqu'à un voile gris uniforme pendant l'averse. Éclairage simple mais crédible : le côté tourné vers le
// soleil est clair, l'épaisseur assombrit, les bords minces s'illuminent près du soleil (liseré argenté).
// Ombres des nuages : le même bruit, projeté sur le sol le long des rayons du soleil, module la lumière du soleil
// (nœud de couleur de la lumière : toutes les matières éclairées en profitent, les ombres portées restent justes) ;
// elles glissent avec le vent, plus marquées par temps couvert. Inspiré du ciel de nuages procédural de
// threejs-conference (Anderson Mancini, `src/clouds/`, MIT) ; écrit ici autrement (projection plane, bruit généré).

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    dot,
    float,
    floor,
    fract,
    hash,
    max,
    mix,
    normalize,
    positionLocal,
    positionWorld,
    pow,
    saturate,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
    vec4,
} from 'three/tsl';
import { SUN_DIRECTION } from './Sky.ts';

/** Hauteur de la couche de nuages (cases) et échelle du bruit (répétitions par case de ce plan). */
const CLOUD_HEIGHT = 600;
const CLOUD_SCALE = 0.35 / CLOUD_HEIGHT;

/** Bruit de valeurs 2D lissé (0 à 1), calculé dans le shader : quatre tirages par cellule. */
function valueNoise(q: Node<'vec2'>): Node<'float'> {
    const cell = floor(q).add(4096);
    const f = fract(q);
    const u = f.mul(f).mul(f.mul(-2).add(3));
    const at = (x: number, y: number) => hash(cell.x.add(x).mul(1619).add(cell.y.add(y).mul(31337)));
    const a = mix(at(0, 0), at(1, 0), u.x);
    const b = mix(at(0, 1), at(1, 1), u.x);
    return mix(a, b, u.y);
}

/** Bruit de valeurs raccordable (période `period` cellules sur `size` pixels), lissé. */
function periodicNoise(size: number, period: number, seed: number): Float32Array {
    const lattice = new Float32Array(period * period);
    let k = seed >>> 0;
    for (let i = 0; i < lattice.length; i += 1) {
        k = (k * 1664525 + 1013904223) >>> 0;
        lattice[i] = k / 4294967296;
    }
    const out = new Float32Array(size * size);
    const at = (x: number, y: number) => lattice[((y + period) % period) * period + ((x + period) % period)]!;
    for (let y = 0; y < size; y += 1)
        for (let x = 0; x < size; x += 1) {
            const fx = (x / size) * period;
            const fy = (y / size) * period;
            const x0 = Math.floor(fx);
            const y0 = Math.floor(fy);
            const sx = fx - x0;
            const sy = fy - y0;
            const u = sx * sx * (3 - 2 * sx);
            const v = sy * sy * (3 - 2 * sy);
            const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * u;
            const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * u;
            out[y * size + x] = a + (b - a) * v;
        }
    return out;
}

/** Texture de bruit fractal raccordable : rouge et vert = deux fonds (4 octaves), bleu = détail fin. */
export function cloudNoiseTexture(size = 256): THREE.DataTexture {
    const fbm = (periods: number[], seed: number) => {
        const sum = new Float32Array(size * size);
        let amp = 0.5;
        let total = 0;
        periods.forEach((p, i) => {
            const n = periodicNoise(size, p, seed + i * 101);
            for (let j = 0; j < sum.length; j += 1) sum[j] = sum[j]! + n[j]! * amp;
            total += amp;
            amp *= 0.5;
        });
        for (let j = 0; j < sum.length; j += 1) sum[j] = sum[j]! / total;
        return sum;
    };
    const r = fbm([4, 8, 16, 32, 64], 11);
    const g = fbm([6, 12, 24, 48], 23);
    const b = fbm([32, 64, 128], 37);
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
        data[i * 4] = Math.round(r[i]! * 255);
        data[i * 4 + 1] = Math.round(g[i]! * 255);
        data[i * 4 + 2] = Math.round(b[i]! * 255);
        data[i * 4 + 3] = 255;
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
}

export interface Clouds {
    /** Couverture (0,3 : quelques cumulus ; 1 : couvert), voile gris (0 à 1), luminosité, force des ombres au sol. */
    readonly coverage: { value: number };
    readonly veil: { value: number };
    readonly brightness: { value: number };
    readonly shadowStrength: { value: number };
    /** Atténuation de la lumière du soleil par les nuages au point éclairé (1 : plein soleil). */
    readonly shadow: Node<'float'>;
    update(dt: number, eye: THREE.Vector3): void;
    dispose(): void;
}

export function createClouds(scene: THREE.Scene): Clouds {
    const noise = cloudNoiseTexture();
    const coverage = uniform(0.32);
    const veil = uniform(0);
    const brightness = uniform(1.5);
    const shadowStrength = uniform(0.45);
    const drift = uniform(new THREE.Vector2());
    const sun = vec3(SUN_DIRECTION.x, SUN_DIRECTION.y, SUN_DIRECTION.z);
    const tex = texture(noise);
    /** Densité des nuages en un point du plan des nuages (coordonnées de bruit). */
    const density = (q: Node<'vec2'>, soft: number) => {
        const n = (tex.sample(q) as unknown as Node<'vec4'>).r
            .mul(0.62)
            .add((tex.sample(q.mul(2.3).add(0.37)) as unknown as Node<'vec4'>).g.mul(0.28))
            .add((tex.sample(q.mul(6.1).sub(drift.mul(0.5))) as unknown as Node<'vec4'>).b.mul(0.1));
        const edge = float(1).sub(coverage);
        return smoothstep(edge.sub(0.05), edge.add(soft), n);
    };

    // Dôme : projection du plan des nuages sur la direction de vue (comprimée vers l'horizon).
    const dir = normalize(positionLocal);
    const q = dir.xz
        .div(dir.y.add(0.12))
        .mul(CLOUD_SCALE * CLOUD_HEIGHT)
        .add(drift);
    const d = density(q, 0.3);
    const thick = density(q.add(vec2(sun.x, sun.z).mul(0.05)), 0.5);
    const facing = max(dot(dir, sun), 0);
    const lit = mix(vec3(1, 0.97, 0.92), vec3(0.58, 0.62, 0.68), thick.mul(0.75));
    const silver = pow(facing, 10).mul(float(1).sub(d)).mul(1.4);
    const grey = vec3(0.52, 0.55, 0.6);
    const colour = mix(lit.add(silver), grey, veil).mul(brightness);
    const horizon = smoothstep(0.0, 0.16, dir.y);
    const alpha = max(d.mul(horizon).mul(0.92), veil.mul(0.9).mul(smoothstep(-0.08, 0.2, dir.y)));
    const material = new THREE.MeshBasicNodeMaterial({
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        fog: false,
    });
    material.colorNode = vec4(colour, 1);
    material.opacityNode = saturate(alpha);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(350, 48, 16, 0, Math.PI * 2, 0, Math.PI * 0.6), material);
    dome.frustumCulled = false;
    dome.renderOrder = -8;
    dome.userData['rainMap'] = false;
    scene.add(dome);

    // Ombres au sol : le point éclairé est remonté jusqu'au plan des nuages le long du rayon du soleil. Bruit calculé
    // (pas de texture : les matières du terrain sont déjà au plafond des textures par étape de shader).
    const p = positionWorld;
    const toPlane = float(CLOUD_HEIGHT).sub(p.y).div(SUN_DIRECTION.y);
    const ground = p.xz.add(vec2(sun.x, sun.z).mul(toPlane)).mul(CLOUD_SCALE).add(drift).mul(8);
    const n = valueNoise(ground)
        .mul(0.68)
        .add(valueNoise(ground.mul(2.7).add(3.1)).mul(0.32));
    const edge = float(1).sub(coverage);
    const shadow = float(1).sub(smoothstep(edge.sub(0.05), edge.add(0.3), n).mul(shadowStrength));

    const wind = new THREE.Vector2(0.0034, 0.0012);
    return {
        coverage,
        veil,
        brightness,
        shadowStrength,
        shadow,
        update(dt, eye) {
            dome.position.set(eye.x, 0, eye.z);
            drift.value.addScaledVector(wind, dt);
            // Garde des coordonnées petites : un décalage de 10 ne change aucune des trois lectures (× 1 ; 2,3 ; 6,1 et
            // 0,5 donnent des nombres entiers de répétitions).
            if (drift.value.x > 10) drift.value.x -= 10;
            if (drift.value.y > 10) drift.value.y -= 10;
        },
        dispose() {
            scene.remove(dome);
            dome.geometry.dispose();
            material.dispose();
            noise.dispose();
        },
    };
}
