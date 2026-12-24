import { required } from '../../shared/required.ts';
import { chordOf } from './harmony.ts';
import { noteFrequency, playNoise, playTone, playWideTone } from './tones.ts';
import type { BeatFrame, Groove } from './types.ts';

export function scheduleLead(frame: BeatFrame) {
    const { bus, profile, groove, barBeat, start, step } = frame;
    const isDrop = frame.sectionBeat >= 32;
    if (!leadPlays(groove, barBeat, isDrop)) {
        return;
    }

    const semitone = leadSemitone(frame, isDrop);
    const when = start + (barBeat % 2 === 0 ? step * 0.45 : step * 2.4 + groove.swing);
    playWideTone(
        bus,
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
        playLeadOctave(frame);
    }
}

function leadPlays(groove: Groove, barBeat: number, isDrop: boolean) {
    return barBeat % 2 === 0 || (groove.density > 0.8 && barBeat % 4 === 3) || (isDrop && barBeat % 4 === 1);
}

function leadSemitone({ profile, barBeat, phrase }: BeatFrame, isDrop: boolean) {
    const melodyOffset = phrase * 2 + (isDrop ? 1 : 0);
    const melodyIndex = (barBeat + melodyOffset) % profile.melody.length;
    return (
        required(profile.melody[melodyIndex], 'melody[melodyIndex]') +
        (phrase === 3 && barBeat > 8 ? 12 : 0) +
        (isDrop && barBeat > 7 ? 12 : 0)
    );
}

function playLeadOctave({ bus, profile, groove, barBeat, phrase, start, step }: BeatFrame) {
    const scaleNote = required(profile.scale[(barBeat + phrase) % profile.scale.length], 'scale[barBeat + phrase]');
    playTone(
        bus,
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

export function scheduleArpeggio(frame: BeatFrame) {
    const { bus, profile, groove, barBeat, phrase, sectionBeat, start, step } = frame;
    const isDrop = sectionBeat >= 32;
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (!isDrop && !isBuild && profile.beat !== 'sparkle' && profile.beat !== 'neon') {
        return;
    }

    const transpose = chordOf(frame);
    const cutoff = groove.filter * (isDrop ? 1.9 : 1.35);
    const arpeggio = [0, 7, 12, 19, 24, 19, 12, 7];
    const hits = isDrop ? 4 : 2;
    for (let index = 0; index < hits; index += 1) {
        const note = required(arpeggio[(barBeat + index + phrase) % arpeggio.length], 'arpeggio[step]') + transpose;
        playWideTone(
            bus,
            noteFrequency(profile.bass, note),
            0.11,
            profile.waveform,
            groove.arpGain * (isDrop ? 1.18 : 0.82),
            start + step * (0.35 + index * 0.75),
            {
                attack: 0.004,
                filterFrequency: cutoff,
                filterEndFrequency: cutoff * 0.38,
                q: 1.4,
                spread: 9,
                pan: index % 2 === 0 ? -0.2 : 0.2,
            }
        );
    }
}

export function scheduleEarCandy({ bus, profile, groove, barBeat, phrase, sectionBeat, start, step }: BeatFrame) {
    if (barBeat === 15) {
        for (let index = 0; index < 4; index += 1) {
            const note = required(profile.scale[(index + phrase) % profile.scale.length], 'scale[index + phrase]') + 24;
            playTone(
                bus,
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
            bus,
            step * (1.6 + riseIndex * 0.35),
            0.012 + riseIndex * 0.004,
            start + step * 1.2,
            'highpass',
            2600 + riseIndex * 950
        );
        playTone(
            bus,
            noteFrequency(profile.bass, 24 + riseIndex * 2),
            step * 0.75,
            'sine',
            groove.leadGain * 0.35,
            start + step * 2.4,
            { attack: 0.004, pan: riseIndex % 2 === 0 ? -0.2 : 0.2 }
        );
    }

    if ((profile.beat === 'drive' || profile.beat === 'neon') && barBeat % 8 === 3) {
        playNoise(bus, step * 1.4, 0.014, start + step * 2.1, 'bandpass', 2400);
    }

    if (sectionBeat === 31 || sectionBeat === 63) {
        playNoise(bus, step * 2.2, 0.026, start + step * 1.4, 'highpass', 5200);
    }
}
