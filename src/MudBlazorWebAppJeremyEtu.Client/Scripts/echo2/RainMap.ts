// Carte de hauteur de la pluie : vue de dessus (caméra orthogonale) de tout ce qui arrête la pluie — terrain, arbres,
// rochers, champignons, objets, Brin, surface de l'eau — rendue dans une cible flottante (filtre au plus proche : on
// ne mélange pas les hauteurs de deux objets) ; chaque texel garde la hauteur monde du plus haut obstacle (rouge) et
// s'il y en a un (alpha). Le volume suit la caméra (calé sur la grille des texels : pas de scintillement quand on
// bouge) et n'est redessiné que toutes les N images. Les gouttes (Rain.ts) s'y arrêtent ; les matières mouillées y
// lisent l'abri des arbres (Wetness.ts).
// Technique de la « carte de hauteur » d'Anderson Mancini (threejs-conference, `createCollisionHeight.js`,
// MIT © 2026 Anderson Mancini et Sunag), adaptée : sélection des obstacles par calque (Layers.ts) au lieu d'une liste
// d'objets à cacher, fond vide (alpha 0), centre calé sur les texels, coût par préréglage.

import * as THREE from 'three/webgpu';
import { positionWorld, vec4 } from 'three/tsl';
import { RAIN_MAP } from './Layers.ts';
import type { Quality } from './Materials.ts';
import { copyRainMap, rainMapCenter, rainMapSize, rainMapTexels, rainTarget, shelterGain } from './Wetness.ts';

/** Par préréglage : résolution de la carte, côté couvert (cases), une image sur N redessinée. */
export const RAIN_MAP_QUALITY: Record<Quality, { size: number; span: number; every: number }> = {
    low: { size: 128, span: 48, every: 6 },
    medium: { size: 256, span: 56, every: 4 },
    high: { size: 512, span: 64, every: 3 },
    ultra: { size: 512, span: 72, every: 2 },
};

export interface RainMap {
    setQuality(quality: Quality): void;
    /** Redessine la carte autour de (x, z) si c'est son tour (ou tout de suite si `force`). */
    update(x: number, z: number, force?: boolean): void;
    dispose(): void;
}

/** Ce qui arrête la pluie : surfaces opaques posées dans le monde (pas les particules, le ciel, l'herbe, la faune). */
function blocks(o: THREE.Object3D): boolean {
    const flag = o.userData['rainMap'] as boolean | undefined;
    if (flag !== undefined) return flag;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (o as THREE.Sprite).isSprite) return false;
    const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.NodeMaterial | undefined;
    if (!m) return false;
    const mflag = m.userData['rainMap'] as boolean | undefined;
    if (mflag !== undefined) return mflag;
    if (m.transparent || !m.depthWrite || m.vertexNode) return false;
    if ((mesh.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) return false;
    // Un maillage placé par son `positionNode` (herbe, faune, particules) serait mal dessiné sans sa matière ; le vent
    // des plantes (attribut « sway ») n'est qu'un léger balancement : elles restent des obstacles.
    if (m.positionNode && !mesh.geometry.getAttribute('sway') && !(mesh as THREE.SkinnedMesh).isSkinnedMesh)
        return false;
    return true;
}

export function createRainMap(scene: THREE.Scene, renderer: THREE.WebGPURenderer): RainMap {
    let q = RAIN_MAP_QUALITY.high;
    const target = rainTarget;
    target.setSize(q.size, q.size);
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    material.outputNode = vec4(positionWorld.y, 0, 0, 1);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 260);
    camera.rotation.set(-Math.PI / 2, 0, 0); // regarde vers le bas : droite de l'image = +x, haut de l'image = -z
    camera.layers.set(RAIN_MAP);
    const clear = new THREE.Color();
    let frame = 0;
    let sorted = -1;
    const sort = (o: THREE.Object3D) => {
        if (blocks(o)) o.layers.enable(RAIN_MAP);
        else o.layers.disable(RAIN_MAP);
    };
    const setSpan = () => {
        const h = q.span / 2;
        camera.left = -h;
        camera.right = h;
        camera.top = h;
        camera.bottom = -h;
        camera.updateProjectionMatrix();
    };
    setSpan();
    return {
        setQuality(quality) {
            q = RAIN_MAP_QUALITY[quality];
            target.setSize(q.size, q.size);
            setSpan();
            frame = 0;
        },
        update(x, z, force = false) {
            frame += 1;
            if (!force && frame % q.every !== 0) return;
            // Les objets apparus depuis (Brin, Ronceurs, objets de jeu) : tri des obstacles toutes les ~2 s.
            if (frame - sorted > 120 || sorted < 0) {
                scene.traverse(sort);
                sorted = frame;
            }
            const texel = q.span / q.size;
            const cx = Math.round(x / texel) * texel;
            const cz = Math.round(z / texel) * texel;
            camera.position.set(cx, 140, cz);
            camera.updateMatrixWorld();
            const background = scene.background;
            const override = scene.overrideMaterial;
            const previous = renderer.getRenderTarget();
            const mrt = renderer.getMRT();
            const alpha = renderer.getClearAlpha();
            renderer.getClearColor(clear);
            scene.background = null;
            scene.overrideMaterial = material;
            renderer.setMRT(null);
            renderer.setClearColor(0x000000, 0);
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
            renderer.setRenderTarget(previous);
            rainMapTexels.value = q.size;
            void renderer.compute(copyRainMap);
            renderer.setMRT(mrt);
            renderer.setClearColor(clear, alpha);
            scene.overrideMaterial = override;
            scene.background = background;
            // Les lecteurs (gouttes, matières) prennent le centre et le côté de la carte qui vient d'être dessinée.
            rainMapCenter.value.set(cx, cz);
            rainMapSize.value = q.span;
            shelterGain.value = 1;
        },
        dispose() {
            shelterGain.value = 0;
            target.dispose();
            material.dispose();
        },
    };
}
