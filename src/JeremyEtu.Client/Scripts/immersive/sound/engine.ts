import { AudioEngine } from '../audio-engine.ts';
import type { AudioMix } from './types.ts';

export const audioEngine = new AudioEngine();
let mix: AudioMix | null = null;

export function requireMix(): AudioMix {
    if (!mix) {
        throw new Error('Audio mix is not bound.');
    }
    return mix;
}

// Seconds on the audio clock; NaN while no context exists (playTone then falls back to its own clock).
export function contextTime() {
    return audioEngine.context?.currentTime ?? NaN;
}

export function bindAudioMix(audio: AudioMix) {
    mix = audio;
}

export function prepareAudio(route: 'music' | 'sfx') {
    audioEngine.routingBus = route;
    return ensureAudio();
}

export function applyAudioMix() {
    audioEngine.applyMix(requireMix());
}

export async function closeAudio() {
    await audioEngine.close();
}

export function ensureAudio() {
    return audioEngine.ensure(requireMix());
}

export function getAudioDestination() {
    return audioEngine.destination();
}
