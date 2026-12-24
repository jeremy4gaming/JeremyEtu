import { getChordProgression, noteFrequency } from '../util.ts';
import { required } from '../../shared/required.ts';
import { playLayeredTone, playTone } from './tones.ts';
import type { BarFrame, Groove } from './types.ts';

export function scheduleBassLine({ profile, groove, barBeat, phrase, sectionBeat, start, step }: BarFrame) {
    const isDrop = sectionBeat >= 32;
    const progression = getChordProgression(phrase);
    const transpose = required(progression[Math.floor(barBeat / 4) % progression.length], 'progression[bar]');
    const pattern = isDrop
        ? [0, 0, 12, 7, 0, 5, 7, 12, 0, 0, 12, 7, 5, 0, 7, phrase % 2 === 0 ? 12 : 10]
        : [0, 0, 7, 0, 5, 0, 7, 10, 0, 12, 7, 5, 0, 5, 7, phrase % 2 === 0 ? 10 : 12];
    const note = required(pattern[barBeat % pattern.length], 'bass pattern[barBeat]');
    const octave = barBeat % 4 === 0 ? -12 : -5;
    const gain = groove.bassGain * (isDrop ? groove.dropLift : 1);
    playTone(noteFrequency(profile.bass, note + transpose + octave), step * (isDrop ? 1.9 : 2.4), 'sine', gain, start, {
        attack: 0.006,
        filterFrequency: isDrop ? 540 : 420,
        filterType: 'lowpass',
    });
    if (isDrop && barBeat % 2 === 0) {
        playTone(
            noteFrequency(profile.bass, note + transpose),
            step * 0.9,
            'sawtooth',
            gain * 0.34,
            start + step * 1.75,
            { attack: 0.004, filterFrequency: 760, filterEndFrequency: 360, filterType: 'lowpass' }
        );
    }
    if (barBeat % 4 === 3 && groove.density > 0.7) {
        const passingNote = required(pattern[(barBeat + 1) % pattern.length], 'bass pattern[barBeat + 1]');
        playTone(
            noteFrequency(profile.bass, passingNote + transpose - 5),
            step * 0.9,
            'triangle',
            groove.bassGain * 0.52,
            start + step * 2.85,
            { attack: 0.006, filterFrequency: 720, filterType: 'lowpass' }
        );
    }
}

export function scheduleHarmony({ profile, groove, barBeat, phrase, sectionBeat, start, step }: BarFrame) {
    if (barBeat % 4 !== 0) {
        if (sectionBeat >= 32 && barBeat % 4 === 2) {
            const progression = getChordProgression(phrase);
            const transpose =
                required(progression[Math.floor(barBeat / 4) % progression.length], 'progression[bar]') + 12;
            playSidechainChord(profile.bass, profile.chord, transpose, start, step, groove, profile.waveform);
        }
        return;
    }

    const progression = getChordProgression(phrase);
    const inversion =
        required(progression[Math.floor(barBeat / 4) % progression.length], 'progression[bar]') +
        (phrase % 2 === 0 ? 12 : 7);
    profile.chord.forEach((note, index) => {
        const pan = index === 0 ? -0.18 : index === 1 ? 0.12 : 0.22;
        playLayeredTone(
            noteFrequency(profile.bass, note + inversion),
            step * 3.4,
            'triangle',
            groove.chordGain,
            start + index * 0.018,
            {
                attack: 0.03,
                filterFrequency: groove.filter,
                filterEndFrequency: groove.filter * 0.55,
                spread: groove.spread,
                pan,
            }
        );
    });
}

function playSidechainChord(
    root: number,
    chord: number[],
    transpose: number,
    start: number,
    step: number,
    groove: Groove,
    waveform = 'sawtooth'
) {
    chord.forEach((note, index) => {
        const pan = required([-0.24, 0.08, 0.28][index % 3], 'sidechain pan[index]');
        const duck = index === 0 ? 0.18 : 0.12;
        playLayeredTone(
            noteFrequency(root, note + transpose),
            step * 1.15,
            waveform,
            groove.chordGain * 1.35,
            start + step * 0.72 + index * 0.01,
            {
                attack: 0.012,
                filterFrequency: groove.filter * 1.4,
                filterEndFrequency: groove.filter * 0.72,
                q: 0.9,
                spread: groove.spread + 4,
                pan,
            }
        );
        playLayeredTone(
            noteFrequency(root, note + transpose),
            step * 0.9,
            'triangle',
            groove.chordGain * 0.62,
            start + step * 2.55 + duck,
            {
                attack: 0.015,
                filterFrequency: groove.filter,
                filterEndFrequency: groove.filter * 0.52,
                spread: groove.spread,
                pan: -pan * 0.7,
            }
        );
    });
}
