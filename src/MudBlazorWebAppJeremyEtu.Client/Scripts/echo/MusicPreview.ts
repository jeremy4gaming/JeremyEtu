import { beatPosition } from './BeatClock.ts';
import { getExperience, getMusicalExperience } from './Catalog.ts';
import { required } from '../shared/required.ts';
import { normalizeSettings } from './Settings.ts';
import { applyVolumes } from './musicpreview/graph.ts';
import { playEffect } from './musicpreview/effects.ts';
import { stinger } from './musicpreview/stingers.ts';
import { createSession, seconds } from './musicpreview/session.ts';
import { begin, dispose, pause, reselect, seek, snapLevels, stop } from './musicpreview/transport.ts';
import type { PreviewTrack } from './musicpreview/types.ts';

export type {
    PreviewTrack,
    Mood,
    Voice,
    PlayOptions,
    SfxOptions,
    Kit,
    BusName,
    VoiceSink,
    Stinger,
} from './musicpreview/types.ts';
export type { Graph } from './musicpreview/graph.ts';
export { MAX_PREVIEW_VOICES } from './musicpreview/voices.ts';
export { STINGER_NAMES } from './musicpreview/stingers.ts';

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function previewNotes(track: { melody?: readonly number[]; roots?: readonly number[] }, step: number) {
    const fallback = getMusicalExperience('jardins');
    const melody = track.melody ?? fallback.melody;
    const roots = track.roots ?? fallback.roots;
    const index = Math.max(0, Math.trunc(step));
    return {
        lead: required(melody[index % melody.length], 'melody[step]'),
        root: required(roots[Math.floor(index / 8) % roots.length], 'roots[step]'),
        chord: index % 8 === 0,
        bass: index % 2 === 0,
        kick: index % 4 === 0,
    };
}

export function createMusicPreview({
    track = getExperience('jardins'),
    settings,
    contextFactory,
    onError = () => {},
}: {
    track?: PreviewTrack;
    settings?: unknown;
    contextFactory?: () => AudioContext;
    onError?: (error?: unknown) => void;
} = {}) {
    const s = createSession(track, settings, contextFactory, onError);
    return {
        play() {
            if (s.playing) return Promise.resolve(true);
            if (s.pending) return s.pending;
            const generation = ++s.playGeneration;
            const request = begin(s, generation).finally(() => {
                if (s.pending === request) s.pending = null;
            });
            s.pending = request;
            return s.pending;
        },
        pause: () => pause(s),
        stop: () => stop(s),
        position: () => beatPosition(seconds(s), s.score.bpm),
        setTrack(next: PreviewTrack) {
            if (next.id === s.selected.id) return;
            s.selected = next;
            reselect(s);
        },
        // 'gallery' plays the quiet music box; 'level' (the default) plays the track's own composition.
        setMood(next: string) {
            if ((next !== 'gallery' && next !== 'level') || next === s.mood) return;
            s.mood = next;
            reselect(s);
        },
        // 0..1. Layers fade in as it rises (pad+bass → plucks → drums → lead), committed on the beat.
        setIntensity(value: number) {
            s.requested = clamp01(value);
            if (!s.playing) snapLevels(s);
        },
        stinger: (name: string) => stinger(s, name),
        setVolumes(next: unknown) {
            s.volumes = normalizeSettings(next);
            applyVolumes(s);
        },
        // A melodic effect lands on the next grid step when that is close; every effect is pitched from the current chord.
        effect: (kind: string, options?: { melodic?: boolean }) => playEffect(s, kind, options),
        // Jump the transport to a position (a checkpoint) without restarting the phrase from zero.
        seek: (next: number) => seek(s, next),
        time: () => seconds(s),
        snapshot: () => ({
            playing: s.playing,
            paused: s.paused,
            disposed: s.disposed,
            voices: s.voices.size,
            state: s.context?.state ?? 'uninitialized',
            track: s.selected.id,
            mood: s.mood,
            score: s.score.id,
            intensity: s.committed,
            layers: s.levels.map((value) => Math.round(value * 1000) / 1000),
            effects: s.effectCount,
            position: beatPosition(seconds(s), s.score.bpm),
        }),
        dispose: () => dispose(s),
    };
}
