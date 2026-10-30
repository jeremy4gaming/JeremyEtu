// @ts-check
// The single mutable runtime state shared by every Journey runtime module.
// Modules receive it explicitly; there is exactly one instance per page module
// (created by Pages/Journey/Journey.razor.js), and it survives dispose/initialize like before.
import { createCombo } from '../Combo.js';
import { createRenderQuality } from '../RenderQuality.js';
import { bindTrack } from './Track.js';

// World chunk width in world units (streamed ±2 chunks around the rider).
export const CHUNK_SIZE = 48;

/**
 * @typedef {{ x: number, y: number }} LevelPoint
 * @typedef {import('../Terrain.js').Level & { name: string, subtitle: string, biome: string, skyTop: string, skyBottom: string,
 *   distantColor: string, midColor: string, groundColor: string, accentColor: string, difficulty: number,
 *   pickups: LevelPoint[], base?: JourneyLevel }} JourneyLevel
 * @typedef {{ invokeMethodAsync: (method: string, ...args: unknown[]) => Promise<unknown> }} DotNetRef
 * @typedef {{ chapterIndex: number, startChapter: string }} VoyageProgress
 * @typedef {{ terrainHeight: (x: number) => number, pathHeight: (x: number) => number }} BoundTrack
 * @typedef {ReturnType<typeof import('../Sequence.js').createSequence>} JourneySequence
 * @typedef {'ground' | 'skyway'} TrackRoute
 * @typedef {'libre' | 'zen' | 'voyage'} RunMode
 * @typedef {object} JourneyState
 * @property {HTMLElement | null} stage
 * @property {DotNetRef | null} dotnet
 * @property {import('three/webgpu').Scene | null} scene
 * @property {import('three/webgpu').WebGPURenderer | null} renderer
 * @property {import('three/webgpu').RenderPipeline | null} pipeline
 * @property {ReturnType<typeof import('./Camera.js').createCamera> | null} camera
 * @property {JourneyLevel | null} level
 * @property {import('three/webgpu').Timer | null} clock
 * @property {number} frame
 * @property {(() => void) | null} resize
 * @property {((event: KeyboardEvent) => void) | null} keyDown
 * @property {((event: KeyboardEvent) => void) | null} keyUp
 * @property {((event: PointerEvent) => void) | null} pointerDown
 * @property {((event: PointerEvent) => void) | null} pointerUp
 * @property {(() => void) | null} visibility
 * @property {((event: PointerEvent) => void) | null} pointerCancel
 * @property {(() => void) | null} blur
 * @property {number} lastFrameTime
 * @property {number} lastRenderCalls
 * @property {number} lastRenderTriangles
 * @property {number} lastDrawCalls
 * @property {import('three/webgpu').Object3D | null} terrain
 * @property {import('three/webgpu').Object3D[]} scenery
 * @property {import('./World.js').ChunkPickup[]} collectibles
 * @property {ReturnType<typeof import('../Rider.js').createRider> | null} rider
 * @property {import('three/webgpu').Object3D | null} shadow
 * @property {import('three/webgpu').Object3D | null} dust
 * @property {Map<number, import('three/webgpu').Object3D>} chunks
 * @property {number} lastMilestone
 * @property {number} lastAct
 * @property {ReturnType<typeof import('../Environment.js').createEnvironment> | null} environment
 * @property {ReturnType<typeof import('../Particles.js').createParticles> | null} particles
 * @property {unknown} connection
 * @property {Map<string, unknown>} remote
 * @property {number} online
 * @property {number} lastBroadcast
 * @property {number} lastHud
 * @property {boolean} sound
 * @property {import("./Audio.js").AudioGraph | null} audio
 * @property {ReturnType<typeof import('../Music.js').createMusic> | null} scoreMusic
 * @property {{ master: number, music: number, sfx: number, ambient: number }} volumes
 * @property {boolean} disposed
 * @property {number} loading
 * @property {boolean} playing
 * @property {boolean} finished
 * @property {boolean} pressed
 * @property {string | number | null} inputOwner
 * @property {boolean} levelReady
 * @property {boolean} userPaused
 * @property {string} playerName
 * @property {number} x
 * @property {number} y
 * @property {number} vy
 * @property {number} speed
 * @property {number} rotation
 * @property {number} airRotation
 * @property {boolean} grounded
 * @property {TrackRoute} route
 * @property {TrackRoute} lastLandingRoute
 * @property {number} coins
 * @property {number} score
 * @property {Set<unknown>} collected
 * @property {number} mastery
 * @property {number} highPickups
 * @property {number} highPickupAct
 * @property {string | null} notice
 * @property {number} noticeUntil
 * @property {number} noticePriority
 * @property {number} noticeHoldUntil
 * @property {string | null} pendingMilestone
 * @property {string | null} pendingReward
 * @property {unknown} lastHudPayload
 * @property {number} charge
 * @property {number} coyote
 * @property {number} airTime
 * @property {number} accumulator
 * @property {boolean} skipSkywayRamp
 * @property {ReturnType<typeof import('../Combo.js').createCombo>} combo
 * @property {{ multiplier: number, points: number } | null} finalCombo
 * @property {number} wipeout
 * @property {number} wipeoutAngle
 * @property {number} wipeoutSpan
 * @property {ReturnType<typeof import('../Particles.js').createTrailPool> | null} trailPool
 * @property {ReturnType<typeof import('../Sfx.js').createSfx> | null} sfx
 * @property {number} musicIntensity
 * @property {boolean} hudFinished
 * @property {{ flips: number } | null} achievement
 * @property {boolean} paused
 * @property {import('three/webgpu').BufferGeometry | null} trailGeometry
 * @property {import("three/webgpu").MeshBasicMaterial | null} trailMaterial
 * @property {import('three/webgpu').Mesh<import('three/webgpu').RingGeometry, import('three/webgpu').MeshBasicMaterial> | null} landingPulse
 * @property {number} pulseGrowth
 * @property {number} pulseFade
 * @property {boolean} pulseEllipse
 * @property {import('three/webgpu').Mesh<import('three/webgpu').RingGeometry, import('three/webgpu').MeshBasicMaterial> | null} pickupConfirmation
 * @property {number} pickupTime
 * @property {import('three/webgpu').Object3D[]} speedStreaks
 * @property {Awaited<ReturnType<typeof import('../Assets.js').loadJourneyAssets>> | null} assets
 * @property {ReturnType<typeof import('../RenderQuality.js').createRenderQuality>} performance
 * @property {{ noiseStrength: number, detailStrength: number, slopeInfluence: number, sunIntensity: number, fogDensity: number }} art
 * @property {boolean} debugVisible
 * @property {boolean} usesServerApi
 * @property {BoundTrack | null} track
 * @property {RunMode} mode
 * @property {ReturnType<typeof import('./MetaBridge.js').createEventBus> | null} events
 * @property {ReturnType<typeof import('./MetaBridge.js').createMetaBridge> | null} metaBridge
 * @property {unknown} metaReport
 * @property {number} runSeconds
 * @property {unknown} rail
 * @property {boolean} wing
 * @property {number} wingAmount
 * @property {number} grabs
 * @property {number} grabPose
 * @property {number} holdTime
 * @property {unknown} featureMeshes
 * @property {unknown} sparkPool
 * @property {unknown} chunkInstances
 * @property {unknown} pipelineWarmup
 * @property {unknown} scenePass
 * @property {JourneySequence | null} sequence
 * @property {VoyageProgress | null} voyage
 * @property {string | null} chapterId
 * @property {ReturnType<typeof import('../Story.js').buildStory> | null} story
 * @property {Uint8Array | null} storyFound
 * @property {number} storyChapter
 * @property {number} storyBeat
 * @property {number} storyChapterT
 * @property {boolean} voyageArrived
 * @property {import("./Feedback.js").MemoryRelicPool | null} memoryRelics
 * @property {(() => void) | null} onArrival
 * @property {number} runSeed
 * @property {ReturnType<typeof import('../Weather.js').createWeatherState> | null} weather
 * @property {unknown} weatherParticles
 * @property {unknown} wildlife
 * @property {{ active: boolean } | null} photo
 * @property {JourneyLevel | null} baseLevel
 * @property {number} terrainSeed
 * @property {number} difficulty
 * @property {number} difficultyTier
 * @property {ReturnType<typeof import('../FlowMode.js').createFlow> | null} flow
 * @property {ReturnType<typeof import('../Storm.js').createStorm> | null} storm
 * @property {{ bestTrick?: { name: string, kind?: string, turns?: number, points: number } | null, endReason?: string | null, tricks?: number, maxMultiplier?: number, closeCalls?: number, hazardClears?: number, perfects?: number, flows?: number } | null} runStats
 * @property {unknown} trickCallout
 * @property {(() => void) | null} onStormCaught
 * @property {import("./Feedback.js").FeedbackVfx | null} vfx
 * @property {(() => void) | null} vfxOff
 * @property {unknown} stormWall
 * @property {number} stormHold
 * @property {{ tuck: number, layout: number, stretch: number } | null} trickPose
 * @property {unknown} cameraFrame
 * @property {ReturnType<typeof import('./HudView.js').mountHudView> | null} hud
 * @property {import('./Settings.js').Settings | null} settings
 * @property {unknown} grade
 * @property {import('../meta/Challenges.js').ChallengeItem[] | null} challenges
 * @property {unknown} challengeRun
 * @property {unknown} challengeText
 * @property {number} challengeVersion
 * @property {import('./Ghost.js').GhostView | null} ghostView
 * @property {import('../meta/GhostTrace.js').GhostRecorder | null} ghostRecorder
 * @property {((state: JourneyState, delta: number) => void) | null} ghostUpdate
 * @property {import('three/webgpu').Object3D[] | null} ghostWarm
 * @property {import("./Feedback.js").LaunchInfo | null} lastLaunch
 * @property {boolean} pumping
 * @property {number} speedCapBonus
 * @property {number} lastLandingBoost
 * @property {number} chasmFalls
 * @property {number} obstacleHits
 * @property {number} obstacleClears
 * @property {number} obstacleCursor
 * @property {number} spinDir
 * @property {number} gustCue
 */

