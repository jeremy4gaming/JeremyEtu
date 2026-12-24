// The state of Horizons, given to every function that needs it. The page has one (entries/journey.ts), which lives from
// one visit to the next; each run starts its own part again (simulation/run.ts).
import { createInterpolation, type RenderInterpolation } from '../../shared/interpolation.ts';
import { createEventBus } from '../meta/events.ts';
import { createRenderQuality } from '../../shared/render-quality.ts';
import { createEffects } from '../effects-tier.ts';
import type { RunMode } from '../run-mode.ts';
import { freshRun, type Run } from './simulation/run.ts';
import { bindTrack } from './track.ts';
import {
    Color,
    type BufferGeometry,
    type Mesh,
    type MeshBasicMaterial,
    type Object3D,
    type RenderPipeline,
    type RingGeometry,
    type Scene,
    type Timer,
    type WebGPURenderer,
} from 'three/webgpu';
import type { HubConnection } from '@microsoft/signalr';
import type { RemoteRider } from './network.ts';
import type { Level } from '../terrain.ts';
import type { createSequence } from '../sequence.ts';
import type { createCamera } from './camera.ts';
import type { ChunkInstances, ChunkPickup, FeatureMeshes } from './world.ts';
import type { Rider } from '../rider.ts';
import type { createEnvironment } from '../environment.ts';
import type { createParticles, createTrailPool } from '../particles.ts';
import type { AudioGraph } from './audio.ts';
import type { createMusic } from '../music.ts';
import type { createSfx } from '../sfx.ts';
import type { loadJourneyAssets } from '../assets.ts';
import type { MetaBridge } from './meta-bridge.ts';
import type { FeedbackVfx, MemoryRelicPool } from './feedback.ts';
import type { createWeatherState } from '../weather.ts';
import type { Hud } from './hud-view.ts';
import { readSettings, type Settings } from './settings/stored.ts';
import type { createWeatherParticles } from '../particles.ts';
import type { CameraFrame } from './camera.ts';
import type { InputOwner, TitleHold, TouchInput } from './input.ts';
import type { GradeUniforms, PhotoSession } from './photo-mode.ts';
import type { PipelineWarmup } from './render/warmup.ts';
import type { WildlifeSystem } from './wildlife.ts';
import type { GhostView } from './ghost.ts';
import type { GhostTrace } from '../meta/ghost-trace.ts';

// World chunk width in world units (streamed ±2 chunks around the rider).
export const CHUNK_SIZE = 48;

