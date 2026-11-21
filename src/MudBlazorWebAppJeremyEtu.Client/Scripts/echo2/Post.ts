// Post-traitement (WebGPU, TSL) : une seule chaîne de rendu (RenderPipeline), reconstruite quand le préréglage ou une
// option d'image change (l'ambiance, elle, ne passe que par des uniformes : Look.ts).
//   basse   : rendu direct, sans chaîne (le plus léger) ;
//   moyenne : scène → étalonnage → rendu des tons → anticrénelage SMAA → grain ;
//   haute   : + halo sélectif (canal émissif de la scène et reflets HDR du soleil), reflet d'objectif (LensFlare.ts),
//             aberration chromatique quasi invisible sur les bords ;
//   ultra   : + occlusion ambiante GTAO sur la seule lumière d'ambiance (pré-passe des normales compacte, sans les
//             transparents ni les calques sans relief de Layers.ts) et profondeur de champ légère sur Brin (Dof.ts).
// Le halo part d'une seconde sortie de la passe de la scène (« emissive », MRT) : seul ce qui émet vraiment rayonne,
// et plus les grandes surfaces claires. Organisation des passes (MRT émissif, pré-passe GTAO compacte, calques)
// reprise de « threejs-conference » d'Anderson Mancini (MIT, voir docs/echo/credits.md).

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    builtinAOContext,
    emissive,
    luminance,
    max,
    mrt,
    normalView,
    output,
    packNormalToRGB,
    pass,
    renderOutput,
    sample,
    screenUV,
    unpackRGBToNormal,
    vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { createFocusBlur, type FocusBlur } from './Dof.ts';
import { reliefLayers } from './Layers.ts';
import { createSunFlare, type SunFlare } from './LensFlare.ts';
import { createLook, type Look, type LookId } from './Look.ts';
import { performanceProfile, type PerfProfile } from './PerfProfile.ts';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** Options d'image (onglet Affichage) vues par la chaîne. */
export interface ImageOptions {
    quality: Quality;
    look: LookId;
    lensFlare: boolean;
    dof: boolean;
}

export interface Post {
    render(): void;
    setSize(width: number, height: number, pixelRatio: number): void;
    /** Vrai si la chaîne doit être reconstruite (à précompiler avant de la montrer). */
    setOptions(options: ImageOptions): boolean;
    /** À chaque image, avant `render` : soleil à l'écran, distance de mise au point (Brin). */
    frame(camera: THREE.PerspectiveCamera, focus: number): void;
    /**
     * Précompile les matières (toute la scène, ou un objet) pour la chaîne actuelle, sans rien dessiner. `concurrent` :
     * des images se rendent en même temps (l'état du moteur n'est touché que pendant l'appel).
     */
    compile(object?: THREE.Object3D, concurrent?: boolean): Promise<void>;
    dispose(): void;
}

/** Halo : au-delà de ce seuil (canal émissif), ça rayonne ; reflets HDR du soleil au-delà de `HOT`. */
const BLOOM = { radius: 0.55, threshold: 0.35 };
const HOT = 3;

/** Ce que la chaîne active, selon le préréglage, les options et l'appareil. */
export function chainFeatures(o: ImageOptions, device: PerfProfile) {
    const rich = o.quality === 'high' || o.quality === 'ultra';
    return {
        direct: o.quality === 'low',
        glow: rich,
        fringe: rich,
        flare: rich && o.lensFlare && device.lensFlare,
        ao: o.quality === 'ultra' && device.ambientOcclusion,
        dof: o.quality === 'ultra' && o.dof && device.depthOfField,
    };
}
type Features = ReturnType<typeof chainFeatures>;

interface Chain {
    pipeline: THREE.RenderPipeline;
    passes: THREE.PassNode[];
    glow: ReturnType<typeof bloom> | null;
    dispose(): void;
}

interface Parts {
    look: Look;
    flare: SunFlare;
    focus: FocusBlur;
}

