import { nearestPitch } from './schedule.ts';
import { currentHarmony } from './effects.ts';
import { audible, seconds } from './session.ts';
import type { PreviewSession } from './session.ts';
import type { Graph } from './graph.ts';
import type { Stinger } from './types.ts';
import { register } from './voices.ts';
import { required } from '../../shared/required.ts';

// Stingers: short figures on the current chord. Each entry is [instrument, pitch, delay in
// seconds, velocity, duration]; pitches are `r` root, `t` third, `f` fifth plus an octave offset.
const STINGERS: Record<string, Stinger> = {
    checkpoint: {
        notes: [
            ['bell', 'r', 12, 0, 0.5, 1.2],
            ['bell', 'f', 12, 0.14, 0.42, 1.2],
            ['bell', 'r', 24, 0.28, 0.4, 1.4],
            ['marimba', 'r', 0, 0, 0.45, 0.5],
        ],
    },
    memory: {
        notes: [
            ['bell', 'r', 12, 0, 0.5, 1.6],
            ['bell', 't', 12, 0.1, 0.45, 1.6],
            ['bell', 'f', 12, 0.2, 0.45, 1.6],
            ['bell', 'r', 24, 0.32, 0.5, 2],
            ['kalimba', 'f', 24, 0.42, 0.35, 1.2],
        ],
        pad: { delay: 0, duration: 3, velocity: 0.45 },
    },
    'boss-start': {
        notes: [
            ['tom', 'r', -24, 0, 0.9, 1],
            ['tom', 'r', -24, 0.52, 0.8, 1],
            ['tom', 'f', -24, 1.04, 0.7, 1],
            ['bass', 'r', -24, 0, 0.8, 2.4],
        ],
        pad: { delay: 0, duration: 4, velocity: 0.5, fifth: true, attack: 1.4 },
        riser: 1.6,
    },
    'boss-defeated': {
        notes: [
            ['bell', 'r', 12, 0, 0.5, 1.4],
            ['bell', 'f', 12, 0.11, 0.5, 1.4],
            ['bell', 'r', 24, 0.22, 0.5, 1.6],
            ['bell', 'f', 24, 0.33, 0.5, 1.8],
            ['bell', 'r', 36, 0.44, 0.42, 2.2],
            ['tom', 'r', -12, 0, 0.7, 1],
            ['flute', 'r', 12, 0.5, 0.55, 1.8],
        ],
        pad: { delay: 0.05, duration: 4, velocity: 0.5, major: true },
    },
    finish: {
        notes: [
            ['bell', 'r', 12, 0, 0.5, 2],
            ['bell', 'f', 12, 0.18, 0.45, 2],
            ['bell', 'r', 24, 0.36, 0.45, 2.4],
            ['kalimba', 'f', 24, 0.54, 0.4, 1.6],
            ['flute', 'r', 12, 0.7, 0.55, 2.8],
            ['bass', 'r', -24, 0, 0.7, 3],
        ],
        pad: { delay: 0, duration: 5.5, velocity: 0.5, major: true },
    },
    respawn: {
        notes: [
            ['marimba', 'f', 12, 0, 0.45, 0.4],
            ['marimba', 'r', 12, 0.17, 0.4, 0.5],
            ['bell', 'r', 0, 0.2, 0.25, 1.2],
        ],
        riser: 0.7,
    },
};
export const STINGER_NAMES = Object.freeze(Object.keys(STINGERS));

function stingerPad(
    s: PreviewSession,
    graph: Graph,
    pad: NonNullable<Stinger['pad']>,
    start: number,
    harmony: { root: number; intervals: number[] }
) {
    const tonic = nearestPitch(harmony.root, 55);
    const triad = pad.fifth
        ? [tonic, tonic + 7, tonic + 12, tonic + 19]
        : [
              tonic,
              tonic + (pad.major ? 4 : required(harmony.intervals[1], 'harmony.intervals[1]')),
              tonic + 7,
              tonic + 12,
          ];
    register(
        s,
        graph.kit.play('pad', {
            when: start + pad.delay,
            notes: triad,
            duration: pad.duration,
            velocity: pad.velocity,
            attack: pad.attack ?? 0.5,
            release: 1.6,
            bright: 0.6,
        }),
        4,
        'music'
    );
}

// A figure on the current chord, started on the next step of the grid (never more than ~0.3 s away).
export function stinger(s: PreviewSession, name: string): boolean {
    const spec = STINGERS[name];
    if (!spec || !s.playing || s.disposed || !s.graph || s.context?.state !== 'running' || !audible(s, 'music'))
        return false;
    const now = s.context.currentTime;
    if (now - s.stingerAt < 0.3) return false;
    s.stingerAt = now;
    const clock = seconds(s);
    const wait = Math.ceil(clock / s.score.stepSeconds - 0.000001) * s.score.stepSeconds - clock;
    const start = now + Math.max(0.01, wait < 0.3 ? wait : 0);
    const { harmony, root, third, fifth } = currentHarmony(s);
    const pitch: Record<string, number> = { r: root, t: third, f: fifth };
    const graph = s.graph;
    for (const [instrument, degree, octave, delay, velocity, duration] of spec.notes) {
        register(
            s,
            graph.kit.play(instrument, {
                when: start + delay,
                midi: required(pitch[degree], 'pitch[degree]') + octave,
                duration,
                velocity,
            }),
            4,
            'music'
        );
    }
    if (spec.pad) stingerPad(s, graph, spec.pad, start, harmony);
    if (spec.riser)
        register(s, graph.kit.play('riser', { when: start, duration: spec.riser, velocity: 0.5 }), 3, 'music');
    return true;
}
