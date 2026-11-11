import { renderImpulse } from './room.ts';
import type { StripSpec } from './types.ts';
import { required } from '../../shared/required.ts';

const STRIPS: Record<string, StripSpec> = {
    pad: { level: 0.5, pan: 0, verb: 0.65, delay: 0 },
    bass: { level: 0.85, pan: 0, verb: 0.03, delay: 0 },
    pluck: { level: 0.62, pan: -0.2, verb: 0.38, delay: 0.3 },
    mallet: { level: 0.6, pan: 0.2, verb: 0.42, delay: 0.25 },
    bell: { level: 0.5, pan: 0.3, verb: 0.75, delay: 0.36 },
    lead: { level: 0.62, pan: 0.05, verb: 0.55, delay: 0.24 },
    drum: { level: 0.9, pan: 0, verb: 0.1, delay: 0 },
    snare: { level: 0.6, pan: 0.05, verb: 0.3, delay: 0 },
    hat: { level: 0.42, pan: 0.25, verb: 0.1, delay: 0 },
    shaker: { level: 0.42, pan: -0.3, verb: 0.1, delay: 0 },
    wood: { level: 0.6, pan: 0.12, verb: 0.22, delay: 0.1 },
};
export const STRIP_OF: Record<string, string> = {
    pad: 'pad',
    bass: 'bass',
    pluck: 'pluck',
    marimba: 'mallet',
    kalimba: 'mallet',
    bell: 'bell',
    flute: 'lead',
    kick: 'drum',
    tom: 'drum',
    snare: 'snare',
    hat: 'hat',
    openHat: 'hat',
    shaker: 'shaker',
    wood: 'wood',
    riser: 'hat',
};
export const PITCHED_BANKS = ['pluck', 'marimba', 'kalimba', 'bell'];

// The persistent graph of one kit: strips, a music and an effects reverb, and a tempo-synced
// delay. Every node is recorded in `owned` so the kit can disconnect them on dispose.
export function createKitGraph(
    context: BaseAudioContext,
    { music, effects, bpm }: { music: AudioNode; effects: AudioNode; bpm: number }
) {
    const owned: AudioNode[] = [];
    const own = <T extends AudioNode>(node: T): T => {
        owned.push(node);
        return node;
    };
    const sampleRate = context.sampleRate;
    const gain = (value: number) => {
        const node = context.createGain();
        node.gain.value = value;
        return node;
    };
    const buffer = (channels: number, length: number) => context.createBuffer(channels, length, sampleRate);

    // Room: one longer reverb for the music, a shorter one for effects. Each returns to
    // its own bus, so the music and effects volumes keep controlling their own tails.
    const rooms: Record<string, GainNode> = {};
    const roomSpecs: [string, number, AudioNode, number][] = [
        ['music', 2.6, music, 11],
        ['fx', 0.9, effects, 23],
    ];
    for (const [name, seconds, bus, seed] of roomSpecs) {
        const impulse = buffer(2, Math.floor(sampleRate * seconds));
        renderImpulse(sampleRate, seconds, [impulse.getChannelData(0), impulse.getChannelData(1)], { seed });
        const input = own(gain(1));
        const convolver = own(context.createConvolver());
        convolver.buffer = impulse;
        const wet = own(gain(name === 'music' ? 0.5 : 0.35));
        input.connect(convolver);
        convolver.connect(wet);
        wet.connect(bus);
        rooms[name] = input;
    }

    // Tempo-synced feedback delay (dotted eighth), darkened in the loop, returning to the music bus.
    const delayIn = own(gain(1));
    const delay = own(context.createDelay(2));
    const damp = own(context.createBiquadFilter());
    const feedback = own(gain(0.34));
    const delayWet = own(gain(0.42));
    delay.delayTime.value = (0.75 * 60) / bpm;
    damp.type = 'lowpass';
    damp.frequency.value = 2800;
    delayIn.connect(delay);
    delay.connect(damp);
    damp.connect(feedback);
    feedback.connect(delay);
    damp.connect(delayWet);
    delayWet.connect(music);

    function strip(definition: StripSpec, bus: AudioNode, room: AudioNode, echo: AudioNode | null) {
        const input = own(gain(definition.level));
        let tail: AudioNode = input;
        if (definition.pan && context.createStereoPanner) {
            const panner = own(context.createStereoPanner());
            panner.pan.value = definition.pan;
            input.connect(panner);
            tail = panner;
        }
        tail.connect(bus);
        if (definition.verb) {
            const send = own(gain(definition.verb));
            tail.connect(send);
            send.connect(room);
        }
        if (definition.delay && echo) {
            const send = own(gain(definition.delay));
            tail.connect(send);
            send.connect(echo);
        }
        return input;
    }
    const strips: Record<string, GainNode> = {};
    for (const [name, definition] of Object.entries(STRIPS))
        strips[name] = strip(definition, music, required(rooms['music'], 'rooms.music'), delayIn);
    const fxStrip = strip({ level: 0.9, pan: 0, verb: 0.3 }, effects, required(rooms['fx'], 'rooms.fx'), null);

    return { owned, strips, fxStrip, delay };
}
