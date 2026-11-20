// Matières réalistes (textures PBR CC0 de Poly Haven : couleur, normales, rugosité), posées en projection triplanaire
// selon l'orientation de chaque surface : une texture pour les dessus (herbe, mousse), une autre pour les flancs
// (terre caillouteuse, roche) ; le chemin du niveau devient une sente de terre forestière aux bords irréguliers.
// Les normales sont fusionnées par la méthode « UDN » (relief juste sur les trois axes, sans couture). Écrit en TSL
// (WebGPU).

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    abs,
    clamp,
    float,
    materialRoughness,
    mix,
    normalize,
    normalWorldGeometry,
    positionWorld,
    pow,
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

export function createPbrLibrary(renderer: THREE.WebGPURenderer): PbrLibrary {
    const loader = new THREE.TextureLoader();
    const sets = new Map<PbrName, PbrSet>();
    void renderer; // filtrage anisotrope : WebGPU borne lui-même à ce que le GPU accepte
    const anisotropy = 8;
    const load = (name: PbrName, file: string, srgb: boolean) => {
        const t = loader.load(`${ROOT}textures/${name}/${file}.jpg`);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = anisotropy;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
    };
    return {
        get(name) {
            let s = sets.get(name);
            if (!s) {
                s = {
                    map: load(name, 'diff', true),
                    normal: load(name, 'nor', false),
                    rough: load(name, 'rough', false),
                };
                sets.set(name, s);
            }
            return s;
        },
        dispose() {
            for (const s of sets.values()) {
                s.map.dispose();
                s.normal.dispose();
                s.rough.dispose();
            }
        },
    };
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
        const wob = texture(o.side.rough, p.xz.mul(0.11)).g.sub(0.5);
        const d = abs(p.z.sub(sin(p.x.mul(0.11)).mul(0.6))).add(wob.mul(0.9));
        pm = float(1)
            .sub(smoothstep(0.75, 1.35, d))
            .mul(smoothstep(0.75, 0.95, n.y));
    }
    const facingUp = n.y.greaterThan(0);
    /** Échantillon du dessus (herbe ou sente) ou, sous les surplombs, du flanc. */
    const topOf = (a: THREE.Texture, b: THREE.Texture, under: THREE.Texture) =>
        select(facingUp, mix(texture(a, p.xz.mul(ts)), texture(b, p.xz.mul(ps)), pm), texture(under, p.xz.mul(ss)));
    const blend = (x: Node<'vec4'>, y: Node<'vec4'>, z: Node<'vec4'>) => x.mul(w.x).add(y.mul(w.y)).add(z.mul(w.z));
    const side = (t: THREE.Texture, uvs: Node<'vec2'>) => texture(t, uvs) as unknown as Node<'vec4'>;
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
}
