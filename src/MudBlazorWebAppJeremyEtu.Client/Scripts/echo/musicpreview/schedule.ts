import { hash, harmonyAt, stepEvents } from '../MusicScores.ts';
import type { MusicScore, ScoreEvent } from '../MusicScores.ts';
import type { Kit, Voice, VoiceSink } from './types.ts';
import { required } from '../../shared/required.ts';

// Higher survives voice stealing: the pad and bass are the floor of the music, hats go first.
export const PRIORITY: Record<string, number> = {
    pad: 5,
    bass: 5,
    riser: 3,
    lead: 4,
    counter: 3,
    motif: 3,
    kick: 3,
    tom: 2,
    snare: 2,
    wood: 2,
    pluck: 2,
    hat: 1,
    shaker: 1,
    chime: 0,
};
export const DRUMS = new Set(['kick', 'snare', 'hat', 'shaker', 'wood', 'tom']);
// Ambient chimes: how likely a bar is to carry one (night air and the hall only).
const CHIME_ODDS: Record<string, number> = { night: 0.3, hall: 0.12 };

export const nearestPitch = (pc: number, target: number) => target + ((((pc - target) % 12) + 18) % 12) - 6;

// The instrument call for one scheduled event. Each part keeps its own routing and pitch rules.
function playEvent(
    kit: Kit,
    score: MusicScore,
    event: ScoreEvent,
    levels: number[],
    when: number,
    duration: number,
    velocity: number
): Voice | null {
    const part = event.part;
    if (part === 'pad') {
        const bright =
            0.2 +
            0.25 * required(levels[1], 'levels[1]') +
            0.25 * required(levels[2], 'levels[2]') +
            0.25 * required(levels[3], 'levels[3]');
        return kit.play('pad', {
            when,
            notes: event.notes,
            duration,
            velocity,
            attack: event.resumed ? 0.45 : 0.9,
            release: 1.3,
            bright,
        });
    }
    if (part === 'bass') return kit.play('bass', { when, midi: event.midi, duration: duration * 0.92, velocity });
    if (part === 'riser') return kit.play('riser', { when, duration, velocity });
    if (DRUMS.has(part)) {
        const midi = event.count && part === 'wood' ? (score.count?.accent ?? 0 - (event.accent ? 0 : 7)) : event.midi;
        return kit.play(part, { when, velocity, midi });
    }
    const name = required(score.instruments[part], 'score.instruments[part]');
    return kit.play(name, {
        when,
        midi: event.midi,
        duration: name === 'flute' ? duration * 0.97 : duration,
        velocity,
    });
}

// The ambient chime of a bar, placed somewhere inside the step's bar and pitched on the chord.
function scheduleChime(
    kit: Kit,
    score: MusicScore,
    step: number,
    at: number,
    clock: (base: number) => number,
    sink: VoiceSink
) {
    const odds = CHIME_ODDS[score.ambient];
    const local = step - score.introSteps;
    if (!(odds && local >= 0 && local % score.grid === 0)) return;
    const bar = Math.floor(local / score.grid);
    const pass = Math.floor(bar / score.bars);
    if (!(hash(bar, 99, pass) < odds * (score.ambientLevel ?? 1) * 1.4)) return;
    const harmony = harmonyAt(score, step);
    const tone = required(harmony.tones[Math.floor(hash(bar, 7, pass) * 4)], 'harmony.tones[index]');
    const midi = nearestPitch(tone, 88);
    const offset = hash(bar, 41, pass) * score.grid * score.stepSeconds * 0.8;
    const voice = kit.play('bell', { when: clock(at + offset), midi, duration: 1.4, velocity: 0.5 });
    if (voice) sink(voice, PRIORITY['chime'], 'music');
}

// Everything that starts on one transport step, as instrument calls. `sink` receives each
// new voice (the engine registers it for voice limiting and disposal).
export function scheduleStep(
    kit: Kit,
    score: MusicScore,
    step: number,
    at: number,
    levels: number[],
    { resume = false, sink, now, music = true }: { resume?: boolean; sink: VoiceSink; now: number; music?: boolean }
) {
    if (!music) return;
    const stepSeconds = score.stepSeconds;
    const clock = (base: number) => Math.max(now + 0.003, base);
    for (const event of stepEvents(score, step, { resume })) {
        const level = event.count ? 1 : (levels[event.layer] ?? 1);
        if (level < 0.035) continue;
        const velocity = event.vel * level * (score.mix?.[event.part] ?? 1);
        const voice = playEvent(
            kit,
            score,
            event,
            levels,
            clock(at + event.delay),
            (event.dur ?? 2) * stepSeconds,
            velocity
        );
        if (voice) sink(voice, PRIORITY[event.part] ?? 1, 'music');
    }
    scheduleChime(kit, score, step, at, clock, sink);
}