interface LevelPoint {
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
export interface BoundTrack {
    terrainHeight: (x: number) => number;
    pathHeight: (x: number) => number;
}
export type JourneySequence = ReturnType<typeof createSequence>;
export interface JourneyState extends Run {
    stage: HTMLElement | null;
    /** Of the stage, in CSS pixels, read when it changes: asked for in every image, the page would be laid out each time. */
    size: { width: number; height: number };
    dotnet: DotNetRef | null;
    scene: Scene | null;
    renderer: WebGPURenderer | null;
    pipeline: RenderPipeline | null;
    /** What the pipeline draws with; `finish` is the one of the effects tier (render-quality.ts). */
    composition: { finish: boolean; dispose: () => void } | null;
    camera: ReturnType<typeof createCamera> | null;
    level: JourneyLevel | null;
    clock: Timer | null;
    frame: number; // images drawn since the loop started
    resize: (() => void) | null;
    keyDown: ((event: KeyboardEvent) => void) | null;
    keyUp: ((event: KeyboardEvent) => void) | null;
    pointerDown: ((event: PointerEvent) => void) | null;
    pointerMove: ((event: PointerEvent) => void) | null;
    pointerUp: ((event: PointerEvent) => void) | null;
    visibility: (() => void) | null;
    pointerCancel: ((event: PointerEvent) => void) | null;
    blur: (() => void) | null;
    lastFrameTime: number;
    lastRenderCalls: number;
    lastRenderTriangles: number;
    lastDrawCalls: number;
    collectibles: ChunkPickup[];
    rider: Rider | null;
    chunks: Map<number, Object3D>;
    environment: ReturnType<typeof createEnvironment> | null;
    particles: ReturnType<typeof createParticles> | null;
    connection: HubConnection | null;
    remote: Map<string, RemoteRider>;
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
    inputOwner: InputOwner | null;
    touchInput: TouchInput | null;
    titleHold: TitleHold | null;
    levelReady: boolean;
    userPaused: boolean;
    playerName: string;
    charge: number;
    interpolation: RenderInterpolation;
    trailPool: ReturnType<typeof createTrailPool> | null;
    sfx: ReturnType<typeof createSfx> | null;
    paused: boolean;
    trailGeometry: BufferGeometry | null;
    trailMaterial: MeshBasicMaterial | null;
    /** Out of Flow: the one that the player wears, or the accent of the landscape. */
    trailColor: Color;
    landingPulse: Mesh<RingGeometry, MeshBasicMaterial> | null;
    pickupConfirmation: Mesh<RingGeometry, MeshBasicMaterial> | null;
    speedStreaks: Object3D[];
    assets: Awaited<ReturnType<typeof loadJourneyAssets>> | null;
    /** What the machine can do, as its images have shown it, and the effects that go with it. */
    performance: ReturnType<typeof createRenderQuality>;
    effects: ReturnType<typeof createEffects>;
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
    /** What happens in the runs: the progression, the sound, the effects and the HUD listen. */
    events: ReturnType<typeof createEventBus>;
    /** From the opening of the page to its end. */
    metaBridge: MetaBridge | null;
    featureMeshes: FeatureMeshes | null;
    chunkInstances: ChunkInstances | null;
    /** A new scene is on its way, piece by piece: nothing is drawn until its end. */
    building: Promise<void> | null;
    pipelineWarmup: PipelineWarmup | null;
    sequence: JourneySequence | null;
    memoryRelics: MemoryRelicPool | null;
    /** Ends the run: called by the loop, given by the page. */
    onRunOver: (() => void) | null;
    runSeed: number;
    weather: ReturnType<typeof createWeatherState> | null;
    weatherParticles: ReturnType<typeof createWeatherParticles> | null;
    wildlife: WildlifeSystem | null;
    photo: PhotoSession | null;
    vfx: FeedbackVfx | null;
    stormWall: { wall: Object3D; streaks: Object3D } | null;
    cameraFrame: CameraFrame | null;
    hud: Hud | null;
    settings: Settings;
    grade: GradeUniforms | null;
    ghostView: GhostView | null;
    /** Of the run under way, in Libre. */
    ghostTrace: GhostTrace | null;
    /** Out of sight, for the shaders of the ghost to be ready before it appears. */
    ghostWarm: Object3D[] | null;
}

export function createState(): JourneyState {
    const state: JourneyState = {
        ...freshRun(),
        stage: null,
        size: { width: 1, height: 1 },
        dotnet: null,
        scene: null,
        renderer: null,
        pipeline: null,
        composition: null,
        camera: null,
        level: null,
        clock: null,
        frame: 0,
        resize: null,
        keyDown: null,
        keyUp: null,
        pointerDown: null,
        pointerMove: null,
        pointerUp: null,
        visibility: null,
        pointerCancel: null,
        blur: null,
        lastFrameTime: 0,
        lastRenderCalls: 0,
        lastRenderTriangles: 0,
        lastDrawCalls: 0,
        collectibles: [],
        rider: null,
        chunks: new Map(),
        environment: null,
        particles: null,
        connection: null,
        remote: new Map(),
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
        touchInput: null,
        titleHold: null,
        levelReady: false,
        userPaused: false,
        playerName: 'Voyageur',
        charge: 0,
        interpolation: createInterpolation(),
        trailPool: null,
        sfx: null,
        paused: false,
        trailGeometry: null,
        trailMaterial: null,
        trailColor: new Color(),
        landingPulse: null,
        pickupConfirmation: null,
        speedStreaks: [],
        assets: null,
        performance: createRenderQuality(),
        effects: createEffects(),
        art: { noiseStrength: 0.18, detailStrength: 0.017, slopeInfluence: 0.09, sunIntensity: 2, fogDensity: 0.012 },
        debugVisible: false,
        track: null,
        mode: 'libre',
        events: createEventBus(),
        metaBridge: null,
        featureMeshes: null,
        chunkInstances: null,
        building: null,
        pipelineWarmup: null,
        sequence: null,
        memoryRelics: null,
        onRunOver: null,
        runSeed: 0,
        weather: null,
        weatherParticles: null,
        wildlife: null,
        photo: null,
        vfx: null,
        stormWall: null,
        cameraFrame: null,
        hud: null,
        settings: readSettings(null),
        grade: null,
        ghostView: null,
        ghostTrace: null,
        ghostWarm: null,
    };
    state.track = bindTrack(state);
    return state;
}
