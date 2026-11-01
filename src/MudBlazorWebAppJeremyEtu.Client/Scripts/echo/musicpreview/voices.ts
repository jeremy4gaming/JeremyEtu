import type { PreviewSession } from './session.ts';
import type { Voice } from './types.ts';

export const MAX_PREVIEW_VOICES = 56;
export const MAX_EFFECT_VOICES = 10;
const MAX_RETIRED = 64;

function disconnectAll(nodes: Iterable<AudioNode>) {
    for (const node of nodes) {
        try {
            node.disconnect();
        } catch {
            /* Already disconnected. */
        }
    }
}

const priorityOf = (voice: Voice) => voice.priority ?? 0;

export function releaseVoice(s: PreviewSession, voice: Voice) {
    s.voices.delete(voice);
    s.retired.delete(voice);
    voice.anchor.onended = null;
    disconnectAll(voice.nodes);
}

// Fades one voice out and lets the source end on its own, so a cut never clicks.
export function retire(s: PreviewSession, voice: Voice, fade = 0.04) {
    s.voices.delete(voice);
    if (!s.context) {
        releaseVoice(s, voice);
        return;
    }
    const now = s.context.currentTime;
    try {
        voice.out.gain.cancelScheduledValues(now);
        voice.out.gain.setTargetAtTime(0, now, Math.max(0.004, fade / 4));
    } catch {
        /* The voice already ended. */
    }
    for (const source of voice.sources) {
        try {
            source.stop(now + fade * 1.6 + 0.02);
        } catch {
            /* Already ended. */
        }
    }
    s.retired.add(voice);
    if (s.retired.size > MAX_RETIRED) {
        const oldest = s.retired.values().next().value;
        if (oldest) releaseVoice(s, oldest);
    }
}

export function silence(s: PreviewSession, fade = 0.05) {
    for (const voice of [...s.voices]) retire(s, voice, fade);
}

export function flushRetired(s: PreviewSession) {
    for (const voice of [...s.retired]) releaseVoice(s, voice);
}

// Effects are capped on their own: the oldest one makes way for a new one.
function retireOldestEffect(s: PreviewSession) {
    let count = 0;
    let oldest: Voice | null = null;
    for (const candidate of s.voices)
        if (candidate.kind === 'effect') {
            count++;
            oldest ??= candidate;
        }
    if (count >= MAX_EFFECT_VOICES && oldest) retire(s, oldest, 0.02);
}

// A full pool gives way to the lowest-priority voice, unless the newcomer ranks even lower
// (then the newcomer is dropped and returns false).
function makeRoom(s: PreviewSession, context: AudioContext, voice: Voice, priority: number): boolean {
    let victim: Voice | null = null;
    for (const candidate of s.voices) if (!victim || priorityOf(candidate) < priorityOf(victim)) victim = candidate;
    if (!victim) return true;
    if (priorityOf(victim) > priority) {
        for (const source of voice.sources) {
            try {
                source.stop(context.currentTime);
            } catch {
                /* Never started. */
            }
        }
        disconnectAll(voice.nodes);
        return false;
    }
    retire(s, victim, 0.02);
    return true;
}

export function register(s: PreviewSession, voice: Voice | null | undefined, priority = 1, kind = 'music') {
    if (!voice || s.disposed || !s.graph || !s.context) return;
    const context = s.context;
    voice.priority = priority;
    voice.kind = kind;
    if (kind === 'effect') retireOldestEffect(s);
    if (s.voices.size >= MAX_PREVIEW_VOICES && !makeRoom(s, context, voice, priority)) return;
    s.voices.add(voice);
    voice.anchor.onended = () => releaseVoice(s, voice);
}
