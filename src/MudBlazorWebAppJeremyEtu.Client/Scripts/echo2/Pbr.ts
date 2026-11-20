// Matières réalistes (textures PBR CC0 de Poly Haven : couleur, normales, rugosité), posées en projection triplanaire
// selon l'orientation de chaque surface : une texture pour les dessus (herbe, mousse), une autre pour les flancs
// (terre caillouteuse, roche) ; le chemin du niveau devient une sente de terre forestière aux bords irréguliers.
// Les normales sont fusionnées par la méthode « UDN » (relief juste sur les trois axes, sans couture).

import * as THREE from 'three';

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

export function createPbrLibrary(renderer: THREE.WebGLRenderer): PbrLibrary {
    const loader = new THREE.TextureLoader();
    const sets = new Map<PbrName, PbrSet>();
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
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

/** Ajoute la projection triplanaire PBR à un MeshStandardMaterial (couleur, rugosité, normales). */
export function triplanarPbr(material: THREE.MeshStandardMaterial, o: TriplanarOptions): void {
    const path = o.path ?? o.top;
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, {
            tTopD: { value: o.top.map },
            tTopN: { value: o.top.normal },
            tTopR: { value: o.top.rough },
            tSideD: { value: o.side.map },
            tSideN: { value: o.side.normal },
            tSideR: { value: o.side.rough },
            tPathD: { value: path.map },
            tPathN: { value: path.normal },
            tPathR: { value: path.rough },
        });
        const f = (n: number) => n.toFixed(4);
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', 'varying vec3 vWPos;\nvarying vec3 vWNor;\n#include <common>')
            .replace(
                '#include <worldpos_vertex>',
                `#include <worldpos_vertex>
                vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                vWNor = normalize(mat3(modelMatrix) * objectNormal);`
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                `#include <common>
                varying vec3 vWPos; varying vec3 vWNor;
                uniform sampler2D tTopD, tTopN, tTopR, tSideD, tSideN, tSideR, tPathD, tPathN, tPathR;
                vec3 triW(vec3 n) { vec3 w = pow(abs(n), vec3(6.0)); return w / (w.x + w.y + w.z); }
                float pathMask(vec3 p, vec3 n) {
                    ${o.path ? '' : 'return 0.0;'}
                    float wob = texture2D(tSideR, p.xz * 0.11).g - 0.5;
                    float d = abs(p.z - sin(p.x * 0.11) * 0.6) + wob * 0.9;
                    return (1.0 - smoothstep(0.75, 1.35, d)) * smoothstep(0.75, 0.95, n.y);
                }
                vec4 topSample(sampler2D a, sampler2D b, vec3 p, float m) {
                    return mix(texture2D(a, p.xz * ${f(o.topScale)}), texture2D(b, p.xz * ${f(o.pathScale ?? o.topScale)}), m);
                }`
            )
            .replace(
                '#include <map_fragment>',
                `vec3 tn = normalize(vWNor);
                vec3 tw = triW(tn);
                float pm = pathMask(vWPos, tn);
                vec4 cX = texture2D(tSideD, vWPos.zy * ${f(o.sideScale)});
                vec4 cZ = texture2D(tSideD, vWPos.xy * ${f(o.sideScale)});
                vec4 cY = tn.y > 0.0 ? topSample(tTopD, tPathD, vWPos, pm) : texture2D(tSideD, vWPos.xz * ${f(o.sideScale)});
                diffuseColor *= cX * tw.x + cY * tw.y + cZ * tw.z;`
            )
            .replace(
                '#include <color_fragment>',
                `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
                    diffuseColor.rgb *= mix(vec3(1.0), clamp(vColor.rgb * 1.7, 0.0, 1.4), ${f(o.tint ?? 0.25)});
                #endif`
            )
            .replace(
                '#include <roughnessmap_fragment>',
                `float rX = texture2D(tSideR, vWPos.zy * ${f(o.sideScale)}).g;
                float rZ = texture2D(tSideR, vWPos.xy * ${f(o.sideScale)}).g;
                float rY = tn.y > 0.0 ? topSample(tTopR, tPathR, vWPos, pm).g : texture2D(tSideR, vWPos.xz * ${f(o.sideScale)}).g;
                float roughnessFactor = roughness * (rX * tw.x + rY * tw.y + rZ * tw.z);`
            )
            .replace(
                '#include <normal_fragment_maps>',
                `{
                    float k = ${f(o.bump ?? 1)};
                    vec3 nX = texture2D(tSideN, vWPos.zy * ${f(o.sideScale)}).xyz * 2.0 - 1.0;
                    vec3 nZ = texture2D(tSideN, vWPos.xy * ${f(o.sideScale)}).xyz * 2.0 - 1.0;
                    vec3 nY = (tn.y > 0.0 ? topSample(tTopN, tPathN, vWPos, pm) : texture2D(tSideN, vWPos.xz * ${f(o.sideScale)})).xyz * 2.0 - 1.0;
                    nX.xy *= k; nY.xy *= k; nZ.xy *= k;
                    // UDN : on ajoute la pente de la texture à la normale de la surface, sur chaque axe.
                    vec3 wX = vec3(abs(nX.z) * tn.x, nX.y + tn.y, nX.x + tn.z);
                    vec3 wY = vec3(nY.x + tn.x, abs(nY.z) * tn.y, nY.y + tn.z);
                    vec3 wZ = vec3(nZ.x + tn.x, nZ.y + tn.y, abs(nZ.z) * tn.z);
                    vec3 worldN = normalize(wX * tw.x + wY * tw.y + wZ * tw.z);
                    normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
                }`
            );
    };
    material.customProgramCacheKey = () =>
        `pbr-${o.top.map.uuid}-${o.side.map.uuid}-${path.map.uuid}-${o.topScale}-${o.sideScale}-${o.tint}-${o.bump}`;
}
