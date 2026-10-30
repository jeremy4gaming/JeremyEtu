// @ts-check
import { createResources } from './resources.js';
import { DEFAULT_CUBE_COLOR, WORLD } from './config.js';

/**
 * @typedef {import('./level-builder.js').LevelData} LevelData
 * @typedef {Omit<LevelData, 'metadata'> & { metadata: NonNullable<LevelData['metadata']> & { theme?: string } }} LoadedLevel level returned by /levels/{id}
 * @typedef {{ id: string, name: string, difficulty: number }} LevelCatalogEntry
 * @typedef {{ id?: string, displayName?: string, bio?: string }} SessionProfile
 * @typedef {{ invokeMethodAsync: (method: string, ...args: unknown[]) => Promise<unknown> }} DotNetRef
 * @typedef {import('./gameplay.js').LevelObject} LevelObject
 * @typedef {import('./gameplay.js').Physics} Physics
 * @typedef {import('./storage.js').Quality} Quality
 * @typedef {import('./scene.js').PlayerRig} PlayerRig
 * @typedef {{
 *   bridge: { dotNet: DotNetRef | null, lifecycleVersion: number },
 *   runtime: ReturnType<typeof createResources>,
 *   view: {
 *     container: HTMLElement | null,
 *     scene: import('three').Scene | null,
 *     camera: import('three').OrthographicCamera | null,
 *     renderer: import('three').WebGLRenderer | null,
 *     timer: import('three').Timer | null,
 *     stars: import('./scene.js').StarField | null,
 *     groundLine: ReturnType<typeof import('./scene.js').createGroundGuide> | null,
 *     player: PlayerRig | null,
 *     particles: ReturnType<typeof import('./effects.js').createParticles> | null
 *   },
 *   level: {
 *     current: LoadedLevel | null,
 *     id: string | null,
 *     catalog: LevelCatalogEntry[],
 *     leaderboard: unknown[],
 *     meshes: import('three').Object3D[],
 *     objects: LevelObject[],
 *     finishGate: import('three').Object3D | null,
 *     presence: Record<string, number>
 *   },
 *   race: {
 *     phase: string, mode: string, attempts: number, progress: number, rotationZ: number,
 *     physics: Physics & { speed: number },
 *     input: { keyboardPressed: boolean, pointerPressed: boolean, activePointerId: number | null, jumpConsumed: boolean },
 *     sync: { lastProgress: number, lastSyncAt: number }
 *   },
 *   hud: { message: string },
 *   presence: {
 *     connection: import('@microsoft/signalr').HubConnection | null,
 *     color: string,
 *     lastBroadcastAt: number,
 *     broadcastIntervalMs: number,
 *     remotePlayers: import('./presence.js').RemotePlayers
 *   },
 *   session: { token: string | null, profile: SessionProfile | null },
 *   audio: { enabled: boolean, musicVolume: number, sfxVolume: number, musicTimer: number, nextBeatTime: number, beat: number, currentLevelId: string | null },
 *   settings: { quality: Quality, reducedEffects: boolean },
 *   economy: import('./economy.js').Economy
 * }} ImmersiveState
 */

/** @returns {ImmersiveState['race']['physics']} */
function createPhysics() {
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
        portalTouches: new Map()
    };
}

/** @returns {ImmersiveState} */
export function createImmersiveState() {
    return {
        bridge: {
            dotNet: null,
            lifecycleVersion: 0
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
            particles: null
        },
        level: {
            current: null,
            id: null,
            catalog: [],
            leaderboard: [],
            meshes: [],
            objects: [],
            finishGate: null,
            presence: {}
        },
        race: {
            phase: 'lobby',
            mode: 'play',
            attempts: 0,
            progress: 0,
            rotationZ: 0,
            physics: createPhysics(),
            input: {
                keyboardPressed: false,
                pointerPressed: false,
                activePointerId: null,
                jumpConsumed: false
            },
            sync: {
                lastProgress: -1,
                lastSyncAt: 0
            }
        },
        hud: {
            message: 'Chargement...'
        },
        presence: {
            connection: null,
            color: '#22d3ee',
            lastBroadcastAt: 0,
            broadcastIntervalMs: 80,
            remotePlayers: new Map()
        },
        session: {
            token: null,
            profile: null
        },
        audio: {
            enabled: true,
            musicVolume: 0.62,
            sfxVolume: 0.82,
            musicTimer: 0,
            nextBeatTime: 0,
            beat: 0,
            currentLevelId: null
        },
        settings: {
            quality: 'balanced',
            reducedEffects: false
        },
        economy: {
            bigCoinsByLevel: {},
            ownedColors: new Set([DEFAULT_CUBE_COLOR]),
            totalBigCoins: 0
        }
    };
}
