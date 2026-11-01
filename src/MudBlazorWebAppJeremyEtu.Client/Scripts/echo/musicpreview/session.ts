import { getMusicScore, resolveScoreId } from '../MusicScores.ts';
import type { MusicScore } from '../MusicScores.ts';
import { normalizeSettings } from '../Settings.ts';
import type { Graph } from './graph.ts';
import type { BusName, Mood, PreviewTrack, Voice } from './types.ts';

// The mutable state of one preview: transport, audio graph, live voices and effect bookkeeping.
export type PreviewSession = {
    selected: PreviewTrack;
    mood: Mood;
    score: MusicScore;
    volumes: ReturnType<typeof normalizeSettings>;
    context: AudioContext | null;
    graph: Graph | null;
    timer: ReturnType<typeof setInterval> | null;
    pauseTimer: ReturnType<typeof setTimeout> | null;
    disposed: boolean;
    playing: boolean;
    paused: boolean;
    anchor: number;
    offset: number;
    nextStep: number;
    pending: Promise<boolean> | null;
    playGeneration: number;
    needsPad: boolean;
    failed: boolean;
    bed: Voice | null;
    bedKey: string;
    requested: number | null;
    committed: number;
    levels: number[];
    voices: Set<Voice>;
    retired: Set<Voice>;
    lastEffect: Map<string, number>;
    ladder: number;
    ladderAt: number;
    stingerAt: number;
    effectCount: number;
    contextFactory: (() => AudioContext) | undefined;
    onError: (error?: unknown) => void;
};

export function scoreOf(track: PreviewTrack, mood: string): MusicScore {
    const found = getMusicScore(resolveScoreId(track, mood));
    if (!found) throw new Error('Unknown music score.');
    return found;
}

export function createSession(
    track: PreviewTrack,
    settings: unknown,
    contextFactory: (() => AudioContext) | undefined,
    onError: (error?: unknown) => void
): PreviewSession {
    return {
        selected: track,
        mood: 'level',
        score: scoreOf(track, 'level'),
        volumes: normalizeSettings(settings),
        context: null,
        graph: null,
        timer: null,
        pauseTimer: null,
        disposed: false,
        playing: false,
        paused: false,
        anchor: 0,
        offset: 0,
        nextStep: 0,
        pending: null,
        playGeneration: 0,
        needsPad: true,
        failed: false,
        bed: null,
        bedKey: '',
        requested: null,
        committed: 0,
        levels: [1, 0, 0, 0],
        voices: new Set(),
        retired: new Set(),
        lastEffect: new Map(),
        ladder: 0,
        ladderAt: -10,
        stingerAt: -10,
        effectCount: 0,
        contextFactory,
        onError,
    };
}

export const seconds = (s: PreviewSession) =>
    s.offset + (s.playing && s.context ? Math.max(0, s.context.currentTime - s.anchor) : 0);

export function clearTimer(s: PreviewSession) {
    if (s.timer !== null) clearInterval(s.timer);
    s.timer = null;
}

export const audible = (s: PreviewSession, name: BusName) => s.volumes.master > 0 && s.volumes[name] > 0;

export const target = (s: PreviewSession) => (s.requested === null ? s.score.defaultIntensity : s.requested);
