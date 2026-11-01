import { voiceBuilder } from './voices.ts';
import type { KitContext, PitchedRef, SampleRef, Voice } from './types.ts';
import { required } from '../../shared/required.ts';

export function pitchedRef(banks: Record<string, PitchedRef[]>, name: string, midi: number): PitchedRef {
    return required(banks[name], 'banks[name]').reduce((best, ref) =>
        Math.abs(ref.midi - midi) < Math.abs(best.midi - midi) ? ref : best
    );
}

// A replayed buffer with its own envelope: the sound already decays, `hold` cuts it earlier.
export function oneShot(
    k: KitContext,
    reference: SampleRef,
    {
        when,
        hz,
        velocity,
        hold,
        release = 0.06,
        destination,
        detune = 0,
    }: {
        when: number;
        hz?: number;
        velocity: number;
        hold?: number;
        release?: number;
        destination: AudioNode;
        detune?: number;
    }
): Voice {
    const { context } = k;
    const rate = hz ? hz / reference.hz : 1;
    const maxLength = reference.length / rate;
    const built = voiceBuilder();
    const source = context.createBufferSource();
    source.buffer = reference.buffer;
    source.playbackRate.value = rate;
    if (detune) source.detune.value = detune;
    const env = built.add(context.createGain());
    env.gain.value = 0;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(velocity, when, 0.0008);
    const cut = Math.min(hold ?? maxLength, maxLength);
    if (cut < maxLength - release * 3) env.gain.setTargetAtTime(0, when + cut, release / 3);
    source.connect(env);
    env.connect(destination);
    built.source(source, when, when + Math.min(maxLength, cut + release * 1.2 + 0.03));
    return built.finish(env);
}
