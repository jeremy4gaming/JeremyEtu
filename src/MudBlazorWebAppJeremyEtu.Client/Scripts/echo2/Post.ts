// Post-traitement des niveaux : un halo doux sur ce qui brille (éclats, lanternes, Source, reflets du soleil sur
// l'eau, lucioles), un léger vignettage qui ramène l'œil au centre, et le rendu des couleurs (ACES, sRGB). En qualité
// basse ou moyenne, rendu direct (plus léger).

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const VIGNETTE = {
    uniforms: { tDiffuse: { value: null }, strength: { value: 0.32 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
        uniform sampler2D tDiffuse; uniform float strength; varying vec2 vUv;
        void main() {
            vec4 c = texture2D(tDiffuse, vUv);
            vec2 d = vUv - 0.5;
            float v = smoothstep(0.85, 0.25, length(d * vec2(1.15, 1.0)));
            gl_FragColor = vec4(c.rgb * mix(1.0 - strength, 1.0, v), c.a);
        }`,
};

export interface Post {
    render(): void;
    setSize(width: number, height: number, pixelRatio: number): void;
    /** Basse, moyenne : rendu direct ; haute : halo lumineux ; ultra : halo et occlusion ambiante (GTAO). */
    setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void;
    dispose(): void;
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    // Occlusion ambiante : les creux, pieds d'arbres et dessous de plateformes s'assombrissent doucement.
    const gtao = new GTAOPass(scene, camera, 256, 256);
    gtao.blendIntensity = 0.85;
    gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.5, scale: 1.0, samples: 12 });
    gtao.enabled = false;
    // Les effets lumineux et transparents (halos, rayons, lucioles, rideau d'eau) n'occultent rien : on les cache le
    // temps du calcul de l'occlusion (sinon des rectangles sombres apparaissent autour d'eux).
    const renderAO = gtao.render.bind(gtao);
    const hidden: THREE.Object3D[] = [];
    gtao.render = (...args: Parameters<typeof renderAO>) => {
        scene.traverse((o) => {
            if (o.visible && (o.userData['noAO'] || o instanceof THREE.Points || o instanceof THREE.Sprite)) {
                o.visible = false;
                hidden.push(o);
            }
        });
        renderAO(...args);
        for (const o of hidden) o.visible = true;
        hidden.length = 0;
    };
    composer.addPass(gtao);
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.6, 0.82);
    composer.addPass(bloom);
    composer.addPass(new ShaderPass(VIGNETTE));
    composer.addPass(new OutputPass());
    let enabled = true;
    return {
        render() {
            if (enabled) composer.render();
            else renderer.render(scene, camera);
        },
        setSize(width, height, pixelRatio) {
            composer.setPixelRatio(pixelRatio);
            composer.setSize(width, height);
        },
        setQuality(quality) {
            enabled = quality === 'high' || quality === 'ultra';
            gtao.enabled = quality === 'ultra';
        },
        dispose() {
            composer.dispose();
            gtao.dispose();
            bloom.dispose();
        },
    };
}
