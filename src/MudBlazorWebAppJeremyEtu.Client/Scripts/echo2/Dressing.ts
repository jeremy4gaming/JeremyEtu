// Habillage d'un niveau à thème (forêt) : lumière du monde, ciel, terrain organique, végétation, eau et ambiance
// (le post-traitement est commun à toutes les salles : Post.ts, créé par View.ts). La salle d'essai, elle, garde ses boîtes colorées (View.ts).

import * as THREE from 'three/webgpu';
import { createAmbience } from './Ambience.ts';
import type { Rig } from './Camera.ts';
import { createNature } from './Nature.ts';
import type { Room } from './Room.ts';
import { createPbrLibrary } from './Pbr.ts';
import { createPlayView } from './PlayView.ts';
import { createProps } from './Props.ts';
import { createSky, hdrSkyUrl, LEVEL_SKY, loadHdrSky, SUN_DIRECTION } from './Sky.ts';
import type { Tier } from './AssetCatalog.ts';
import { assetTier, onTierChange, setAssetQuality } from './Assets.ts';
import { createDetailTextures } from './Detail.ts';
import { createGrass, type Grass } from './Grass.ts';
import { createTerrain } from './Terrain.ts';
import type { SimEvent, State } from './Types.ts';
import { createWater } from './Water.ts';
import { loadBindings } from './Bindings.ts';
import type { WeatherMode } from './Weather.ts';
import { createWeatherView } from './WeatherView.ts';
import { createImpostorForest, type ImpostorForest } from './Impostors.ts';

/** Position affichée de Brin (interpolée). */
interface Pose {
    x: number;
    y: number;
    z: number;
}

/** Météo choisie : `?meteo=auto|beau|pluie` dans l'adresse (essais), sinon le réglage « Météo » des options. */
function weatherMode(): WeatherMode {
    const asked = new URLSearchParams(globalThis.location.search).get('meteo');
    if (asked) return asked === 'pluie' ? 'rain' : asked === 'beau' ? 'clear' : 'auto';
    return loadBindings().video.weather;
}

/** Brins d'herbe par case², selon le préréglage. */
const GRASS = { low: 0, medium: 7, high: 16, ultra: 28 } as const;

export interface LevelDressing {
    /** Préréglage de qualité : densité de l'herbe, occlusion ambiante, halo. */
    setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void;
    update(state: State, pose: Pose, rig: Rig, events: readonly SimEvent[], dt: number): void;
    dispose(): void;
}

