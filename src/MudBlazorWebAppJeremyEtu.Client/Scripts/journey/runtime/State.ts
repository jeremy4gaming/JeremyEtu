// The single mutable runtime state shared by every Journey runtime module.
// Modules receive it explicitly; there is exactly one instance per page module
// (created by Pages/Journey/Journey.razor.js), and it survives dispose/initialize like before.
import { createInterpolation, type RenderInterpolation } from '../../shared/Interpolation.ts';
import { createCombo } from '../Combo.ts';
import { createRenderQuality } from '../RenderQuality.ts';
import { bindTrack } from './Track.ts';
import type {
    BufferGeometry,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    RenderPipeline,
    RingGeometry,
    Scene,
    Timer,
    WebGPURenderer,
} from 'three/webgpu';
import type { HubConnection } from '@microsoft/signalr';
import type { RemoteRider } from './Network.ts';
import type { Level } from '../Terrain.ts';
import type { createSequence } from '../Sequence.ts';
import type { createCamera } from './Camera.ts';
import type { ChunkInstances, ChunkPickup, FeatureMeshes } from './World.ts';
import type { createRider } from '../Rider.ts';
import type { createEnvironment } from '../Environment.ts';
import type { createParticles, createTrailPool } from '../Particles.ts';
import type { AudioGraph } from './Audio.ts';
import type { createMusic } from '../Music.ts';
import type { createSfx } from '../Sfx.ts';
import type { loadJourneyAssets } from '../Assets.ts';
import type { createEventBus, createMetaBridge } from './MetaBridge.ts';
import type { buildStory } from '../Story.ts';
import type { FeedbackVfx, LaunchInfo, MemoryRelicPool } from './Feedback.ts';
import type { createWeatherState } from '../Weather.ts';
import type { createFlow } from '../FlowMode.ts';
import type { createStorm } from '../Storm.ts';
import type { mountHudView } from './HudView.ts';
import type { Settings } from './Settings.ts';
import type { ChallengeItem, ChallengeRun } from '../meta/Challenges.ts';
import type { Rail } from '../Features.ts';
import type { createWeatherParticles } from '../Particles.ts';
import type { CameraFrame } from './Camera.ts';
import type { GradeUniforms } from './PhotoMode.ts';
import type { PipelineWarmup } from './Render.ts';
import type { SimCallout } from './Simulation.ts';
import type { WildlifeSystem } from './Wildlife.ts';
import type { GhostView } from './Ghost.ts';
import type { GhostRecorder } from '../meta/GhostTrace.ts';

// World chunk width in world units (streamed ±2 chunks around the rider).
export const CHUNK_SIZE = 48;

