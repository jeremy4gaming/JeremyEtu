// Matières réalistes (textures PBR CC0 de Poly Haven : couleur, normales, rugosité), posées en projection triplanaire
// selon l'orientation de chaque surface : une texture pour les dessus (herbe, mousse), une autre pour les flancs
// (terre caillouteuse, roche) ; le chemin du niveau devient une sente de terre forestière aux bords irréguliers.
// Les normales sont fusionnées par la méthode « UDN » (relief juste sur les trois axes, sans couture). Écrit en TSL
// (WebGPU). Sous la pluie (Wetness.ts), ces matières s'assombrissent et deviennent brillantes ; la sente garde des
// flaques dans ses creux, où l'eau lisse reflète le ciel et se ride sous les gouttes.

import * as THREE from 'three/webgpu';
import type { Node, TextureNode } from 'three/webgpu';
import { loadTexture, releaseTexture } from './Assets.ts';
import { puddleMask, rainRipples, skyTint, wetSurface, type WetOptions } from './Wetness.ts';
import {
    abs,
    cameraPosition,
    clamp,
    dot,
    float,
    materialRoughness,
    mix,
    mx_noise_float,
    normalize,
    normalWorldGeometry,
    positionWorld,
    pow,
    saturate,
    select,
    sin,
    smoothstep,
    texture,
    transformNormalToView,
    vec3,
    vec4,
    vertexColor,
} from 'three/tsl';

const ROOT = new URL('../assets/echo2/polyhaven/', globalThis.location?.href ?? 'http://localhost/').href;

export interface PbrSet {
    map: THREE.Texture;
    normal: THREE.Texture;
    rough: THREE.Texture;
}

export type PbrName =
    'leafy_grass' | 'forest_ground_04' | 'brown_mud_rocks_01' | 'cliff_side' | 'mossy_rock' | 'bark_brown_02';

export interface PbrLibrary {
    get(name: PbrName): PbrSet;
    dispose(): void;
}

/**
 * Bibliothèque des matières : chaque texture est d'abord une texture vide, puis la vraie (KTX2 si elle a été compressée,
 * sinon le JPG) prend sa place dans les nœuds TSL qui l'utilisent, dès qu'elle arrive (Assets.ts).
 */
export function createPbrLibrary(renderer: THREE.WebGPURenderer): PbrLibrary {
    const sets = new Map<PbrName, PbrSet>();
    const urls: string[] = [];
    let disposed = false;
    void renderer; // filtrage anisotrope : WebGPU borne lui-même à ce que le GPU accepte
    const anisotropy = 8;
    const prepare = (t: THREE.Texture, srgb: boolean) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = anisotropy;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    const load = (set: PbrSet, key: keyof PbrSet, url: string, srgb: boolean) => {
        const waiting = set[key];
        urls.push(url);
        loadTexture(url, srgb).then(
            (real) => {
                if (disposed) return;
                prepare(real, srgb);
                set[key] = real;
                for (const node of USERS.get(waiting) ?? []) node.value = real;
                USERS.delete(waiting);
                waiting.dispose();
            },
            (e: unknown) => console.warn(`Echo v2 : texture absente (${url})`, e)
        );
    };
    return {
        get(name) {
            let s = sets.get(name);
            if (!s) {
                const wait = (srgb: boolean) => prepare(new THREE.Texture(), srgb);
                s = { map: wait(true), normal: wait(false), rough: wait(false) };
                const at = (file: string) => `${ROOT}textures/${name}/${file}.jpg`;
                load(s, 'map', at('diff'), true);
                load(s, 'normal', at('nor'), false);
                load(s, 'rough', at('rough'), false);
                sets.set(name, s);
            }
            return s;
        },
        dispose() {
            disposed = true;
            for (const s of sets.values()) for (const t of [s.map, s.normal, s.rough]) USERS.delete(t);
            for (const url of urls) releaseTexture(url);
        },
    };
}

/** Nœuds TSL qui échantillonnent une texture d'attente : ils passent à la vraie texture quand elle arrive. */
const USERS = new WeakMap<THREE.Texture, TextureNode[]>();

function sample(t: THREE.Texture, uvs: Node<'vec2'>): TextureNode {
    const node = texture(t, uvs);
    const list = USERS.get(t);
    if (list) list.push(node);
    else USERS.set(t, [node]);
    return node;
}

export interface TriplanarOptions {
    top: PbrSet;
    side: PbrSet;
    /** Répétitions par case (dessus, flancs). */
    topScale: number;
    sideScale: number;
    /** Sente de terre sur les dessus, le long du chemin du niveau (|z − 0,6 sin(0,11 x)| < ~1,2). */
    path?: PbrSet;
    pathScale?: number;
    /** Part de la couleur des sommets gardée en teinte (0 : texture seule). */
    tint?: number;
    /** Force du relief des normales. */
    bump?: number;
    /** Humidité sous la pluie (par défaut : poreux, abrité par les arbres) ; `false` : jamais mouillé. */
    wet?: WetOptions | false;
    /** Flaques dans les creux de la sente (avec `path`). */
    puddles?: boolean;
}

