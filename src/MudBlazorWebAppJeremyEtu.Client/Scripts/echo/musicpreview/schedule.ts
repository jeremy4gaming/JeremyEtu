import { hash, harmonyAt, stepEvents } from '../MusicScores.ts';
import type { MusicScore, ScoreEvent } from '../MusicScores.ts';
import type { Kit, Voice, VoiceSink } from './types.ts';
import { required } from '../../shared/required.ts';

// Higher survives voice stealing: the pad, the bass and the melody are the floor of the
// music, hats and the octave doubling go first.
const PRIORITY: Record<string, number> = {
    pad: 5,
    bass: 5,
    lead: 5,
    motif: 4,
    kick: 4,
    snare: 3,
    riser: 3,
    counter: 3,
    tom: 2,
    clap: 2,
    crash: 2,
    wood: 2,
    pluck: 2,
    comp: 2,
    rim: 1,
    hat: 1,
    openHat: 1,
    shaker: 1,
    shine: 1,
    chime: 0,
};
const DRUMS = new Set(['kick', 'snare', 'clap', 'rim', 'hat', 'openHat', 'shaker', 'wood', 'tom', 'crash']);
// The instrument of a part when the score does not name one.
const DEFAULT_INSTRUMENT: Record<string, string> = { comp: 'keys', shine: 'bell' };
// Parts that sit on the counter strip (left, further back) rather than on their instrument's own.
const BEHIND = new Set(['counter', 'shine']);
// Ambient chimes: how likely a bar is to carry one (night air and the hall only).
const CHIME_ODDS: Record<string, number> = { night: 0.3, hall: 0.12 };

export const nearestPitch = (pc: number, target: number) => target + ((((pc - target) % 12) + 18) % 12) - 6;

type Shot = { when: number; duration: number; velocity: number };

function playPad(kit: Kit, score: MusicScore, event: ScoreEvent, levels: number[], shot: Shot): Voice | null {
    const bright =
        0.2 +
        0.25 * required(levels[1], 'levels[1]') +
        0.25 * required(levels[2], 'levels[2]') +
        0.25 * required(levels[3], 'levels[3]');
    return kit.play('pad', {
        when: shot.when,
        notes: event.notes,
        duration: shot.duration,
        velocity: shot.velocity,
        attack: event.resumed ? 0.45 : 0.9,
        release: 1.3,
        bright,
        tone: score.instruments['pad'],
    });
}

function playBass(kit: Kit, score: MusicScore, event: ScoreEvent, shot: Shot): Voice | null {
    return kit.play('bass', {
        when: shot.when,
        midi: event.midi,
        duration: shot.duration * 0.92,
        velocity: shot.velocity,
        tone: score.instruments['bass'],
    });
}

function playDrum(kit: Kit, score: MusicScore, event: ScoreEvent, shot: Shot): Voice | null {
    const part = event.part;
    const midi = event.count && part === 'wood' ? (score.count?.accent ?? 84) - (event.accent ? 0 : 7) : event.midi;
    return kit.play(part, { when: shot.when, velocity: shot.velocity, midi });
}

function playMelodic(kit: Kit, score: MusicScore, event: ScoreEvent, shot: Shot): (Voice | null)[] {
    const part = event.part;
    const name = required(score.instruments[part] ?? DEFAULT_INSTRUMENT[part], `score.instruments[${part}]`);
    const destination = BEHIND.has(part) ? kit.strips['counter'] : undefined;
    const sustained = name === 'flute' || name === 'reed' || name === 'synth';
    const notes = part === 'comp' ? (event.notes ?? []) : [event.midi];
    return notes.map((midi, index) =>
        kit.play(name, {
            when: shot.when + index * 0.006,
            midi,
            duration: sustained ? shot.duration * 0.97 : shot.duration,
            velocity: shot.velocity,
            destination,
        })
    );
}

// The instrument calls for one scheduled event (a chord stab is one voice per note). Each
// part keeps its own routing and pitch rules.
function playEvent(kit: Kit, score: MusicScore, event: ScoreEvent, levels: number[], shot: Shot): (Voice | null)[] {
    const part = event.part;
    if (part === 'pad') return [playPad(kit, score, event, levels, shot)];
    if (part === 'bass') return [playBass(kit, score, event, shot)];
    if (part === 'riser')
        return [kit.play('riser', { when: shot.when, duration: shot.duration, velocity: shot.velocity })];
    if (DRUMS.has(part)) return [playDrum(kit, score, event, shot)];
    return playMelodic(kit, score, event, shot);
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
        const shot = { when: clock(at + event.delay), duration: (event.dur ?? 2) * stepSeconds, velocity };
        for (const voice of playEvent(kit, score, event, levels, shot))
            if (voice) sink(voice, PRIORITY[event.part] ?? 1, 'music');
    }
    scheduleChime(kit, score, step, at, clock, sink);
}
