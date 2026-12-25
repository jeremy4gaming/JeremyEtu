import type { HubConnection } from '@microsoft/signalr';
import type { Object3D } from 'three/webgpu';
import { createRenderQuality } from '../shared/render-quality.ts';
import type { RenderQuality } from '../shared/render-quality.ts';
import type { Backdrop } from './backdrop.ts';
import { createClock } from './clock.ts';
import type { RunClock } from './clock.ts';
import { DEFAULT_CUBE_COLOR } from './config.ts';
import type { LevelData } from './course.ts';
import type { Economy } from './economy.ts';
import { createPhysics } from './gameplay.ts';
import type { Course, Physics } from './gameplay.ts';
import type { Stage, StageObject } from './meshes/stage.ts';
import { poseOf } from './motion.ts';
import type { Look, Pose } from './motion.ts';
import type { SongPlayer } from './music/player.ts';
import type { Song } from './music/song.ts';
import type { RemotePlayers } from './presence.ts';
import type { Records } from './records.ts';
import type { RobotRunner } from './robots.ts';
import type { Picture } from './scene.ts';
import { parseGameSettings } from './storage.ts';
import type { GameSettings } from './storage.ts';
import type { Theme } from './themes.ts';

export type LevelCatalogEntry = Pick<LevelData, 'id' | 'name' | 'difficulty'>;

/** The course on screen. */
export interface OpenLevel {
    id: string;
    name: string;
    theme: Theme;
    song: Song;
    course: Course<StageObject>;
    stage: Stage;
    backdrop: Backdrop;
}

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
        picture: Picture | null;
        /** Null: the camera goes to the runner at once. */
        look: Look | null;
        recordFlag: Object3D | null;
        /** What the machine can draw, as its images have shown it. */
        rendering: RenderQuality;
        /** The time of the last image, and the density of the display that it was drawn for. */
        drawnAt: number;
        density: number;
    };
    level: {
        open: OpenLevel | null;
        /** Course being downloaded; true once it is on screen. */
        opening: Promise<boolean> | null;
        /** The player pressed Play before the end of the download. */
        startWhenOpen: boolean;
        catalog: LevelCatalogEntry[];
        leaderboard: unknown[];
        presence: Record<string, number>;
    };
    race: {
        phase: 'lobby' | 'running' | 'paused' | 'crashed' | 'finished';
        attempts: number;
        progress: number;
        /** performance.now() of the last crash: a button still held must not retry by itself. */
        crashedAt: number;
        clock: RunClock;
        physics: Physics;
        /** The steps at which the button goes down, then up, in turn: all it takes, with the course, to play it again. */
        button: number[];
        /** How many of them have been played. */
        moved: number;
        /** The player before and after the last step: the screen shows what lies between the two. */
        before: Pose;
        now: Pose;
        /** A pad or a ring has sent the cube up, and it has not landed yet. */
        thrown: boolean;
        /** The finger that holds the button. */
        pointerId: number | null;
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
    /** `time`: seconds since the first beat; it goes on when the player is out. */
    robots: { runners: RobotRunner[]; time: number; entered: boolean };
    records: Records;
    /** Empty until the player chooses one. */
    playerName: string;
    /** The song of the course; null without any sound. */
    song: SongPlayer | null;
    settings: GameSettings;
    economy: Economy;
}

/** A run that has not started. */
export function createRun() {
    const physics = createPhysics();
    const start = poseOf(physics, 0);
    return { physics, button: [], moved: 0, before: start, now: start, thrown: false };
}

export function createImmersiveState(): ImmersiveState {
    return {
        bridge: { dotNet: null, lifecycleVersion: 0, sent: '' },
        leaving: new AbortController(),
        view: {
            container: null,
            picture: null,
            look: null,
            recordFlag: null,
            rendering: createRenderQuality(),
            drawnAt: 0,
            density: 1,
        },
        level: {
            open: null,
            opening: null,
            startWhenOpen: false,
            catalog: [],
            leaderboard: [],
            presence: {},
        },
        race: {
            phase: 'lobby',
            attempts: 0,
            progress: 0,
            crashedAt: 0,
            clock: createClock(120),
            ...createRun(),
            pointerId: null,
            sync: { lastProgress: -1, lastSyncAt: 0 },
        },
        notice: null,
        presence: {
            connection: null,
            color: DEFAULT_CUBE_COLOR,
            lastBroadcastAt: 0,
            broadcastIntervalMs: 80,
            remotePlayers: new Map(),
        },
        robots: { runners: [], time: 0, entered: false },
        records: {},
        playerName: '',
        song: null,
        settings: parseGameSettings(null),
        economy: {
            bigCoinsByLevel: {},
            ownedColors: new Set([DEFAULT_CUBE_COLOR]),
            totalBigCoins: 0,
        },
    };
}
