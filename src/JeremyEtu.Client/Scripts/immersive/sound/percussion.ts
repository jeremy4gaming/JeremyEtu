import { playNoise, playTone } from './tones.ts';
import type { Bus, Percussion } from './types.ts';

const PERCUSSION: Readonly<Record<Percussion, (bus: Bus, start: number) => void>> = {
    kick: (bus, start) => playKick(bus, start, { from: 120, to: 44, sweep: 0.12, gain: 0.09, release: 0.14 }),
    deepKick(bus, start) {
        playKick(bus, start, { from: 150, to: 38, sweep: 0.18, gain: 0.12, release: 0.22 });
        playNoise(bus, 0.025, 0.018, start, 'lowpass', 180);
    },
    snare: (bus, start) => playNoise(bus, 0.075, 0.034, start, 'bandpass', 1300),
    clap(bus, start) {
        playNoise(bus, 0.045, 0.022, start, 'bandpass', 1700);
        playNoise(bus, 0.055, 0.018, start + 0.018, 'bandpass', 1900);
    },
    hat: (bus, start) => playNoise(bus, 0.035, 0.018, start, 'highpass', 5200),
    openHat: (bus, start) => playNoise(bus, 0.11, 0.018, start, 'highpass', 4200),
    impact(bus, start) {
        playNoise(bus, 0.18, 0.036, start, 'lowpass', 520);
        playNoise(bus, 0.08, 0.024, start, 'bandpass', 2100);
        playTone(bus, 58, 0.22, 'sine', 0.06, start, { attack: 0.003, filterFrequency: 220 });
    },
};

export const playPercussion = (bus: Bus, kind: Percussion, start: number) => PERCUSSION[kind](bus, start);

interface KickShape {
    from: number;
    to: number;
    sweep: number;
    gain: number;
    release: number;
}

function playKick({ context, output }: Bus, start: number, { from, to, sweep, gain, release }: KickShape) {
    const oscillator = context.createOscillator();
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + sweep);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + release);
    oscillator.connect(envelope).connect(output);
    oscillator.start(start);
    oscillator.stop(start + release + 0.02);
}
