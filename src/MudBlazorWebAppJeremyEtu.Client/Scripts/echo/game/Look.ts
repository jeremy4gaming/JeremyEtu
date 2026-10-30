// Cartoon look for the Blender-built 3D characters: a stepped light ramp, a soft rim
// and an inverted-hull outline, so they sit naturally on top of the pre-rendered,
// painterly backdrop and terrain pictures. Works on skinned and plain meshes.
import * as THREE from 'three';

export type ToonSource = THREE.MeshStandardMaterial & { isMeshToonMaterial?: boolean }

let ramp: THREE.DataTexture | null = null;
const toonCache: WeakMap<object, Map<string, THREE.Material>> = new WeakMap();
const outlineCache: Map<string, THREE.MeshBasicMaterial> = new Map();

function rampTexture() {
    if (ramp) return ramp;
    // Soft 5-step ramp: shadows never go black, the lit side stays rich.
    const steps = [0.46, 0.62, 0.78, 0.92, 1.0];
    const data = new Uint8Array(steps.length * 4);
    steps.forEach((value, index) => { const v = Math.round(value * 255); data.set([v, v, v, 255], index * 4); });
    ramp = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.generateMipmaps = false; ramp.needsUpdate = true;
    return ramp;
}

const RIM = new THREE.Color('#bfe6ff');

// MeshToonMaterial with the source's maps, vertex colours and emissive, plus a fresnel rim.
export function toonMaterial(source: ToonSource, { rim = 0.5, lift = 0 }: { rim?: number, lift?: number } = {}): THREE.Material {
    if (!source || source.isMeshToonMaterial) return source;
    const variants: Map<string, THREE.Material> = toonCache.get(source) ?? new Map(); toonCache.set(source, variants);
    const cacheKey = `${rim}/${lift}`;
    const cached = variants.get(cacheKey);
    if (cached) return cached;
    const material = new THREE.MeshToonMaterial({
        color: source.color?.clone() ?? new THREE.Color('#ffffff'), map: source.map ?? null, vertexColors: !!source.vertexColors,
        emissive: source.emissive?.clone() ?? new THREE.Color('#000000'), emissiveMap: source.emissiveMap ?? null, emissiveIntensity: source.emissiveIntensity ?? 1,
        normalMap: source.normalMap ?? null, alphaMap: source.alphaMap ?? null, transparent: !!source.transparent, opacity: source.opacity ?? 1, side: source.side, alphaTest: source.alphaTest ?? 0,
        depthWrite: source.depthWrite, gradientMap: rampTexture()
    });
    if (source.normalScale) material.normalScale.copy(source.normalScale);
    material.name = source.name;
    material.onBeforeCompile = shader => {
        shader.uniforms.rimColor = { value: RIM }; shader.uniforms.rimAmount = { value: rim }; shader.uniforms.liftAmount = { value: lift };
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform float rimAmount;\nuniform float liftAmount;')
            .replace('#include <opaque_fragment>', `
                vec3 rimView = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
                float rimFresnel = pow(1.0 - saturate(dot(normalize(normal), rimView)), 2.6);
                // A little self-lit colour so a hero never turns grey against a busy, saturated backdrop.
                outgoingLight += diffuseColor.rgb * liftAmount;
                outgoingLight += rimColor * rimFresnel * rimAmount * (0.35 + 0.65 * saturate(dot(normalize(normal), normalize(vec3(0.35, 0.55, 0.75)))));
                #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => `toon-${rim}-${lift}`;
    variants.set(cacheKey, material);
    return material;
}

function outlineMaterial(color: string, thickness: number) {
    const key = `${color}/${thickness}`;
    const cached = outlineCache.get(key);
    if (cached) return cached;
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, toneMapped: false });
    material.onBeforeCompile = shader => {
        shader.uniforms.outlineWidth = { value: thickness };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float outlineWidth;')
            .replace('#include <skinning_vertex>', `#include <skinning_vertex>
                #ifdef USE_SKINNING
                    transformed += normalize(objectNormal) * outlineWidth;
                #else
                    transformed += normalize(normal) * outlineWidth;
                #endif`);
    };
    material.customProgramCacheKey = () => `outline-${thickness}`;
    outlineCache.set(key, material);
    return material;
}

// Converts every mesh under root. Idempotent per mesh. Transparent parts get the toon
// shading but no outline (wings, glow shells).
export function stylize<T extends THREE.Object3D>(root: T, { outline = true, color = '#16262a', thickness = 0.022, rim = 0.5, lift = 0 }: { outline?: boolean, color?: string, thickness?: number, rim?: number, lift?: number } = {}): T {
    // QA only: ?debug&look=0 shows the models with their original materials for comparison.
    try { const query = new URL(location.href).searchParams; if (query.has('debug') && query.get('look') === '0') return root; } catch { /* no location */ }
    root.traverse(node => {
        const object = node as THREE.Mesh & { isSkinnedMesh?: boolean };
        if (!(object.isMesh || object.isSkinnedMesh) || object.userData.stylized) return;
        object.userData.stylized = true;
        const original = object.material as ToonSource | ToonSource[];
        if (Array.isArray(original)) { object.material = original.map(item => toonMaterial(item, { rim, lift })); return; }
        const toon = toonMaterial(original, { rim, lift });
        const outlined = outline && !original.transparent && !original.userData?.noOutline && (original.emissiveIntensity ?? 0) < 1.5;
        if (!outlined) { object.material = toon; return; }
        const geometry = object.geometry;
        if (!geometry.userData.outlineGroups) {
            const count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
            geometry.clearGroups(); geometry.addGroup(0, count, 0); geometry.addGroup(0, count, 1);
            geometry.userData.outlineGroups = true;
        }
        object.material = [toon, outlineMaterial(color, thickness)];
    });
    return root;
}

export function disposeLook() {
    ramp?.dispose(); ramp = null;
    for (const material of outlineCache.values()) material.dispose();
    outlineCache.clear();
}
