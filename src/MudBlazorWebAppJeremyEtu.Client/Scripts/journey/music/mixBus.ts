import { TONE_OPEN } from './shapes.ts';

export const BUS_LEVEL = 0.76;

export interface MixGraph {
    bus: GainNode;
    compressor: DynamicsCompressorNode;
    delay: DelayNode;
    feedback: GainNode;
    wet: GainNode;
    room: ConvolverNode;
    roomWet: GainNode;
    noiseBuffer: AudioBuffer;
    hasTone(): boolean;
    tone(): BiquadFilterNode;
    dispose(): void;
}

export function createMixGraph(context: AudioContext, destination: AudioNode): MixGraph {
    const bus = context.createGain();
    bus.gain.value = BUS_LEVEL;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -19;
    compressor.knee.value = 16;
    compressor.ratio.value = 2.5;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.25;
    bus.connect(compressor).connect(destination);
    // Weather mood tone (setMood brightness): a gentle Butterworth low-pass at
    // the end of the chain. Created (open) the first time a darker mood asks
    // for it, so the neutral graph stays exactly as it was.
    let toneFilter: BiquadFilterNode | null = null;
    const tone = () => {
        if (toneFilter) return toneFilter;
        toneFilter = context.createBiquadFilter();
        toneFilter.type = 'lowpass';
        toneFilter.frequency.value = TONE_OPEN;
        if (toneFilter.Q) toneFilter.Q.value = -3.01;
        // Same task: the audio thread applies the re-route atomically.
        compressor.disconnect();
        compressor.connect(toneFilter).connect(destination);
        return toneFilter;
    };

    const delay = context.createDelay(0.8);
    delay.delayTime.value = 0.31;
    const feedback = context.createGain();
    feedback.gain.value = 0.17;
    const wet = context.createGain();
    wet.gain.value = 0.1;
    bus.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(compressor);

    // Short stereo room tail gives sustained instruments depth without samples.
    const room = context.createConvolver();
    const roomLength = Math.floor(context.sampleRate * 1.25);
    const impulse = context.createBuffer(2, roomLength, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
        const impulseSamples = impulse.getChannelData(channel);
        for (let index = 0; index < roomLength; index++) {
            const fade = (1 - index / roomLength) ** 3;
            impulseSamples[index] = (Math.random() * 2 - 1) * fade * 0.24;
        }
    }
    room.buffer = impulse;
    const roomWet = context.createGain();
    roomWet.gain.value = 0.18;
    bus.connect(room).connect(roomWet).connect(compressor);

    const noiseBuffer = context.createBuffer(1, Math.floor(context.sampleRate * 0.25), context.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

    return {
        bus,
        compressor,
        delay,
        feedback,
        wet,
        room,
        roomWet,
        noiseBuffer,
        hasTone: () => toneFilter !== null,
        tone,
        dispose() {
            bus.disconnect();
            compressor.disconnect();
            toneFilter?.disconnect();
            delay.disconnect();
            feedback.disconnect();
            wet.disconnect();
            room.disconnect();
            roomWet.disconnect();
        },
    };
}
