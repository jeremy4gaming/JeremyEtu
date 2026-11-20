// Habillage d'un niveau à thème (forêt) : lumière du monde, ciel, terrain organique, végétation, eau, ambiance et
// post-traitement. La salle d'essai, elle, garde ses boîtes colorées (View.ts).

import * as THREE from 'three';
import { createAmbience } from './Ambience.ts';
import type { Rig } from './Camera.ts';
import { createNature } from './Nature.ts';
import { createPost, type Post } from './Post.ts';
import type { Room } from './Room.ts';
import { createPbrLibrary } from './Pbr.ts';
import { createProps } from './Props.ts';
import { createSky, loadHdrSky, SUN_DIRECTION, skyEnvironment } from './Sky.ts';
import { createDetailTextures } from './Detail.ts';
import { createGrass, type Grass } from './Grass.ts';
import { createTerrain } from './Terrain.ts';
import type { SimEvent, State } from './Types.ts';
import { createWater } from './Water.ts';

/** Position affichée de Brin (interpolée). */
interface Pose {
    x: number;
    y: number;
    z: number;
}

/** Brins d'herbe par case², selon le préréglage. */
const GRASS = { low: 0, medium: 7, high: 16, ultra: 28 } as const;

export interface LevelDressing {
    post: Post;
    /** Préréglage de qualité : densité de l'herbe, occlusion ambiante, halo. */
    setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void;
    update(state: State, pose: Pose, rig: Rig, events: readonly SimEvent[], dt: number): void;
    dispose(): void;
}

/** Habille un niveau à thème : lumière du monde, ciel, terrain, végétation, eau, ambiance, post-traitement. */
export function dressLevel(
    scene: THREE.Scene,
    room: Room,
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    hemisphere: THREE.HemisphereLight,
    sun: THREE.DirectionalLight
): LevelDressing {
    // Lumière du sous-bois : ambiance tirée du ciel (IBL), léger rebond vert du sol, soleil chaud aux ombres douces.
    scene.environment = skyEnvironment(renderer);
    scene.environmentIntensity = 0.75;
    hemisphere.color.set('#dff4ff');
    hemisphere.groundColor.set('#4f6a3a');
    hemisphere.intensity = 0.35;
    sun.color.set('#ffe4b5');
    sun.intensity = 3.2;
    sun.shadow.normalBias = 0.03;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMappingExposure = 1.0;
    for (const k of ['left', 'bottom'] as const) sun.shadow.camera[k] = -28;
    for (const k of ['right', 'top'] as const) sun.shadow.camera[k] = 28;
    sun.shadow.camera.updateProjectionMatrix();
    const sky = createSky(scene, new THREE.Vector3());
    // Mode réglages : la scène et ses lumières, pour ajuster l'image depuis la console.
    if (new URLSearchParams(globalThis.location.search).has('debug'))
        Object.assign(globalThis, { __echo2scene: { scene, renderer, sun, hemisphere } });
    // Ciel photographié (HDR, Poly Haven) : fond et éclairage d'ambiance, tourné pour que le soleil soit du bon côté.
    let disposed = false;
    loadHdrSky(
        new URL('../assets/echo2/polyhaven/hdri/kloofendal_48d_partly_cloudy_puresky_2k.hdr', globalThis.location.href)
            .href,
        Math.atan2(SUN_DIRECTION.z, SUN_DIRECTION.x)
    )
        .then((hdr) => {
            if (disposed) return hdr.texture.dispose();
            sky.useHdr(hdr);
            scene.environmentIntensity = 0.35; // la photo éclaire bien plus que le ciel peint
            const pmrem = new THREE.PMREMGenerator(renderer);
            scene.environment?.dispose();
            scene.environment = pmrem.fromEquirectangular(hdr.texture).texture;
            pmrem.dispose();
        })
        .catch((e: unknown) => console.warn('Echo v2 : ciel HDR non chargé', e));
    const detail = createDetailTextures();
    const pbr = createPbrLibrary(renderer);
    const terrain = createTerrain(scene, room.solids, detail, pbr);
    const nature = createNature(scene, room.decor ?? [], pbr);
    const props = createProps(scene, room.decor ?? []);
    // Pas d'herbe sur le chemin (une sente de mousse qui serpente un peu) ni dans le lit du ruisseau du plateau.
    const falls = (room.decor ?? []).filter((d) => d.type === 'waterfall');
    const onPath = (x: number, z: number) =>
        Math.abs(z - Math.sin(x * 0.11) * 0.6) < 1.1 ||
        falls.some((f) => x > f.x && x < f.x + 18 && Math.abs(z - f.z - Math.sin(((x - f.x) / 16) * 5.2) * 0.9) < 2.2);
    let grass: Grass | null = null;
    let grassDensity = -1;
    const water = createWater(scene, room.water ?? [], room.solids, room.decor ?? []);
    const ambience = createAmbience(scene, room, new URL('../models/echo/ronceur.glb', globalThis.location.href).href);
    const post = createPost(renderer, scene, camera);
    const eye = new THREE.Vector3();
    let time = 0;
    return {
        post,
        setQuality(quality) {
            const density = GRASS[quality];
            if (density !== grassDensity) {
                grass?.dispose();
                grass = density > 0 ? createGrass(scene, room.solids, density, onPath) : null;
                grassDensity = density;
            }
            post.setQuality(quality);
        },
        update(state, pose, rig, events, dt) {
            time += dt;
            grass?.update(time);
            eye.set(rig.eye.x, rig.eye.y, rig.eye.z);
            sky.update(time, eye);
            nature.update(time);
            water.update(time);
            terrain.update(dt);
            ambience.update(state, time, dt, eye);
            // Le champignon sous Brin s'écrase quand il rebondit.
            if (events.includes('spring')) {
                const near = terrain.springs.find(
                    (s) =>
                        pose.x > s.solid.x - 0.6 &&
                        pose.x < s.solid.x + s.solid.w + 0.6 &&
                        pose.z > s.solid.z - 0.6 &&
                        pose.z < s.solid.z + s.solid.d + 0.6
                );
                near?.bounce();
            }
        },
        dispose() {
            disposed = true;
            grass?.dispose();
            props.dispose();
            pbr.dispose();
            if (scene.background instanceof THREE.Texture) scene.background.dispose();
            detail.dispose();
            scene.environment?.dispose();
            post.dispose();
            ambience.dispose();
            water.dispose();
            nature.dispose();
            terrain.dispose();
            sky.dispose();
        },
    };
}
