import { midiHz } from './dsp.ts';
import { pitchedRef } from './oneshot.ts';
import { voiceBuilder } from './voices.ts';
import type { KitContext, SfxParams, Voice } from './types.ts';
import { required } from '../../shared/required.ts';

type ToneSpec = {
    hz: number;
    to?: number;
    glide?: number;
    vel: number;
    decay: number;
    delay?: number;
    type?: OscillatorType;
    attack?: number;
    filter?: number;
    length?: number;
};
type GrainSpec = {
    type?: BiquadFilterType;
    from: number;
    to?: number;
    q?: number;
    vel: number;
    decay: number;
    delay?: number;
    attack?: number;
    length?: number;
};
type SfxNotes = { root: number; third: number; fifth: number; note: number | undefined };
type SfxScope = ReturnType<typeof createScope>;
type Recipe = (s: SfxScope, n: SfxNotes) => void;

// The helpers an effect recipe writes with. Every new source is registered in `built`, and
// `longest` tracks how long the effect rings so the voice can be released after it.
function createScope(
    k: KitContext,
    built: ReturnType<typeof voiceBuilder>,
    out: GainNode,
    when: number,
    velocity: number
) {
    const { context, drums, white } = k;
    let longest = 0.1;
    const cents = () => (k.rng() - 0.5) * 12;
    const tone = ({
        hz,
        to = hz,
        glide = 0.05,
        vel,
        decay,
        delay: startDelay = 0,
        type = 'sine',
        attack = 0.004,
        filter = 0,
        length = decay * 5,
    }: ToneSpec) => {
        const oscillator = context.createOscillator();
        oscillator.type = type;
        const start = when + startDelay;
        oscillator.frequency.setValueAtTime(hz, start);
        if (to !== hz) oscillator.frequency.setTargetAtTime(to, start, glide);
        oscillator.detune.value = cents();
        const env = built.add(context.createGain());
        env.gain.value = 0;
        env.gain.setValueAtTime(0, start);
        env.gain.setTargetAtTime(vel * velocity, start, attack);
        env.gain.setTargetAtTime(0, start + attack * 3, decay);
        let head: AudioNode = oscillator;
        if (filter) {
            const lowpass = built.add(context.createBiquadFilter());
            lowpass.type = 'lowpass';
            lowpass.frequency.value = filter;
            oscillator.connect(lowpass);
            head = lowpass;
        }
        head.connect(env);
        env.connect(out);
        built.source(oscillator, start, start + length);
        longest = Math.max(longest, startDelay + length);
        return oscillator;
    };
    const grain = ({
        type = 'bandpass',
        from,
        to = from,
        q = 1,
        vel,
        decay,
        delay: startDelay = 0,
        attack = 0.003,
        length = decay * 5,
    }: GrainSpec) => {
        const source = context.createBufferSource();
        source.buffer = white;
        source.loop = true;
        const filter = built.add(context.createBiquadFilter());
        filter.type = type;
        filter.Q.value = q;
        filter.frequency.setValueAtTime(from, when + startDelay);
        if (to !== from) filter.frequency.setTargetAtTime(to, when + startDelay, Math.max(0.01, length / 4));
        const env = built.add(context.createGain());
        env.gain.value = 0;
        env.gain.setValueAtTime(0, when + startDelay);
        env.gain.setTargetAtTime(vel * velocity, when + startDelay, attack);
        env.gain.setTargetAtTime(0, when + startDelay + attack * 3, decay);
        source.connect(filter);
        filter.connect(env);
        env.connect(out);
        built.source(source, when + startDelay, when + startDelay + length);
        longest = Math.max(longest, startDelay + length);
    };
    const hit = (name: string, midi: number, vel: number, startDelay: number = 0, hold?: number) => {
        const bank = k.bankOf(name);
        const reference = bank ? pitchedRef(bank, midi) : required(drums[name], 'drums[name]');
        const rate = bank || name === 'wood' || name === 'tom' ? midiHz(midi) / reference.hz : 1;
        const maxLength = reference.length / rate;
        const source = context.createBufferSource();
        source.buffer = reference.buffer;
        source.playbackRate.value = rate;
        const env = built.add(context.createGain());
        env.gain.value = 0;
        const start = when + startDelay;
        const cut = Math.min(hold ?? maxLength, maxLength);
        env.gain.setValueAtTime(0, start);
        env.gain.setTargetAtTime(vel * velocity, start, 0.0008);
        if (cut < maxLength - 0.1) env.gain.setTargetAtTime(0, start + cut, 0.03);
        source.connect(env);
        env.connect(out);
        built.source(source, start, start + Math.min(maxLength, cut + 0.14));
        longest = Math.max(longest, startDelay + cut + 0.14);
    };
    return { context, when, built, tone, grain, hit, longest: () => longest };
}