/** Pré-passe des normales (compacte : 8 bits par canal) puis GTAO à demi-résolution. */
function ambientOcclusion(scene: THREE.Scene, camera: THREE.Camera, owned: { dispose(): void }[]) {
    const prePass = pass(scene, camera);
    prePass.transparent = false;
    prePass.setLayers(reliefLayers());
    prePass.setMRT(mrt({ output: packNormalToRGB(normalView) }));
    // La passe impose le format de sortie du moteur à sa construction : on le remet en 8 bits à chaque fois.
    const normals = prePass.renderTarget.texture;
    normals.type = THREE.UnsignedByteType;
    const setup = prePass.setup.bind(prePass);
    prePass.setup = (builder) => {
        const result = setup(builder);
        normals.type = THREE.UnsignedByteType;
        return result;
    };
    const normalTexture = prePass.getTextureNode('output');
    const normal = sample((at) => unpackRGBToNormal(normalTexture.sample(at).xyz));
    const aoPass = ao(prePass.getTextureNode('depth'), normal, camera);
    aoPass.resolutionScale = 0.5;
    aoPass.samples.value = 10;
    aoPass.radius.value = 0.9;
    aoPass.thickness.value = 1.5;
    aoPass.distanceExponent.value = 1.4;
    owned.push(prePass, aoPass);
    return { prePass, context: builtinAOContext(aoPass.getTextureNode().sample(screenUV).r) };
}

/** Lumière de la scène (linéaire) : aberration, profondeur de champ, halo, reflet d'objectif. */
function composeLinear(scenePass: THREE.PassNode, f: Features, parts: Parts, owned: { dispose(): void }[]) {
    const sceneTexture = scenePass.getTextureNode('output');
    let color: Node<'vec4'> = f.fringe ? parts.look.fringe(sceneTexture) : (sceneTexture as unknown as Node<'vec4'>);
    if (f.dof) {
        const blurred = parts.focus.apply(color, sceneTexture, scenePass.getViewZNode());
        owned.push(blurred.owned);
        color = blurred.color;
    }
    let glow: ReturnType<typeof bloom> | null = null;
    if (f.glow) {
        const light = sceneTexture.rgb;
        const y = luminance(light);
        const hot = light.mul(max(y.sub(HOT), 0).div(y.add(1e-3)));
        const source = vec4(scenePass.getTextureNode('emissive').rgb.add(hot), 1);
        glow = bloom(source, parts.look.preset.bloom, BLOOM.radius, BLOOM.threshold);
        glow.setResolutionScale(0.5);
        owned.push(glow);
        color = color.add(glow) as unknown as Node<'vec4'>;
    }
    if (f.flare) {
        const flare = parts.flare.node(scenePass.getTextureNode('depth'));
        color = vec4(color.rgb.add(flare), color.a);
    }
    return { color: parts.look.linear(color), glow };
}

function buildChain(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    f: Features,
    parts: Parts
): Chain {
    const owned: { dispose(): void }[] = [];
    const scenePass = pass(scene, camera);
    owned.push(scenePass);
    const passes = [scenePass];
    if (f.glow) {
        const outputs = mrt({ output, emissive: vec4(emissive, output.a) });
        // Les transparents (étincelles, lueurs) se mélangent aussi dans le canal émissif.
        outputs.setBlendMode('emissive', new THREE.BlendMode(THREE.NormalBlending));
        scenePass.setMRT(outputs);
    } else scenePass.setMRT(mrt({ output }));
    if (f.ao) {
        const occlusion = ambientOcclusion(scene, camera, owned);
        scenePass.contextNode = occlusion.context;
        passes.unshift(occlusion.prePass);
    }
    const linear = composeLinear(scenePass, f, parts, owned);
    const pipeline = new THREE.RenderPipeline(renderer);
    // Rendu des tons et sRGB ici (et non en sortie) : l'étalonnage et l'anticrénelage travaillent sur l'image d'écran.
    pipeline.outputColorTransform = false;
    const aa = smaa(parts.look.display(renderOutput(linear.color)));
    owned.push(aa);
    pipeline.outputNode = parts.look.grain(aa as unknown as Node<'vec4'>);
    return {
        pipeline,
        passes,
        glow: linear.glow,
        dispose() {
            pipeline.dispose();
            for (const o of owned) o.dispose();
        },
    };
}

const _size = new THREE.Vector2();