export interface LevelPoint {
    x: number;
    y: number;
}
export type JourneyLevel = Level & {
    name: string;
    subtitle: string;
    biome: string;
    skyTop: string;
    skyBottom: string;
    distantColor: string;
    midColor: string;
    groundColor: string;
    accentColor: string;
    difficulty: number;
    pickups: LevelPoint[];
    base?: JourneyLevel;
};
export interface DotNetRef {
    invokeMethodAsync: (method: string, ...args: unknown[]) => Promise<unknown>;
}
export interface VoyageProgress {
    chapterIndex: number;
    startChapter: string;
}
export interface BoundTrack {
    terrainHeight: (x: number) => number;
    pathHeight: (x: number) => number;
}
export type JourneySequence = ReturnType<typeof createSequence>;
export type TrackRoute = 'ground' | 'skyway';
export type RunMode = 'libre' | 'zen' | 'voyage';
export interface JourneyState {
    stage: HTMLElement | null;
    dotnet: DotNetRef | null;
    scene: Scene | null;
    renderer: WebGPURenderer | null;
    pipeline: RenderPipeline | null;
    camera: ReturnType<typeof createCamera> | null;
    level: JourneyLevel | null;
    clock: Timer | null;
    frame: number;
    resize: (() => void) | null;
    keyDown: ((event: KeyboardEvent) => void) | null;
    keyUp: ((event: KeyboardEvent) => void) | null;
    pointerDown: ((event: PointerEvent) => void) | null;
    pointerUp: ((event: PointerEvent) => void) | null;
    visibility: (() => void) | null;
    pointerCancel: ((event: PointerEvent) => void) | null;
    blur: (() => void) | null;
    lastFrameTime: number;
    lastRenderCalls: number;
    lastRenderTriangles: number;
    lastDrawCalls: number;
    terrain: Object3D | null;
    collectibles: ChunkPickup[];
    rider: ReturnType<typeof createRider> | null;
    shadow: Object3D | null;
    dust: Object3D | null;
    chunks: Map<number, Object3D>;
    lastMilestone: number;
    lastAct: number;
    environment: ReturnType<typeof createEnvironment> | null;
    particles: ReturnType<typeof createParticles> | null;
    connection: HubConnection | null;
    remote: Map<string, RemoteRider>;
    online: number;
    lastBroadcast: number;
    lastHud: number;
    sound: boolean;
    audio: AudioGraph | null;
    scoreMusic: ReturnType<typeof createMusic> | null;
    volumes: { master: number; music: number; sfx: number; ambient: number };
    disposed: boolean;
    loading: number;
    playing: boolean;
    finished: boolean;
    pressed: boolean;
    inputOwner: string | number | null;
    levelReady: boolean;
    userPaused: boolean;
    playerName: string;
    x: number;
    y: number;
    vy: number;
    speed: number;
    rotation: number;
    airRotation: number;
    grounded: boolean;
    route: TrackRoute;
    lastLandingRoute: TrackRoute;
    coins: number;
    score: number;
    collected: Set<string>;
    mastery: number;
    highPickups: number;
    highPickupAct: number;
    notice: string | null;
    noticeUntil: number;
    noticePriority: number;
    noticeHoldUntil: number;
    pendingMilestone: string | null;
    pendingReward: string | null;
    lastHudPayload: string | null;
    charge: number;
    coyote: number;
    airTime: number;
    accumulator: number;
    interpolation: RenderInterpolation;
    skipSkywayRamp: boolean;
    combo: ReturnType<typeof createCombo>;
    finalCombo: { multiplier: number; points: number } | null;
    wipeout: number;
    wipeoutAngle: number;
    wipeoutSpan: number;
    trailPool: ReturnType<typeof createTrailPool> | null;
    sfx: ReturnType<typeof createSfx> | null;
    musicIntensity: number;
    hudFinished: boolean;
    achievement: { flips: number } | null;
    paused: boolean;
    trailGeometry: BufferGeometry | null;
    trailMaterial: MeshBasicMaterial | null;
    landingPulse: Mesh<RingGeometry, MeshBasicMaterial> | null;
    pulseGrowth: number;
    pulseFade: number;
    pulseEllipse: boolean;
    pickupConfirmation: Mesh<RingGeometry, MeshBasicMaterial> | null;
    pickupTime: number;
    speedStreaks: Object3D[];
    assets: Awaited<ReturnType<typeof loadJourneyAssets>> | null;
    performance: ReturnType<typeof createRenderQuality>;
    art: {
        noiseStrength: number;
        detailStrength: number;
        slopeInfluence: number;
        sunIntensity: number;
        fogDensity: number;
    };
    debugVisible: boolean;
    track: BoundTrack | null;
    mode: RunMode;
    events: ReturnType<typeof createEventBus> | null;
    metaBridge: ReturnType<typeof createMetaBridge> | null;
    metaReport: ReturnType<ReturnType<typeof createMetaBridge>['endRun']> | null;
    runSeconds: number;
    rail: Rail | null;
    wing: boolean;
    wingAmount: number;
    grabs: number;
    grabPose: number;
    holdTime: number;
    featureMeshes: FeatureMeshes | null;
    sparkPool: { mesh: Object3D } | null;
    chunkInstances: ChunkInstances | null;
    pipelineWarmup: PipelineWarmup | null;
    sequence: JourneySequence | null;
    voyage: VoyageProgress | null;
    chapterId: string | null;
    story: ReturnType<typeof buildStory> | null;
    storyFound: Uint8Array | null;
    storyChapter: number;
    storyBeat: number;
    storyChapterT: number;
    voyageArrived: boolean;
    memoryRelics: MemoryRelicPool | null;
    onArrival: (() => void) | null;
    runSeed: number;
    weather: ReturnType<typeof createWeatherState> | null;
    weatherParticles: ReturnType<typeof createWeatherParticles> | null;
    wildlife: WildlifeSystem | null;
    photo: { active: boolean } | null;
    baseLevel: JourneyLevel | null;
    terrainSeed: number;
    difficulty: number;
    difficultyTier: number;
    flow: ReturnType<typeof createFlow> | null;
    storm: ReturnType<typeof createStorm> | null;
    runStats: {
        bestTrick?: { name: string; kind?: string; turns?: number; points: number } | null;
        endReason?: string | null;
        tricks?: number;
        maxMultiplier?: number;
        closeCalls?: number;
        hazardClears?: number;
        perfects?: number;
        flows?: number;
    } | null;
    trickCallout: SimCallout | null;
    onStormCaught: (() => void) | null;
    vfx: FeedbackVfx | null;
    vfxOff: (() => void) | null;
    stormWall: { wall: Object3D; streaks: Object3D } | null;
    stormHold: number;
    trickPose: { tuck: number; layout: number; stretch: number } | null;
    cameraFrame: CameraFrame | null;
    hud: ReturnType<typeof mountHudView> | null;
    settings: Settings | null;
    grade: GradeUniforms | null;
    challenges: ChallengeItem[] | null;
    challengeRun: ChallengeRun | null;
    challengeText: string | null;
    challengeVersion: number;
    ghostView: GhostView | null;
    ghostRecorder: GhostRecorder | null;
    ghostUpdate: ((state: JourneyState, delta: number) => void) | null;
    ghostWarm: Object3D[] | null;
    lastLaunch: LaunchInfo | null;
    pumping: boolean;
    speedCapBonus: number;
    lastLandingBoost: number;
    chasmFalls: number;
    obstacleHits: number;
    obstacleClears: number;
    obstacleCursor: number;
    spinDir: number;
    gustCue: number;
}

