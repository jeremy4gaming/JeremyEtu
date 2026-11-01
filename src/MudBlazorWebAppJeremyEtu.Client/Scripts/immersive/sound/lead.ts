import { getChordProgression, noteFrequency } from '../util.ts';
import { required } from '../../shared/required.ts';
import { playLayeredTone, playNoise, playPluck, playTone } from './tones.ts';
import type { BarFrame, Groove } from './types.ts';

export function scheduleLead(bar: BarFrame) {
    const { profile, groove, barBeat, start, step } = bar;
    const isDrop = bar.sectionBeat >= 32;
    if (!leadPlays(groove, barBeat, isDrop)) {
        return;
    }

    const semitone = leadSemitone(bar, isDrop);
    const when = start + (barBeat % 2 === 0 ? step * 0.45 : step * 2.4 + groove.swing);
    playLayeredTone(
        noteFrequency(profile.bass, semitone),
        step * (isDrop ? 1.08 : 1.35),
        profile.waveform,
        groove.leadGain * (isDrop ? 1.18 : 1),
        when,
        {
            attack: 0.01,
            filterFrequency: groove.filter * (isDrop ? 1.7 : 1.25),
            filterEndFrequency: groove.filter * 0.85,
            spread: groove.spread,
            pan: barBeat % 4 === 0 ? -0.16 : 0.16,
        }
    );

    if (barBeat % 8 === 6 || profile.beat === 'sparkle' || (isDrop && barBeat % 4 === 1)) {
        playLeadOctave(bar);
    }
}

function leadPlays(groove: Groove, barBeat: number, isDrop: boolean) {
    return barBeat % 2 === 0 || (groove.density > 0.8 && barBeat % 4 === 3) || (isDrop && barBeat % 4 === 1);
}

function leadSemitone({ profile, barBeat, phrase }: BarFrame, isDrop: boolean) {
    const melodyOffset = phrase * 2 + (isDrop ? 1 : 0);
    const melodyIndex = (barBeat + melodyOffset) % profile.melody.length;
    return (
        required(profile.melody[melodyIndex], 'melody[melodyIndex]') +
        (phrase === 3 && barBeat > 8 ? 12 : 0) +
        (isDrop && barBeat > 7 ? 12 : 0)
    );
}

function playLeadOctave({ profile, groove, barBeat, phrase, start, step }: BarFrame) {
    const scaleNote = required(profile.scale[(barBeat + phrase) % profile.scale.length], 'scale[barBeat + phrase]');
    playTone(
        noteFrequency(profile.bass, scaleNote + 24),
        step * 0.95,
        'sine',
        groove.leadGain * 0.72,
        start + step * 2.2,
        {
            attack: 0.004,
            pan: 0.22,
        }
    );
}

export function scheduleArpeggio({ profile, groove, barBeat, phrase, sectionBeat, start, step }: BarFrame) {
    const isDrop = sectionBeat >= 32;
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (!isDrop && !isBuild && profile.beat !== 'sparkle' && profile.beat !== 'neon') {
        return;
    }

    const progression = getChordProgression(phrase);
    const transpose = required(progression[Math.floor(barBeat / 4) % progression.length], 'progression[bar]');
    const arpeggio = [0, 7, 12, 19, 24, 19, 12, 7];
    const hits = isDrop ? 4 : 2;
    for (let index = 0; index < hits; index += 1) {
        const note = required(arpeggio[(barBeat + index + phrase) % arpeggio.length], 'arpeggio[step]') + transpose;
        const pan = index % 2 === 0 ? -0.2 : 0.2;
        playPluck(
            noteFrequency(profile.bass, note),
            start + step * (0.35 + index * 0.75),
            groove.arpGain * (isDrop ? 1.18 : 0.82),
            profile.waveform,
            pan,
            groove.filter * (isDrop ? 1.9 : 1.35)
        );
    }
}

export function scheduleEarCandy({ profile, groove, barBeat, phrase, sectionBeat, start, step }: BarFrame) {
    if (barBeat === 15) {
        for (let index = 0; index < 4; index += 1) {
            const note = required(profile.scale[(index + phrase) % profile.scale.length], 'scale[index + phrase]') + 24;
            playTone(
                noteFrequency(profile.bass, note),
                step * 0.7,
                'sine',
                groove.leadGain * 0.42,
                start + step * (index * 0.72),
                { attack: 0.004, pan: index % 2 === 0 ? -0.22 : 0.22 }
            );
        }
    }

    if (sectionBeat >= 28 && sectionBeat < 32) {
        const riseIndex = sectionBeat - 28;
        playNoise(
            step * (1.6 + riseIndex * 0.35),
            0.012 + riseIndex * 0.004,
            start + step * 1.2,
            'highpass',
            2600 + riseIndex * 950
        );
        playTone(
            noteFrequency(profile.bass, 24 + riseIndex * 2),
            step * 0.75,
            'sine',
            groove.leadGain * 0.35,
            start + step * 2.4,
            { attack: 0.004, pan: riseIndex % 2 === 0 ? -0.2 : 0.2 }
        );
    }

    if ((profile.beat === 'drive' || profile.beat === 'neon') && barBeat % 8 === 3) {
        playNoise(step * 1.4, 0.014, start + step * 2.1, 'bandpass', 2400);
    }

    if (sectionBeat === 31 || sectionBeat === 63) {
        playNoise(step * 2.2, 0.026, start + step * 1.4, 'highpass', 5200);
    }
}
