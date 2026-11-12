import type { HubConnection } from '@microsoft/signalr';
import type { Object3D, OrthographicCamera, Scene, Timer, WebGPURenderer } from 'three/webgpu';
import type { Economy } from './economy.ts';
import type { LevelObject, Physics } from './gameplay.ts';
import type { LevelData } from './level-builder.ts';
import type { RemotePlayers } from './presence.ts';
import type { createParticles } from './effects.ts';
import type { PlayerRig, StarField, createGroundGuide } from './scene.ts';
import type { Quality } from './storage.ts';
import { createResources } from './resources.ts';
import { DEFAULT_CUBE_COLOR, WORLD } from './config.ts';

export type { Quality };

export type LoadedLevel = Omit<LevelData, 'metadata'> & {
    metadata: NonNullable<LevelData['metadata']> & { theme?: string };
};

interface LevelCatalogEntry {
    id: string;
    name: string;
    difficulty: number;
}

export interface SessionProfile {
    id?: string;
    displayName?: string;
    bio?: string;
}

export interface DotNetRef {
    invokeMethodAsync: (method: string, ...args: unknown[]) => Promise<unknown>;
}

export interface ImmersiveState {
    bridge: { dotNet: DotNetRef | null; lifecycleVersion: number };
    runtime: ReturnType<typeof createResources>;
    view: {
        container: HTMLElement | null;
        scene: Scene | null;
        camera: OrthographicCamera | null;
        renderer: WebGPURenderer | null;
        timer: Timer | null;
        stars: StarField | null;
        groundLine: ReturnType<typeof createGroundGuide> | null;
        player: PlayerRig | null;
        particles: ReturnType<typeof createParticles> | null;
    };
    level: {
        current: LoadedLevel | null;
        id: string | null;
        catalog: LevelCatalogEntry[];
        leaderboard: unknown[];
        meshes: Object3D[];
        objects: LevelObject[];
        finishGate: Object3D | null;
        presence: Record<string, number>;
    };
    race: {
        phase: string;
        mode: string;
        attempts: number;
        progress: number;
        /** performance.now() of the last crash: a held jump must not retry by itself. */
        crashedAt: number;
        rotationZ: number;
        physics: Physics & { speed: number };
        input: {
            keyboardPressed: boolean;
            pointerPressed: boolean;
            activePointerId: number | null;
            jumpConsumed: boolean;
        };
        sync: { lastProgress: number; lastSyncAt: number };
    };
    hud: { message: string };
    presence: {
        connection: HubConnection | null;
        color: string;
        lastBroadcastAt: number;
        broadcastIntervalMs: number;
        remotePlayers: RemotePlayers;
    };
    session: { token: string | null; profile: SessionProfile | null };
    audio: {
        enabled: boolean;
        musicVolume: number;
        sfxVolume: number;
        musicTimer: number;
        nextBeatTime: number;
        beat: number;
        currentLevelId: string | null;
    };
    settings: { quality: Quality; reducedEffects: boolean };
    economy: Economy;
}

function createPhysics(): ImmersiveState['race']['physics'] {
    return {
        x: WORLD.startX,
        y: WORLD.groundTop + WORLD.playerSize / 2,
        width: WORLD.playerSize,
        height: WORLD.playerSize,
        velocityY: 0,
        grounded: false,
        gravityDirection: 1,
        speed: WORLD.runSpeed,
        usedRings: new Set(),
        usedPads: new Set(),
        collectedCoins: new Set(),
        portalTouches: new Map(),
    };
}

export function createImmersiveState(): ImmersiveState {
    return {
        bridge: {
            dotNet: null,
            lifecycleVersion: 0,
        },
        runtime: createResources(window),
        view: {
            container: null,
            scene: null,
            camera: null,
            renderer: null,
            timer: null,
            stars: null,
            groundLine: null,
            player: null,
            particles: null,
        },
        level: {
            current: null,
            id: null,
            catalog: [],
            leaderboard: [],
            meshes: [],
            objects: [],
            finishGate: null,
            presence: {},
        },
        race: {
            phase: 'lobby',
            mode: 'play',
            attempts: 0,
            progress: 0,
            crashedAt: 0,
            rotationZ: 0,
            physics: createPhysics(),
            input: {
                keyboardPressed: false,
                pointerPressed: false,
                activePointerId: null,
                jumpConsumed: false,
            },
            sync: {
                lastProgress: -1,
                lastSyncAt: 0,
            },
        },
        hud: {
            message: 'Chargement...',
        },
        presence: {
            connection: null,
            color: '#22d3ee',
            lastBroadcastAt: 0,
            broadcastIntervalMs: 80,
            remotePlayers: new Map(),
        },
        session: {
            token: null,
            profile: null,
        },
        audio: {
            enabled: true,
            musicVolume: 0.62,
            sfxVolume: 0.82,
            musicTimer: 0,
            nextBeatTime: 0,
            beat: 0,
            currentLevelId: null,
        },
        settings: {
            quality: 'balanced',
            reducedEffects: false,
        },
        economy: {
            bigCoinsByLevel: {},
            ownedColors: new Set([DEFAULT_CUBE_COLOR]),
            totalBigCoins: 0,
        },
    };
}
