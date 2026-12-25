import type { HubConnection } from '@microsoft/signalr';
import type { DirectionalLight, Object3D, OrthographicCamera, Scene, Timer, WebGPURenderer } from 'three/webgpu';
import type { Economy } from './economy.ts';
import { createClock } from './clock.ts';
import type { RunClock } from './clock.ts';
import type { LevelData, LevelObjectData } from './course.ts';
import { createPhysics } from './gameplay.ts';
import type { Physics, RaceObject } from './gameplay.ts';
import { createJumpInput } from './input.ts';
import type { JumpInput } from './input.ts';
import type { RemotePlayers } from './presence.ts';
import type { createParticles } from './effects.ts';
import type { PlayerRig } from './scene.ts';
import type { Backdrop } from './backdrop.ts';
import type { RaceState } from './race-phase.ts';
import type { RobotRunner } from './robots.ts';
import type { Records } from './records.ts';
import type { MusicCursor } from './sound.ts';
import { parseGameSettings } from './storage.ts';
import type { GameSettings } from './storage.ts';
import { createRenderQuality } from '../shared/render-quality.ts';
import type { RenderQuality } from '../shared/render-quality.ts';
import { DEFAULT_CUBE_COLOR } from './config.ts';

/** An object of the course and its mesh. */
export interface LevelObject extends RaceObject {
    data: LevelObjectData;
    mesh: Object3D;
}

export type LevelCatalogEntry = Pick<LevelData, 'id' | 'name' | 'difficulty'>;

export interface DotNetRef {
    invokeMethodAsync: (method: string, ...args: unknown[]) => Promise<unknown>;
}

interface ImmersiveState {
    /** `sent`: the last message to the page. */
    bridge: { dotNet: DotNetRef | null; lifecycleVersion: number; sent: string };
    /** Aborted when the page is left: the listeners go with it. */
    leaving: AbortController;
    view: {
        container: HTMLElement | null;
        scene: Scene | null;
        camera: OrthographicCamera | null;
        renderer: WebGPURenderer | null;
        timer: Timer | null;
        sun: DirectionalLight | null;
        backdrop: Backdrop | null;
        recordFlag: Object3D | null;
        /** Point of the run at the centre of the screen; null = jump there at the next image. */
        look: { x: number; y: number } | null;
        player: PlayerRig | null;
        particles: ReturnType<typeof createParticles> | null;
        /** What the machine can draw, as its images have shown it. */
        rendering: RenderQuality;
        /** The time of the last image, and the density of the display that it was drawn for. */
        drawnAt: number;
        density: number;
    };
    level: {
        current: LevelData | null;
        id: string | null;
        /** Course being downloaded; true once it is on screen. */
        opening: Promise<boolean> | null;
        /** The player pressed Play before the end of the download. */
        startWhenOpen: boolean;
        catalog: LevelCatalogEntry[];
        leaderboard: unknown[];
        meshes: Object3D[];
        objects: LevelObject[];
        finishGate: Object3D | null;
        presence: Record<string, number>;
    };
    race: RaceState & {
        attempts: number;
        progress: number;
        /** performance.now() of the last crash: a held jump must not retry by itself. */
        crashedAt: number;
        rotationZ: number;
        physics: Physics;
        clock: RunClock;
        /** Pose before the last step. */
        before: { x: number; y: number; rotation: number };
        /** Steps at which the cube jumped: with the course, all it takes to play the run again. */
        jumps: number[];
        input: JumpInput;
        activePointerId: number | null;
        sync: { lastProgress: number; lastSyncAt: number };
    };
    /** Why something of the game is missing; the page writes the sentence. */
    notice: 'course' | 'multiplayer' | null;
    presence: {
        connection: HubConnection | null;
        color: string;
        lastBroadcastAt: number;
        broadcastIntervalMs: number;
        remotePlayers: RemotePlayers;
    };
    robots: { runners: RobotRunner[]; clock: number; entered: boolean };
    records: Records;
    /** Empty until the player chooses one. */
    playerName: string;
    /** `levelId`: the course that it plays for. */
    music: MusicCursor & { timer: number; levelId: string | null };
    settings: GameSettings;
    economy: Economy;
}

export function createImmersiveState(): ImmersiveState {
    return {
        bridge: {
            dotNet: null,
            lifecycleVersion: 0,
            sent: '',
        },
        leaving: new AbortController(),
        view: {
            container: null,
            scene: null,
            camera: null,
            renderer: null,
            timer: null,
            sun: null,
            backdrop: null,
            recordFlag: null,
            look: null,
            player: null,
            particles: null,
            rendering: createRenderQuality(),
            drawnAt: 0,
            density: 1,
        },
        level: {
            current: null,
            id: null,
            opening: null,
            startWhenOpen: false,
            catalog: [],
            leaderboard: [],
            meshes: [],
            objects: [],
            finishGate: null,
            presence: {},
        },
        race: {
            phase: 'lobby',
            attempts: 0,
            progress: 0,
            crashedAt: 0,
            rotationZ: 0,
            physics: createPhysics(),
            clock: createClock(),
            before: { x: 0, y: 0, rotation: 0 },
            jumps: [],
            input: createJumpInput(),
            activePointerId: null,
            sync: {
                lastProgress: -1,
                lastSyncAt: 0,
            },
        },
        notice: null,
        presence: {
            connection: null,
            color: '#22d3ee',
            lastBroadcastAt: 0,
            broadcastIntervalMs: 80,
            remotePlayers: new Map(),
        },
        robots: { runners: [], clock: 0, entered: false },
        records: {},
        playerName: '',
        music: { timer: 0, levelId: null, beat: 0, nextBeatTime: 0 },
        settings: parseGameSettings(null),
        economy: {
            bigCoinsByLevel: {},
            ownedColors: new Set([DEFAULT_CUBE_COLOR]),
            totalBigCoins: 0,
        },
    };
}