/**
 * Précompile `object` pour une passe sans contexte : même cible et mêmes sorties (MRT) qu'au rendu, comme
 * `PassNode.compileAsync`, mais pour un seul objet (le démarrage différé compile la scène par morceaux). Three r187
 * projette la scène tout de suite (avant la première attente) puis compile par petits lots entre les images : la cible
 * est rendue aussitôt, les sorties à la fin (chaque lot remet celles de l'appel).
 */
function compilePass(
    renderer: THREE.WebGPURenderer,
    p: THREE.PassNode,
    object: THREE.Object3D,
    scene: THREE.Scene
): Promise<void> {
    const target = renderer.getRenderTarget();
    const outputs = renderer.getMRT();
    renderer.getDrawingBufferSize(_size);
    p.setSize(_size.width, _size.height);
    renderer.setRenderTarget(p.renderTarget);
    renderer.setMRT(p.getMRT());
    const job = renderer.compileAsync(object, p.camera, scene);
    renderer.setRenderTarget(target);
    renderer.setMRT(outputs);
    return job.finally(() => renderer.setMRT(outputs));
}

const same = (a: ImageOptions, b: ImageOptions) =>
    a.quality === b.quality && a.lensFlare === b.lensFlare && a.dof === b.dof;

export function createPost(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
    const look = createLook();
    const parts: Parts = { look, flare: createSunFlare(look.flare), focus: createFocusBlur() };
    let options: ImageOptions = { quality: 'high', look: 'matin', lensFlare: true, dof: true };
    let chain: Chain | null = null;
    let failed = false;
    const plain = () => {
        renderer.setRenderTarget(null);
        renderer.setMRT(null);
        renderer.render(scene, camera);
    };
    const ensure = () => {
        chain ??= buildChain(renderer, scene, camera, chainFeatures(options, performanceProfile), parts);
        return chain;
    };
    const fail = (e: unknown) => {
        // Une chaîne qui ne se construit pas (pilote, mémoire) ne doit pas tout arrêter : rendu direct.
        console.warn('Echo v2 : post-traitement indisponible, rendu direct', e);
        failed = true;
        chain?.dispose();
        chain = null;
    };
    return {
        render() {
            if (options.quality === 'low' || failed) return plain();
            try {
                // Une précompilation en cours peut laisser la cible ou les sorties de sa passe entre deux lots :
                // l'image repart toujours de l'écran.
                renderer.setRenderTarget(null);
                renderer.setMRT(null);
                ensure().pipeline.render();
            } catch (e) {
                fail(e);
                plain();
            }
        },
        setSize() {
            // La chaîne suit la taille du moteur de rendu d'elle-même.
        },
        setOptions(next) {
            const rebuild = !same(next, options);
            if (next.look !== look.id) look.apply(next.look);
            options = { ...next };
            if (chain?.glow) chain.glow.strength.value = look.preset.bloom;
            if (!rebuild) return false;
            chain?.dispose();
            chain = null;
            return true;
        },
        frame(cam, focus) {
            parts.focus.focus.value = focus;
            parts.flare.update(cam, scene.background, scene.backgroundRotation.y);
        },
        compile(object = scene, concurrent = false) {
            if (options.quality === 'low' || failed) return renderer.compileAsync(object, camera, scene);
            let passes: THREE.PassNode[];
            try {
                passes = ensure().passes;
            } catch (e) {
                fail(e);
                return Promise.resolve();
            }
            // Les passes à contexte (occlusion, ultra) ne se précompilent pas : en asynchrone, Three r187 met plus de dix
            // secondes à les construire ; elles se compilent d'un coup à la première image (derrière l'écran de
            // chargement, ou pendant le badge « Préparation de l'image… »).
            const plainPasses = passes.filter((p) => p.contextNode === null);
            // Pendant le jeu : toutes les passes lancées d'un coup (la projection est immédiate).
            if (concurrent)
                return Promise.all(plainPasses.map((p) => compilePass(renderer, p, object, scene))).then(
                    () => undefined
                );
            return plainPasses.reduce<Promise<void>>(
                (previous, p) => previous.then(() => compilePass(renderer, p, object, scene)),
                Promise.resolve()
            );
        },
        dispose() {
            chain?.dispose();
            chain = null;
        },
    };
}