// Effects: short, soft, pitched from the current chord (the caller passes midi pitches).
const RECIPES: Record<string, Recipe> = {
    jump: (s, { root }) => {
        s.hit('kalimba', root + 12, 0.5, 0, 0.35);
        s.tone({
            hz: midiHz(root + 12) * 0.96,
            to: midiHz(root + 12) * 1.04,
            glide: 0.04,
            vel: 0.1,
            decay: 0.05,
            length: 0.25,
            filter: 3000,
        });
    },
    wallJump: (s, { fifth }) => {
        s.hit('kalimba', fifth + 12, 0.5, 0, 0.35);
        s.grain({ from: 1800, to: 2800, q: 2.2, vel: 0.1, decay: 0.05, length: 0.22 });
    },
    land: (s, { root }) => {
        s.tone({
            hz: midiHz(root - 12) * 1.4,
            to: midiHz(root - 12),
            glide: 0.03,
            vel: 0.5,
            decay: 0.04,
            length: 0.25,
            filter: 700,
        });
        s.grain({ type: 'lowpass', from: 800, q: 0.6, vel: 0.2, decay: 0.03, length: 0.2 });
    },
    punch: (s, { root }) => {
        s.hit('wood', root + 12, 0.62, 0, 0.18);
        s.grain({ from: 1800, q: 1, vel: 0.2, decay: 0.022, length: 0.14 });
        s.tone({ hz: midiHz(root), vel: 0.18, decay: 0.05, length: 0.3, filter: 900 });
    },
    heavy: (s, { root, fifth }) => {
        s.hit('tom', root - 12, 0.8, 0, 0.5);
        s.hit('wood', root, 0.5, 0.004, 0.16);
        s.grain({ from: 1200, q: 0.9, vel: 0.28, decay: 0.035, length: 0.2 });
        s.hit('bell', fifth + 12, 0.14, 0.01, 0.4);
    },
    pound: (s, { root }) => {
        s.hit('kick', 55, 0.85, 0, 0.4);
        s.hit('tom', root - 24, 0.6, 0.005, 0.55);
        s.grain({ type: 'lowpass', from: 500, q: 0.6, vel: 0.35, decay: 0.09, length: 0.5 });
    },
    wallRun: (s, { fifth }) => {
        s.grain({ from: 1500, to: 2700, q: 3.2, vel: 0.12, decay: 0.07, length: 0.3, attack: 0.02 });
        s.tone({ hz: midiHz(fifth + 12), vel: 0.06, decay: 0.03, length: 0.2 });
    },
    pickup: (s, { root, note: chosen }) => {
        const note = chosen ?? root + 24;
        s.hit('bell', note, 0.42, 0, 0.5);
        s.tone({ hz: midiHz(note + 12), vel: 0.07, decay: 0.07, length: 0.4, delay: 0.01 });
    },
    memory: (s, { root, third, fifth }) => {
        const bells: [number, number][] = [
            [root + 12, 0],
            [fifth + 12, 0.085],
            [root + 24, 0.17],
            [third + 24, 0.27],
        ];
        bells.forEach(([note, startDelay], index) => s.hit('bell', note, 0.5 - index * 0.06, startDelay, 1.8));
        s.tone({ hz: midiHz(root), vel: 0.12, decay: 0.4, attack: 0.12, length: 2, type: 'triangle', filter: 800 });
    },
    spring: (s, { root }) => {
        const carrier = s.tone({
            hz: midiHz(root + 12),
            to: midiHz(root + 19),
            glide: 0.07,
            vel: 0.34,
            decay: 0.09,
            length: 0.55,
            filter: 2600,
            type: 'triangle',
        });
        const wobble = s.context.createOscillator();
        wobble.frequency.value = 9;
        const depth = s.built.add(s.context.createGain());
        depth.gain.setValueAtTime(midiHz(root + 12) * 0.12, s.when);
        depth.gain.setTargetAtTime(0, s.when, 0.12);
        wobble.connect(depth);
        depth.connect(carrier.frequency);
        s.built.source(wobble, s.when, s.when + 0.55);
        s.hit('kalimba', root + 24, 0.24, 0.01, 0.3);
    },
    hurt: (s, { fifth, third }) => {
        s.tone({
            hz: midiHz(fifth),
            to: midiHz(third - 5),
            glide: 0.1,
            vel: 0.3,
            decay: 0.12,
            length: 0.6,
            type: 'triangle',
            filter: 900,
        });
        s.tone({
            hz: midiHz(fifth) * 1.004,
            to: midiHz(third - 5) * 1.004,
            glide: 0.1,
            vel: 0.2,
            decay: 0.12,
            length: 0.6,
            type: 'sine',
        });
        s.grain({ type: 'lowpass', from: 600, q: 0.5, vel: 0.14, decay: 0.05, length: 0.3 });
    },
    guard: (s, { root, fifth }) => {
        s.hit('bell', fifth + 24, 0.5, 0, 0.45);
        s.hit('wood', root + 12, 0.35, 0, 0.12);
        s.grain({ type: 'highpass', from: 4200, q: 0.7, vel: 0.08, decay: 0.03, length: 0.15 });
    },
    bossSlam: (s, { root }) => {
        s.hit('kick', 55, 0.95, 0, 0.45);
        s.hit('tom', root - 24, 0.85, 0.004, 0.8);
        s.tone({
            hz: midiHz(root - 24),
            to: midiHz(root - 36),
            glide: 0.25,
            vel: 0.5,
            decay: 0.3,
            length: 1.4,
            filter: 300,
        });
        s.grain({ type: 'lowpass', from: 300, q: 0.6, vel: 0.45, decay: 0.22, length: 1.2, attack: 0.01 });
    },
    // crumble, and anything unknown: dry little stones
    crumble: (s, { root }) => {
        s.grain({ type: 'lowpass', from: 1100, to: 400, q: 0.7, vel: 0.28, decay: 0.1, length: 0.5, attack: 0.01 });
        s.hit('wood', root - 12, 0.2, 0.05, 0.1);
        s.hit('wood', root - 7, 0.16, 0.11, 0.1);
    },
};

export function sfxVoice(k: KitContext, kind: string, p: SfxParams): Voice {
    const { when, root, third = root + 4, fifth = root + 7, velocity = 1 } = p;
    const built = voiceBuilder();
    const out = k.context.createGain();
    out.gain.value = 1;
    out.connect(k.fxStrip);
    const scope = createScope(k, built, out, when, velocity);
    const recipe = required(Object.hasOwn(RECIPES, kind) ? RECIPES[kind] : RECIPES['crumble'], 'recipe');
    recipe(scope, { root, third, fifth, note: p.note });
    const voice = built.finish(out);
    voice.end = when + scope.longest();
    return voice;
}
