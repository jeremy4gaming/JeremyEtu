// Types de l'environnement (Environment.ts garde les noms publics).
import type * as THREE from 'three/webgpu';
import type { JourneyLevel } from '../runtime/State.ts';

export type EnvLevel = JourneyLevel;
export type LookColorKey =
    | 'top'
    | 'bottom'
    | 'hemisphereSky'
    | 'hemisphereGround'
    | 'directional'
    | 'accent'
    | 'mid'
    | 'ground'
    | 'sandDark'
    | 'sandBase'
    | 'sandLight'
    | 'rockTint'
    | 'brassColor';
export type LookScalarKey =
    | 'cloudScale'
    | 'starAmount'
    | 'moonAmount'
    | 'hemisphereBase'
    | 'directionalScale'
    | 'nightCap'
    | 'sunsetCap'
    | 'deckAmount'
    | 'brass';
export interface Look {
    id: string | null;
    level: EnvLevel | null;
    top: THREE.Color;
    bottom: THREE.Color;
    accent: THREE.Color;
    mid: THREE.Color;
    ground: THREE.Color;
    sandDark: THREE.Color;
    sandBase: THREE.Color;
    sandLight: THREE.Color;
    ridgeDays: THREE.Color[];
    ridgeNights: THREE.Color[];
    hemisphereSky: THREE.Color;
    hemisphereGround: THREE.Color;
    hemisphereBase: number;
    directional: THREE.Color;
    directionalScale: number;
    nightCap: number;
    sunsetCap: number;
    cloudScale: number;
    starAmount: number;
    moonAmount: number;
    deckAmount: number;
    brass: number;
    brassColor: THREE.Color;
    fascia: number;
    rockTint: THREE.Color;
    ruins: boolean;
}
export interface LookWeights {
    sky: number;
    light: number;
    ground: number;
    ridges: number[];
}
export type ParallaxMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
export type ViewCamera = THREE.OrthographicCamera | (THREE.Camera & { isOrthographicCamera?: undefined });

// Champs publiés par l'environnement et réécrits par les transitions (voir Environment.environment).
export interface EnvironmentView {
    fogScale: number;
    skywayFascia: number;
    biome: 'ruins' | 'default';
    levelId: string | null;
}
