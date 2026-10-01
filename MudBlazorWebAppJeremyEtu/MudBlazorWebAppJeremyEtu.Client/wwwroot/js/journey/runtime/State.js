// The single mutable runtime state shared by every Journey runtime module.
// Modules receive it explicitly; there is exactly one instance per page module
// (created by Pages/Journey.razor.js), and it survives dispose/initialize like before.
import { createCombo } from '../Combo.js?v=92942fdc';
import { createRenderQuality } from '../RenderQuality.js?v=5f9b35e5';
import { bindTrack } from './Track.js?v=af4155a8';

// World chunk width in world units (streamed ±2 chunks around the rider).
export const CHUNK_SIZE = 48;

export function createState() {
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
        lastLaunch: null, pumping: false, speedCapBonus: 0, lastLandingBoost: 0
    };
    state.track = bindTrack(state);
    return state;
}
