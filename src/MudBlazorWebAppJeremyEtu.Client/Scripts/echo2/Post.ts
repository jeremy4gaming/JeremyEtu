// Post-traitement (WebGPU, TSL) : une seule chaîne de rendu (RenderPipeline), reconstruite à chaque changement de
// qualité.
//   basse   : rendu direct, sans chaîne (le plus léger) ;
//   moyenne : scène → rendu des tons et sRGB → anticrénelage SMAA ;
//   haute   : + halo doux sur ce qui brille vraiment (éclats, lanternes, Source, reflets du soleil sur l'eau) ;
//   ultra   : + occlusion ambiante GTAO, appliquée à la seule lumière d'ambiance (pieds d'arbres, creux, dessous des
//             plateformes), comme le veut la méthode : la lumière directe et les ombres restent intactes.
// Toujours : un léger vignettage qui ramène l'œil au centre. L'anticrénelage passe en dernier, sur l'image en sRGB.

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    builtinAOContext,
    float,
    length,
    mix,
    mrt,
    normalView,
    output,
    pass,
    renderOutput,
    screenUV,
    smoothstep,
    uniform,
    vec2,
    vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Post {
    render(): void;
    setSize(width: number, height: number, pixelRatio: number): void;
    setQuality(quality: Quality): void;
    dispose(): void;
}

/** Réglages du halo : seuls les pixels au-delà du seuil (lumière HDR > 1) rayonnent. */
const BLOOM = { strength: 0.45, radius: 0.55, threshold: 1.0 };
const VIGNETTE = 0.3;

interface Chain {
    pipeline: THREE.RenderPipeline;
    dispose(): void;
}

/** Vignettage : bords un peu plus sombres (ellipse un peu plus large que haute). */
function vignette(color: Node<'vec4'>, strength: Node<'float'>): Node<'vec4'> {
    const d = screenUV.sub(0.5).mul(vec2(1.15, 1));
    const keep = smoothstep(float(0.85), float(0.25), length(d));
    return vec4(color.rgb.mul(mix(float(1).sub(strength), float(1), keep)), color.a);
}

function buildChain(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    quality: Quality,
    strength: Node<'float'>
): Chain {
    const owned: { dispose(): void }[] = [];
    const scenePass = pass(scene, camera);
    owned.push(scenePass);
    if (quality === 'ultra') {
        // Pré-passe des normales et de la profondeur, GTAO, puis la scène éclairée avec l'occlusion sur l'ambiance.
        const prePass = pass(scene, camera);
        prePass.setMRT(mrt({ output: normalView }));
        const aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera);
        aoPass.resolutionScale = 0.5;
        aoPass.radius.value = 0.9;
        aoPass.thickness.value = 1.5;
        aoPass.distanceExponent.value = 1.4;
        scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r);
        owned.push(prePass, aoPass);
    } else scenePass.setMRT(mrt({ output }));
    let color: Node<'vec4'> = scenePass.getTextureNode('output') as unknown as Node<'vec4'>;
    if (quality === 'high' || quality === 'ultra') {
        const glow = bloom(color, BLOOM.strength, BLOOM.radius, BLOOM.threshold);
        glow.setResolutionScale?.(0.5);
        owned.push(glow);
        color = color.add(glow) as unknown as Node<'vec4'>;
    }
    color = vignette(color, strength);
    const pipeline = new THREE.RenderPipeline(renderer);
    // Rendu des tons et sRGB ici (et non en sortie) : l'anticrénelage travaille sur l'image d'écran.
    pipeline.outputColorTransform = false;
    const aa = smaa(renderOutput(color));
    owned.push(aa);
    pipeline.outputNode = aa;
    return {
        pipeline,
        dispose() {
            pipeline.dispose();
            for (const o of owned) o.dispose();
        },
    };
}

export function createPost(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
    const strength = uniform(VIGNETTE);
    let quality: Quality = 'high';
    let chain: Chain | null = null;
    let failed = false;
    const plain = () => {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
    };
    return {
        render() {
            if (quality === 'low' || failed) return plain();
            try {
                chain ??= buildChain(renderer, scene, camera, quality, strength);
                chain.pipeline.render();
            } catch (e) {
                // Une chaîne qui ne se construit pas (pilote, mémoire) ne doit pas tout arrêter : rendu direct.
                console.warn('Echo v2 : post-traitement indisponible, rendu direct', e);
                failed = true;
                chain?.dispose();
                chain = null;
                plain();
            }
        },
        setSize() {
            // La chaîne suit la taille du moteur de rendu d'elle-même.
        },
        setQuality(next) {
            if (next === quality) return;
            quality = next;
            chain?.dispose();
            chain = null;
        },
        dispose() {
            chain?.dispose();
            chain = null;
        },
    };
}
