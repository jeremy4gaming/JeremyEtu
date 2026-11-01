import { noteFrequency } from '../util.ts';
import { audioEngine, contextTime } from './engine.ts';
import { playNoise, playTone } from './tones.ts';
import type { AudioProfile } from './types.ts';

export function playSfx(kind: string, profile: AudioProfile) {
    audioEngine.routingBus = 'sfx';
    const root = profile.bass;
    switch (kind) {
        case 'start':
            playTone(noteFrequency(root, 12), 0.12, profile.waveform, 0.1);
            playTone(noteFrequency(root, 19), 0.18, profile.waveform, 0.08, contextTime() + 0.08);
            break;
        case 'jump':
            playTone(noteFrequency(root, 12), 0.11, 'triangle', 0.08);
            playTone(noteFrequency(root, 19), 0.09, 'sine', 0.05, contextTime() + 0.04);
            break;
        case 'pad':
            playTone(noteFrequency(root, 7), 0.16, 'square', 0.09);
            playTone(noteFrequency(root, 19), 0.22, 'sine', 0.07, contextTime() + 0.05);
            break;
        case 'ring':
            playTone(noteFrequency(root, 16), 0.08, 'sine', 0.09);
            playTone(noteFrequency(root, 24), 0.14, 'sine', 0.06, contextTime() + 0.06);
            break;
        case 'coin':
            playTone(noteFrequency(root, 24), 0.07, 'triangle', 0.08);
            playTone(noteFrequency(root, 28), 0.11, 'triangle', 0.05, contextTime() + 0.05);
            break;
        case 'bigCoin':
            playTone(noteFrequency(root, 19), 0.1, 'triangle', 0.1);
            playTone(noteFrequency(root, 24), 0.14, 'sine', 0.08, contextTime() + 0.05);
            playTone(noteFrequency(root, 31), 0.18, 'triangle', 0.06, contextTime() + 0.11);
            break;
        case 'portal':
            playTone(noteFrequency(root, 5), 0.2, 'sawtooth', 0.07);
            playTone(noteFrequency(root, 17), 0.18, 'sine', 0.06, contextTime() + 0.09);
            break;
        case 'death':
            playTone(noteFrequency(root, 5), 0.22, 'sawtooth', 0.1);
            playTone(noteFrequency(root, -5), 0.32, 'square', 0.07, contextTime() + 0.08);
            playNoise(0.18, 0.06);
            break;
        case 'win':
            [12, 16, 19, 24].forEach((note, index) =>
                playTone(
                    noteFrequency(root, note),
                    0.18,
                    'triangle',
                    0.08,
                    (audioEngine.context?.currentTime || 0) + index * 0.09
                )
            );
            playNoise(0.24, 0.035, (audioEngine.context?.currentTime || 0) + 0.18);
            break;
    }
}
