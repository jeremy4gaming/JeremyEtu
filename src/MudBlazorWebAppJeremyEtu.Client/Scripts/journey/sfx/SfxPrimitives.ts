import type { SfxSynth, Voice } from './SfxTypes.ts';
import { SILENT, finite } from './SfxMath.ts';

const STONE_PARTIALS = Object.freeze({ low: 2.31, high: 4.12 });

export type SfxPrimitives = ReturnType<typeof createPrimitives>;

export function createPrimitives(synth: SfxSynth) {
    const { context, rand, spread, noise, release } = synth;

    function envelope(param: AudioParam, at: number, attack: number, hold: number, decay: number, peak: number) {
        const top = Math.max(peak, SILENT * 2);
        param.setValueAtTime(SILENT, at);
        param.exponentialRampToValueAtTime(top, at + attack);
        if (hold > 0) param.setValueAtTime(top, at + attack + hold);
        param.exponentialRampToValueAtTime(SILENT, at + attack + hold + decay);
    }

    function track(
        voice: Voice,
        source: AudioBufferSourceNode | OscillatorNode,
        at: number,
        stopAt: number,
        offset?: number
    ) {
        voice.sources.push(source);
        voice.live++;
        voice.end = Math.max(voice.end, stopAt);
        source.onended = () => {
            voice.live--;
            if (voice.live <= 0) release(voice);
        };
        if (offset === undefined) source.start(at);
        else (source as AudioBufferSourceNode).start(at, offset);
        source.stop(stopAt);
    }

    function tone(
        voice: Voice,
        {
            type = 'sine',
            freq,
            to,
            glide: glideTime,
            at,
            attack = 0.01,
            hold = 0,
            decay,
            peak,
            into,
        }: {
            type?: OscillatorType;
            freq: number;
            to?: number;
            glide?: number;
            at: number;
            attack?: number;
            hold?: number;
            decay: number;
            peak: number;
            into?: AudioNode;
        }
    ) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(freq, at);
        if (to) oscillator.frequency.exponentialRampToValueAtTime(to, at + finite(glideTime, attack + hold + decay));
        envelope(gain.gain, at, attack, hold, decay, peak);
        oscillator.connect(gain);
        gain.connect(into || voice.out);
        voice.nodes.push(oscillator, gain);
        track(voice, oscillator, at, at + attack + hold + decay + 0.03);
    }

    function hiss(
        voice: Voice,
        {
            at,
            attack = 0.005,
            hold = 0,
            decay,
            peak,
            type = 'bandpass',
            freq,
            to,
            q = 0.8,
            rate = 1,
            into,
        }: {
            at: number;
            attack?: number;
            hold?: number;
            decay: number;
            peak: number;
            type?: BiquadFilterType;
            freq: number;
            to?: number;
            q?: number;
            rate?: number;
            into?: AudioNode;
        }
    ) {
        const buffer = noise();
        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        source.buffer = buffer;
        source.loop = true;
        if (source.playbackRate) source.playbackRate.value = rate * (1 + spread(0.06));
        const length = attack + hold + decay;
        filter.type = type;
        filter.frequency.setValueAtTime(freq, at);
        if (to) filter.frequency.exponentialRampToValueAtTime(to, at + length);
        if (filter.Q) filter.Q.value = q;
        envelope(gain.gain, at, attack, hold, decay, peak);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(into || voice.out);
        voice.nodes.push(source, filter, gain);
        track(voice, source, at, at + length + 0.03, rand() * finite(buffer.duration, 1) * 0.9);
    }

    // Struck stone (lithophone-like): a sine body plus two fast-damped
    // inharmonic partials that stretch slightly on every strike. Soft, woody,
    // no metallic ring, so it is not the glass pickup chime.
    function stone(voice: Voice, at: number, freq: number, peak: number, decay: number) {
        const stretch = 1 + spread(0.005);
        tone(voice, { freq, at, attack: 0.004, decay, peak });
        tone(voice, {
            freq: freq * STONE_PARTIALS.low * stretch,
            at,
            attack: 0.002,
            decay: decay * 0.3,
            peak: peak * 0.22,
        });
        tone(voice, {
            freq: freq * STONE_PARTIALS.high * stretch,
            at,
            attack: 0.001,
            decay: decay * 0.1,
            peak: peak * 0.08,
        });
    }

    // One cloth flap: a very short band of noise (a sail catching air).
    function flap(voice: Voice, at: number, freq: number, peak: number, decay: number = 0.045) {
        hiss(voice, { at, attack: 0.002, decay, peak, freq: freq * (1 + spread(0.1)), to: freq * 0.7, q: 1.6 });
    }

    // Shared rock layers: board-on-stone thud, crack and scattering debris.
    function rockLayers(voice: Voice, at: number, kind: string | undefined) {
        const heavy = kind === 'pillar' ? 1 : 0;
        const body = (78 - heavy * 16) * (1 + spread(0.06));
        tone(voice, { freq: body, to: 38, glide: 0.16, at, attack: 0.003, decay: 0.22 + heavy * 0.08, peak: 0.15 });
        hiss(voice, {
            at,
            attack: 0.002,
            decay: 0.09 + heavy * 0.04,
            peak: 0.12,
            type: 'lowpass',
            freq: 1300,
            to: 240,
            q: 1,
        });
        const crack = 3000 * (1 + spread(0.15));
        hiss(voice, { at, attack: 0.001, decay: 0.03, peak: 0.07, freq: crack, to: crack * 0.6, q: 2.5 });
        let when = at + 0.035 + rand() * 0.02;
        const pebbles = 4 + Math.floor(rand() * 3);
        for (let index = 0; index < pebbles; index++) {
            hiss(voice, {
                at: when,
                attack: 0.001,
                decay: 0.018 + rand() * 0.025,
                peak: 0.05 * (1 - index * 0.12),
                freq: 1600 + rand() * 3400,
                q: 6,
            });
            when += 0.045 + rand() * 0.075;
        }
    }

    // A near miss whooshing past, panned across (doppler-like rise then fall).
    function whooshBy(voice: Voice, at: number, peak: number = 0.1) {
        let into: AudioNode = voice.out;
        if (typeof context.createStereoPanner === 'function') {
            const sweep = context.createStereoPanner();
            sweep.pan.setValueAtTime(-0.65, at);
            sweep.pan.linearRampToValueAtTime(0.65, at + 0.32);
            sweep.connect(voice.out);
            voice.nodes.push(sweep);
            into = sweep;
        }
        const top = 3000 * (1 + spread(0.08));
        hiss(voice, { at, attack: 0.1, decay: 0.03, peak, freq: 650, to: top, q: 2.2, into });
        hiss(voice, { at: at + 0.12, attack: 0.01, decay: 0.24, peak: peak * 0.8, freq: top, to: 600, q: 2.2, into });
    }

    return { track, tone, hiss, stone, flap, rockLayers, whooshBy };
}