/** Ajoute la projection triplanaire PBR à un matériau (couleur, rugosité, normales), en TSL. */
export function triplanarPbr(material: THREE.MeshStandardNodeMaterial, o: TriplanarOptions): void {
    const path = o.path ?? o.top;
    const n = normalWorldGeometry;
    const w0 = pow(abs(n), vec3(6));
    const w = w0.div(w0.x.add(w0.y).add(w0.z));
    const p = positionWorld;
    const ss = o.sideScale;
    const ts = o.topScale;
    const ps = o.pathScale ?? o.topScale;
    // Sente de terre sur les dessus, le long du chemin du niveau, aux bords irréguliers.
    let pm: Node<'float'> = float(0);
    if (o.path) {
        const wob = sample(o.side.rough, p.xz.mul(0.11)).g.sub(0.5);
        const d = abs(p.z.sub(sin(p.x.mul(0.11)).mul(0.6))).add(wob.mul(0.9));
        pm = float(1)
            .sub(smoothstep(0.75, 1.35, d))
            .mul(smoothstep(0.75, 0.95, n.y));
    }
    const facingUp = n.y.greaterThan(0);
    /** Échantillon du dessus (herbe ou sente) ou, sous les surplombs, du flanc. */
    const topOf = (a: THREE.Texture, b: THREE.Texture, under: THREE.Texture) =>
        select(facingUp, mix(sample(a, p.xz.mul(ts)), sample(b, p.xz.mul(ps)), pm), sample(under, p.xz.mul(ss)));
    const blend = (x: Node<'vec4'>, y: Node<'vec4'>, z: Node<'vec4'>) => x.mul(w.x).add(y.mul(w.y)).add(z.mul(w.z));
    const side = (t: THREE.Texture, uvs: Node<'vec2'>) => sample(t, uvs) as unknown as Node<'vec4'>;
    // Couleur : la texture, à peine teintée par la couleur des sommets (palette du niveau).
    const albedo = blend(
        side(o.side.map, p.zy.mul(ss)),
        topOf(o.top.map, path.map, o.side.map) as unknown as Node<'vec4'>,
        side(o.side.map, p.xy.mul(ss))
    );
    const tint = mix(vec3(1), clamp(vertexColor().rgb.mul(1.7), 0, 1.4), o.tint ?? 0.25);
    material.vertexColors = false; // la teinte est dosée ici
    material.colorNode = vec4(albedo.rgb.mul(tint), 1);
    material.roughnessNode = blend(
        side(o.side.rough, p.zy.mul(ss)),
        topOf(o.top.rough, path.rough, o.side.rough) as unknown as Node<'vec4'>,
        side(o.side.rough, p.xy.mul(ss))
    ).g.mul(materialRoughness);
    // Normales : la pente de chaque texture ajoutée à la normale de la surface, par axe (méthode « UDN »).
    const k = o.bump ?? 1;
    const unpack = (c: Node<'vec4'>) =>
        c.xyz
            .mul(2)
            .sub(1)
            .mul(vec3(k, k, 1));
    const nX = unpack(side(o.side.normal, p.zy.mul(ss)));
    const nY = unpack(topOf(o.top.normal, path.normal, o.side.normal) as unknown as Node<'vec4'>);
    const nZ = unpack(side(o.side.normal, p.xy.mul(ss)));
    const wX = vec3(abs(nX.z).mul(n.x), nX.y.add(n.y), nX.x.add(n.z));
    const wY = vec3(nY.x.add(n.x), abs(nY.z).mul(n.y), nY.y.add(n.z));
    const wZ = vec3(nZ.x.add(n.x), nZ.y.add(n.y), abs(nZ.z).mul(n.z));
    const worldN = normalize(wX.mul(w.x).add(wY.mul(w.y)).add(wZ.mul(w.z)));
    material.normalNode = transformNormalToView(worldN);
    if (o.wet !== false) wetSurface(material, o.wet ?? { porosity: 0.75, gloss: 0.35, sheltered: true });
    if (o.puddles && o.path) puddle(material, pm, worldN);
}

/**
 * Flaques de la sente : eau sombre et lisse (le ciel s'y reflète par l'éclairage d'ambiance), surface plane ridée par
 * les gouttes, bord mouillé autour. Les creux sont ceux d'un bruit lent, à l'échelle de quelques pas.
 */
function puddle(material: THREE.MeshStandardNodeMaterial, onPath: Node<'float'>, worldN: Node<'vec3'>) {
    const p = positionWorld;
    // Mêmes cellules que le son (WeatherSound.ts, `puddleAt`) : une flaque ronde au milieu de chaque cellule tirée,
    // au bord ondulé par un bruit lent.
    const wobble = mx_noise_float(vec3(p.x.mul(1.3), 2.3, p.z.mul(1.3))).mul(0.18);
    const water = puddleMask(p.xz, wobble, onPath);
    const rim = puddleMask(p.xz, wobble.add(0.12), onPath).sub(water);
    const base = vec4(material.colorNode as Node<'vec4'>);
    material.colorNode = vec4(base.rgb.mul(float(1).sub(water.mul(0.62)).sub(rim.mul(0.2))), base.a);
    material.roughnessNode = mix(material.roughnessNode as Node<'float'>, float(0.03), water);
    const ripple = rainRipples(p.xz);
    const flat = normalize(vec3(ripple.x.negate(), 1, ripple.y.negate()));
    const n = normalize(mix(worldN, flat, water));
    material.normalNode = transformNormalToView(n);
    // Reflet du ciel (Fresnel) : l'éclairage d'ambiance est volontairement bas dans le sous-bois, une flaque doit
    // pourtant renvoyer le ciel clair ; les rides le font frémir.
    const view = normalize(cameraPosition.sub(p));
    const fresnel = pow(float(1).sub(saturate(dot(n, view))), 5)
        .mul(0.95)
        .add(0.05);
    material.emissiveNode = skyTint.mul(fresnel.mul(water).mul(0.4));
}
