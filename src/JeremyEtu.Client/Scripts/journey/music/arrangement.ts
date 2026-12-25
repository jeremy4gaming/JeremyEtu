// Who plays what on a step. The pads, the cello, the bass, the harp between the beats and the brush always play; the rest
// thins out during a transition.
import { required } from '../../shared/required.ts';
import type { Engine } from './engine.ts';
import type { StepNotes } from './score.ts';

interface Step {
    notes: StepNotes;
    at: number;
    /** The length of the step, in seconds. */
    pulse: number;
    /** 1 for the full score, 0 for its bed alone. */
    keep: number;
    /** From 0 to 1, with the speed. */
    drive: number;
    airborne: boolean;
}

/** The three high strings of Flow, from left to right. */
export const PAD_PANS = [-0.72, 0.08, 0.72] as const;

// Two sixteenths a step: through the chord, and back down at its top.
const PLUCKS = [
    [1, 2],
    [3, 4],
    [2, 3],
    [4, 3],
    [1, 2],
    [3, 4],
    [4, 3],
    [2, 1],
] as const;

export function playStep(e: Engine, step: Step) {
    playBed(e, step);
    if (step.keep > 0) playScore(e, step);
    playLayers(e, step);
    playFlow(e, step);
    playStorm(e, step);
}

function playBed({ voices }: Engine, { notes, at, pulse, drive, airborne }: Step) {
    const { play, percussion } = voices;
    const { beat, chord, bass, offbeat } = notes;
    if (beat === 0) {
        for (const [index, note] of chord.slice(2).entries())
            play({ timbre: 'strings', note, at, length: pulse * 7.2, volume: 0.014, pan: (index - 1) * 0.55 });
        play({ timbre: 'cello', note: chord[0], at, length: pulse * 5.5, volume: 0.018, pan: -0.4 });
    }
    if (beat % 2 === 0 || beat === 7) {
        const volume = beat % 4 === 0 ? 0.104 : 0.067;
        play({ timbre: 'bass', note: bass, at, length: pulse * 1.55, volume, pan: -0.25 });
    }
    if (beat % 2 === 1) {
        // An octave higher as long as the rider is in the air.
        const note = offbeat + (airborne ? 12 : 0);
        play({ timbre: 'harp', note, at, length: pulse * 0.64, volume: 0.058, pan: -0.38 });
    }
    if (beat % 4 === 2) percussion('brush', at, 0.043 + drive * 0.009);
}

/** The melody, its counterpoint and the rhythm. */
function playScore({ voices, cursor, mood, storm }: Engine, { notes, at, pulse, keep, drive }: Step) {
    const { play, percussion } = voices;
    const { beat, bar, chord, lead } = notes;
    const { theme } = cursor;
    if (lead !== null) {
        const volume = (0.053 + drive * 0.016) * keep * mood.lead * storm.lead;
        play({ timbre: theme.lead, note: lead, at, length: pulse * (beat % 2 ? 0.85 : 1.4), volume, pan: 0.2 });
    }
    if (beat % 4 === 3 && drive > 0.24) {
        const volume = (0.024 + drive * 0.012) * keep * mood.extras * storm.lead;
        play({ timbre: theme.counter, note: chord[3] + 12, at, length: pulse * 0.88, volume, pan: -0.35 });
    }
    if (beat % 4 === 0) percussion('timpani', at, (0.09 + drive * 0.025) * keep);
    if (beat % 2 === 1) percussion('shaker', at, (0.012 + drive * 0.006) * keep * mood.extras);
    // The horns close the phrase, unless another theme is on its way.
    if (keep === 1 && bar % 8 === 7 && beat === 6)
        for (const [index, note] of chord.slice(2).entries())
            play({
                timbre: 'horn',
                note: note + 12,
                at: at + index * 0.045,
                length: pulse * 2,
                volume: 0.025,
                pan: (index - 1) * 0.35,
            });
}

function playLayers({ voices, cursor, mood, storm }: Engine, { notes, at, pulse, keep }: Step) {
    const { play, percussion } = voices;
    const { arpeggio, descant, fill } = notes;
    const { theme, layers } = cursor;
    const harp = Math.max(layers.arpeggio, mood.arpeggio) * keep;
    const violin = layers.descant * keep;
    if (harp > 0 && arpeggio !== null) {
        play({ timbre: 'harp', note: arpeggio, at, length: pulse * 0.9, volume: 0.036 * harp, pan: 0.42 });
        if (layers.arpeggio > 0) percussion('shaker', at, 0.008 * layers.arpeggio * keep);
    }
    if (violin > 0 && descant !== null)
        play({ timbre: 'strings', note: descant, at, length: pulse * 3.6, volume: 0.026 * violin, pan: -0.5 });
    if (violin > 0 && fill !== null) {
        const volume = 0.028 * violin * mood.extras * storm.lead;
        play({ timbre: theme.counter, note: fill, at, length: pulse * 0.8, volume, pan: 0.62 });
    }
}

function playFlow({ voices, cursor, flow }: Engine, { notes, at, pulse, keep }: Step) {
    const { play, percussion, thump } = voices;
    const { beat, chord } = notes;
    const kit = cursor.layers.kit * keep;
    const pluck = cursor.layers.pluck * keep;
    const pad = cursor.layers.pad * keep;
    if (kit > 0) {
        percussion('hat', at, 0.02 * kit);
        percussion('hat', at + pulse / 2, 0.011 * kit);
        if (flow.level > 0 && !flow.gentle && (beat === 3 || beat === 6)) thump(at, 0.085 * kit, 116);
    }
    if (pluck > 0) {
        const [first, second] = required(PLUCKS[beat], 'PLUCKS');
        const length = pulse * 0.42;
        play({ timbre: 'pluck', note: chord[first] + 12, at, length, volume: 0.036 * pluck, pan: -0.28 });
        play({
            timbre: 'pluck',
            note: chord[second] + 12,
            at: at + pulse / 2,
            length,
            volume: 0.028 * pluck,
            pan: 0.28,
        });
    }
    if (pad > 0 && beat === 0)
        for (const [index, pan] of PAD_PANS.entries()) {
            const note = required(chord[index + 2], 'chord') + 12;
            play({ timbre: 'strings', note, at, length: pulse * 7.4, volume: 0.0145 * pad, pan });
        }
}

/** Never thinned by a transition: the threat does not wait for the music. */
function playStorm({ voices, cursor }: Engine, { notes, at, pulse }: Step) {
    const { play, thump } = voices;
    const { beat, chord } = notes;
    const { ostinato, heartbeat } = cursor.layers;
    if (ostinato > 0) {
        const accent = beat === 0 || beat === 3 || beat === 6;
        const volume = (accent ? 0.026 : 0.014) * ostinato;
        play({ timbre: 'cello', note: chord[0], at, length: pulse * 0.5, volume, pan: -0.12 });
    }
    if (heartbeat > 0 && beat % 4 === 0) {
        thump(at, 0.11 * heartbeat, 70);
        thump(at + pulse * 0.62, 0.07 * heartbeat, 62);
    }
}