/** Habille un niveau à thème : lumière du monde, ciel, terrain, végétation, eau, ambiance, post-traitement. */
export function dressLevel(
    scene: THREE.Scene,
    room: Room,
    renderer: THREE.WebGPURenderer,
    /** Le GPU prêt (le précalcul de l'éclairage du ciel en a besoin). */
    gpu: Promise<void>,
    hemisphere: THREE.HemisphereLight,
    sun: THREE.DirectionalLight
): LevelDressing {
    // Lumière du sous-bois : ambiance tirée du ciel photographié (IBL, dès qu'il est chargé), léger rebond vert du sol,
    // soleil chaud aux ombres douces.
    scene.environmentIntensity = 0.35; // la photo du ciel éclaire fort
    hemisphere.color.set('#dff4ff');
    hemisphere.groundColor.set('#4f6a3a');
    hemisphere.intensity = 0.35;
    sun.color.set('#ffe4b5');
    sun.intensity = 3.2;
    sun.shadow.normalBias = 0.03;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    sun.shadow.radius = 3; // pénombre adoucie (filtrage PCF élargi)
    renderer.toneMappingExposure = 1.0;
    for (const k of ['left', 'bottom'] as const) sun.shadow.camera[k] = -28;
    for (const k of ['right', 'top'] as const) sun.shadow.camera[k] = 28;
    sun.shadow.camera.updateProjectionMatrix();
    const sky = createSky(scene, new THREE.Vector3());
    // Mode réglages : la scène et ses lumières, pour ajuster l'image depuis la console.
    if (new URLSearchParams(globalThis.location.search).has('debug'))
        Object.assign(globalThis, { __echo2scene: { scene, renderer, sun, hemisphere } });
    // Ciel photographié (HDR, Poly Haven) : fond et éclairage d'ambiance, tourné pour que le soleil soit du bon côté ;
    // au palier de qualité (4K en ultra), rechargé quand le palier change (AssetCatalog.ts).
    let disposed = false;
    setAssetQuality(loadBindings().video.quality);
    let skyTier: Tier | null = null;
    let skyTurn = 0;
    const applySky = async (tier: Tier) => {
        const found = await hdrSkyUrl(LEVEL_SKY, tier);
        if (!found || found.tier === skyTier) return;
        const mine = ++skyTurn;
        const hdr = await loadHdrSky(found.url, Math.atan2(SUN_DIRECTION.z, SUN_DIRECTION.x));
        await gpu;
        if (disposed || mine !== skyTurn) return hdr.texture.dispose();
        const before = scene.background instanceof THREE.Texture ? scene.background : null;
        sky.useHdr(hdr);
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment?.dispose();
        scene.environment = pmrem.fromEquirectangular(hdr.texture).texture;
        pmrem.dispose();
        if (before && before !== hdr.texture) before.dispose();
        skyTier = found.tier;
    };
    const skyFailed = (e: unknown) => console.warn('Echo v2 : ciel HDR non chargé', e);
    void applySky(assetTier()).catch(skyFailed);
    const stopSkyTier = onTierChange((tier) => void applySky(tier).catch(skyFailed));
    // Météo (ciel, nuages, pluie, humidité) : créée avant les matières, qui lisent sa carte de hauteur.
    const weatherView = createWeatherView(scene, renderer, sun, hemisphere, weatherMode());
    const detail = createDetailTextures();
    const pbr = createPbrLibrary(renderer);
    const terrain = createTerrain(scene, room.solids, detail, pbr);
    const nature = createNature(scene, room.decor ?? [], pbr);
    const props = createProps(scene, room.decor ?? []);
    // Forêt lointaine : de vrais arbres du jeu photographiés sous 64 angles (imposteurs octaédriques), dès que le GPU
    // est prêt ; les silhouettes croisées servent en attendant (et si la cuisson échoue).
    let impostors: ImpostorForest | null = null;
    gpu.then(() => {
        if (disposed) return;
        try {
            impostors = createImpostorForest(scene, renderer, room.decor ?? [], () => nature.useImpostors());
        } catch (e) {
            console.warn('Echo v2 : imposteurs de la forêt lointaine indisponibles', e);
        }
    }).catch(() => undefined);
    // Pas d'herbe sur le chemin (une sente de mousse qui serpente un peu) ni dans le lit du ruisseau du plateau.
    const falls = (room.decor ?? []).filter((d) => d.type === 'waterfall');
    const onPath = (x: number, z: number) =>
        Math.abs(z - Math.sin(x * 0.11) * 0.6) < 1.1 ||
        falls.some((f) => x > f.x && x < f.x + 18 && Math.abs(z - f.z - Math.sin(((x - f.x) / 16) * 5.2) * 0.9) < 2.2);
    let grass: Grass | null = null;
    let grassDensity = -1;
    // L'eau ne voit pas ce qui bouge (tronc, radeau : leur écume resterait sur place) ; les nénuphars, si.
    const still = room.solids.filter((b) => !b.live || b.kind === 'pad');
    const water = createWater(scene, room.water ?? [], still, room.decor ?? []);
    // Le monde qui réagit : cosses, buissons, fleurs-interrupteurs, plateformes vivantes (PlayView.ts).
    const play = createPlayView(scene, room);
    const ambience = createAmbience(scene, room, new URL('../models/echo/ronceur.glb', globalThis.location.href).href);
    const eye = new THREE.Vector3();
    const look = new THREE.Vector3();
    let time = 0;
    return {
        setQuality(quality) {
            const density = GRASS[quality];
            setAssetQuality(quality); // palier des textures, du ciel et des modèles (4K / 2K / 1K)
            nature.setQuality(quality);
            props.setQuality(quality);
            // Les options viennent de changer (ou le jeu démarre) : préréglage et mode de la météo.
            weatherView.setQuality(quality);
            weatherView.setMode(weatherMode());
            if (density !== grassDensity) {
                grass?.dispose();
                grass = density > 0 ? createGrass(scene, room.solids, density, onPath) : null;
                grassDensity = density;
            }
        },
        update(state, pose, rig, events, dt) {
            time += dt;
            grass?.update(time, pose.x, pose.y, pose.z);
            eye.set(rig.eye.x, rig.eye.y, rig.eye.z);
            sky.update(time, eye);
            look.set(rig.look.x, rig.look.y, rig.look.z);
            weatherView.update(dt, eye, look);
            nature.update(time);
            props.update(time, eye);
            water.update(time, state, pose, events);
            terrain.update(dt);
            play.update(state, time, dt);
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
            stopSkyTier();
            grass?.dispose();
            props.dispose();
            pbr.dispose();
            if (scene.background instanceof THREE.Texture) scene.background.dispose();
            detail.dispose();
            scene.environment?.dispose();
            ambience.dispose();
            water.dispose();
            impostors?.dispose();
            nature.dispose();
            terrain.dispose();
            play.dispose();
            sky.dispose();
            weatherView.dispose();
        },
    };
}