export function createState(): JourneyState {
    const state: JourneyState = {
        stage: null,
        dotnet: null,
        scene: null,
        renderer: null,
        pipeline: null,
        camera: null,
        level: null,
        clock: null,
        frame: 0,
        resize: null,
        keyDown: null,
        keyUp: null,
        pointerDown: null,
        pointerUp: null,
        visibility: null,
        pointerCancel: null,
        blur: null,
        lastFrameTime: 0,
        lastRenderCalls: 0,
        lastRenderTriangles: 0,
        lastDrawCalls: 0,
        terrain: null,
        collectibles: [],
        rider: null,
        shadow: null,
        dust: null,
        chunks: new Map(),
        lastMilestone: 0,
        lastAct: 0,
        environment: null,
        particles: null,
        connection: null,
        remote: new Map(),
        online: 1,
        lastBroadcast: 0,
        lastHud: 0,
        sound: true,
        audio: null,
        scoreMusic: null,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        disposed: false,
        loading: 0,
        playing: false,
        finished: false,
        pressed: false,
        inputOwner: null,
        levelReady: false,
        userPaused: false,
        playerName: 'Voyageur',
        x: 2,
        y: 0,
        vy: 0,
        speed: 8,
        rotation: 0,
        airRotation: 0,
        grounded: true,
        route: 'ground',
        lastLandingRoute: 'ground',
        coins: 0,
        score: 0,
        collected: new Set(),
        mastery: 0,
        highPickups: 0,
        highPickupAct: -1,
        notice: null,
        noticeUntil: 0,
        noticePriority: 0,
        noticeHoldUntil: 0,
        pendingMilestone: null,
        pendingReward: null,
        lastHudPayload: null,
        charge: 0,
        coyote: 0,
        airTime: 0,
        accumulator: 0,
        interpolation: createInterpolation(),
        skipSkywayRamp: false,
        combo: createCombo(),
        finalCombo: null,
        wipeout: 0,
        wipeoutAngle: 0,
        wipeoutSpan: 0,
        trailPool: null,
        sfx: null,
        musicIntensity: 0,
        hudFinished: false,
        achievement: null,
        paused: false,
        trailGeometry: null,
        trailMaterial: null,
        landingPulse: null,
        pulseGrowth: 0,
        pulseFade: 0,
        pulseEllipse: false,
        pickupConfirmation: null,
        pickupTime: 0,
        speedStreaks: [],
        assets: null,
        performance: createRenderQuality(),
        art: { noiseStrength: 0.18, detailStrength: 0.017, slopeInfluence: 0.09, sunIntensity: 2, fogDensity: 0.012 },
        debugVisible: false,
        track: null,
        // R2: run mode, meta event bus, mechanics (grind / grab / glide) and their render pools.
        mode: 'libre',
        events: null,
        metaBridge: null,
        metaReport: null,
        runSeconds: 0,
        rail: null,
        wing: false,
        wingAmount: 0,
        grabs: 0,
        grabPose: 0,
        holdTime: 0,
        featureMeshes: null,
        sparkPool: null,
        chunkInstances: null,
        pipelineWarmup: null,
        // R2b Voyage: biome sequence, chapter/story progress, memory relic pool, arrival hook.
        sequence: null,
        voyage: null,
        chapterId: null,
        story: null,
        storyFound: null,
        storyChapter: -1,
        storyBeat: 0,
        storyChapterT: 0,
        voyageArrived: false,
        memoryRelics: null,
        onArrival: null,
        // R3: weather/wildlife seed and systems, photo mode.
        runSeed: 0,
        weather: null,
        weatherParticles: null,
        wildlife: null,
        photo: null,
        // Horizons 3.0 Flow V2: the authored level behind the run's seeded copy
        // (state.level after start()), its terrain seed, and the act difficulty
        // (0..1) and tier (0 calme … 4 expert; WorldSequence.DIFFICULTY_TIERS).
        baseLevel: null,
        terrainSeed: 0,
        difficulty: 0,
        difficultyTier: 0,
        // Horizons 3.0 Flow V3 (Simulation.resetPlayer fills them): Flow gauge / mode
        // (FlowMode.js shape), the Libre storm (Storm.js shape), per-run stats for the
        // summary, the HUD trick callout, and the orchestrator hook the render loop
        // calls once the storm caught the rider (endRun('storm')).
        flow: null,
        storm: null,
        runStats: null,
        trickCallout: null,
        onStormCaught: null,
        // Horizons 3.0 Flow V4 (declared here in the V5 integration so every
        // cross-module field has a default; owners fill them on first use):
        //  - VfxAgent (Feedback / StormFx): the VFX bundle and its bus unsubscribe,
        //    the storm meshes the warm-up reads, and the engulf hold (s) Render.js
        //    waits on before endRun('storm'); RiderPose: eased trick pose weights.
        vfx: null,
        vfxOff: null,
        stormWall: null,
        stormHold: 0,
        trickPose: null,
        //  - CameraAgent: the camera frame (Camera.frameState creates it lazily).
        cameraFrame: null,
        //  - UiAgent: the DOM HUD (Hud.mountHud), settings (Settings.applySettings),
        //    photo grades (Render.createRenderer).
        hud: null,
        settings: null,
        grade: null,
        //  - ProgressionAgent: run challenges (Simulation.resetChallenges) and the
        //    ghost / record flag (Ghost.js; ghostWarm = parked meshes for the warm-up).
        challenges: null,
        challengeRun: null,
        challengeText: null,
        challengeVersion: -1,
        ghostView: null,
        ghostRecorder: null,
        ghostUpdate: null,
        ghostWarm: null,
        //  - PhysicsAgent (Simulation.resetPlayer fills them).
        lastLaunch: null,
        pumping: false,
        speedCapBonus: 0,
        lastLandingBoost: 0,
        chasmFalls: 0,
        obstacleHits: 0,
        obstacleClears: 0,
        obstacleCursor: -1,
        spinDir: 0,
        gustCue: 0,
    };
    state.track = bindTrack(state);
    return state;
}
