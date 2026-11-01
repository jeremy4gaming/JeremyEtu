import { ensureAudio, getAudioDestination } from './engine.ts';
import { playNoise, playTone } from './tones.ts';

interface KickShape {
    from: number;
    to: number;
    sweep: number;
    gain: number;
    release: number;
    stop: number;
}

const KICK: KickShape = { from: 120, to: 44, sweep: 0.12, gain: 0.09, release: 0.14, stop: 0.16 };
const DEEP_KICK: KickShape = { from: 150, to: 38, sweep: 0.18, gain: 0.12, release: 0.22, stop: 0.24 };

export function playPercussion(kind: string, when = 0) {
    const context = ensureAudio();
    const destination = getAudioDestination();
    if (!context || !destination) {
        return;
    }

    const start = when || context.currentTime;
    switch (kind) {
        case 'kick':
            playKick(context, destination, start, KICK);
            return;
        case 'deepKick':
            playKick(context, destination, start, DEEP_KICK);
            playNoise(0.025, 0.018, start, 'lowpass', 180);
            return;
        case 'hat':
            playNoise(0.035, 0.018, start, 'highpass', 5200);
            return;
        case 'openHat':
            playNoise(0.11, 0.018, start, 'highpass', 4200);
            return;
        case 'clap':
            playNoise(0.045, 0.022, start, 'bandpass', 1700);
            playNoise(0.055, 0.018, start + 0.018, 'bandpass', 1900);
            return;
        case 'impact':
            playNoise(0.18, 0.036, start, 'lowpass', 520);
            playNoise(0.08, 0.024, start, 'bandpass', 2100);
            playTone(58, 0.22, 'sine', 0.06, start, { attack: 0.003, filterFrequency: 220, filterType: 'lowpass' });
            return;
        default:
            playNoise(0.075, 0.034, start, 'bandpass', 1300);
    }
}

function playKick(context: AudioContext, destination: AudioNode, start: number, shape: KickShape) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(shape.from, start);
    oscillator.frequency.exponentialRampToValueAtTime(shape.to, start + shape.sweep);
    envelope.gain.setValueAtTime(shape.gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + shape.release);
    oscillator.connect(envelope);
    envelope.connect(destination);
    oscillator.start(start);
    oscillator.stop(start + shape.stop);
}