/** @returns {JourneyState} */
export function createState() {
    /** @type {JourneyState} */
    const state = {
        stage: null, dotnet: null, scene: null, renderer: null, pipeline: null, camera: null, level: null,
        clock: null, frame: 0, resize: null, keyDown: null, keyUp: null, pointerDown: null, pointerUp: null, visibility: null,
        pointerCancel: null, blur: null,
        lastFrameTime: 0, lastRenderCalls: 0, lastRenderTriangles: 0, lastDrawCalls: 0,
        terrain: null, scenery: [], collectibles: [], rider: null, shadow: null, dust: null,
        chunks: new Map(), lastMilestone: 0, lastAct: 0, environment: null, particles: null,
        connection: null, remote: new Map(), online: 1, lastBroadcast: 0, lastHud: 0,
        sound: true, audio: null, scoreMusic: null, volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 }, disposed: false, loading: 0,
        playing: false, finished: false, pressed: false, inputOwner: null, levelReady: false, userPaused: false, playerName: 'Voyageur',
        x: 2, y: 0, vy: 0, speed: 8, rotation: 0, airRotation: 0, grounded: true, route: 'ground', lastLandingRoute: 'ground',
        coins: 0, score: 0, collected: new Set(), mastery: 0, highPickups: 0, highPickupAct: -1, notice: null, noticeUntil: 0,
        noticePriority: 0, noticeHoldUntil: 0, pendingMilestone: null, pendingReward: null,
        lastHudPayload: null,
        charge: 0, coyote: 0, airTime: 0, accumulator: 0, skipSkywayRamp: false,
        combo: createCombo(), finalCombo: null, wipeout: 0, wipeoutAngle: 0, wipeoutSpan: 0,
        trailPool: null, sfx: null, musicIntensity: 0, hudFinished: false, achievement: null, paused: false,
        trailGeometry: null, trailMaterial: null, landingPulse: null, pulseGrowth: 0, pulseFade: 0, pulseEllipse: false, pickupConfirmation: null, pickupTime: 0, speedStreaks: [], assets: null,
        performance: createRenderQuality(),
        art: { noiseStrength: 0.18, detailStrength: 0.017, slopeInfluence: 0.09, sunIntensity: 2, fogDensity: 0.012 },
        debugVisible: false, usesServerApi: false,
        track: null,
        // R2: run mode, meta event bus, mechanics (grind / grab / glide) and their render pools.
        mode: 'libre', events: null, metaBridge: null, metaReport: null, runSeconds: 0,
        rail: null, wing: false, wingAmount: 0, grabs: 0, grabPose: 0, holdTime: 0,
        featureMeshes: null, sparkPool: null, chunkInstances: null, pipelineWarmup: null, scenePass: null,
        // R2b Voyage: biome sequence, chapter/story progress, memory relic pool, arrival hook.
        sequence: null, voyage: null, chapterId: null, story: null, storyFound: null, storyChapter: -1,
        storyBeat: 0, storyChapterT: 0, voyageArrived: false, memoryRelics: null, onArrival: null,
        // R3: weather/wildlife seed and systems, photo mode.
        runSeed: 0, weather: null, weatherParticles: null, wildlife: null, photo: null,
        // Horizons 3.0 Flow V2: the authored level behind the run's seeded copy
        // (state.level after start()), its terrain seed, and the act difficulty
        // (0..1) and tier (0 calme … 4 expert; WorldSequence.DIFFICULTY_TIERS).
        baseLevel: null, terrainSeed: 0, difficulty: 0, difficultyTier: 0,
        // Horizons 3.0 Flow V3 (Simulation.resetPlayer fills them): Flow gauge / mode
        // (FlowMode.js shape), the Libre storm (Storm.js shape), per-run stats for the
        // summary, the HUD trick callout, and the orchestrator hook the render loop
        // calls once the storm caught the rider (endRun('storm')).
        flow: null, storm: null, runStats: null, trickCallout: null, onStormCaught: null,
        // Horizons 3.0 Flow V4 (declared here in the V5 integration so every
        // cross-module field has a default; owners fill them on first use):
        //  - VfxAgent (Feedback / StormFx): the VFX bundle and its bus unsubscribe,
        //    the storm meshes the warm-up reads, and the engulf hold (s) Render.js
        //    waits on before endRun('storm'); RiderPose: eased trick pose weights.
        vfx: null, vfxOff: null, stormWall: null, stormHold: 0, trickPose: null,
        //  - CameraAgent: the camera frame (Camera.frameState creates it lazily).
        cameraFrame: null,
        //  - UiAgent: the DOM HUD (Hud.mountHud), settings (Settings.applySettings),
        //    photo grades (Render.createRenderer).
        hud: null, settings: null, grade: null,
        //  - ProgressionAgent: run challenges (Simulation.resetChallenges) and the
        //    ghost / record flag (Ghost.js; ghostWarm = parked meshes for the warm-up).
        challenges: null, challengeRun: null, challengeText: null, challengeVersion: -1,
        ghostView: null, ghostRecorder: null, ghostUpdate: null, ghostWarm: null,
        //  - PhysicsAgent (Simulation.resetPlayer fills them).
        lastLaunch: null, pumping: false, speedCapBonus: 0, lastLandingBoost: 0,
        chasmFalls: 0, obstacleHits: 0, obstacleClears: 0, obstacleCursor: -1, spinDir: 0, gustCue: 0
    };
    state.track = bindTrack(state);
    return state;
}
