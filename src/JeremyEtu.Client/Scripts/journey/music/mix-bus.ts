// What the voices play into: a channel for each desk, with its seat and its share of the hall, then a compressor that
// holds them together, then a low-pass that the weather and the storm close. The held notes breathe with the kick.
import { TURN } from '../../shared/math.ts';
import { DESKS, type Desk } from './desks.ts';

const LEVEL = 0.45;
/** Without a filter, or with one that lets everything through. */
export const TONE_OPEN = 20000;
/** Of the notes between two accents. */
const VEIL = 4200;
/** The hall of the recordings has softened them: in dB, above that frequency. */
const AIR = { frequency: 4500, gain: 2.5 };

const HALL = {
    level: 0.9,
    seconds: 1.8,
    /** Before the first echo of the walls, then until all of them answer. */
    silence: 0.016,
    full: 0.06,
    /** The high notes die first: what is left of them, in hertz, at the start and after a second. */
    tone: { start: 9000, later: 1100 },
    /** Under it, a hall only makes the drums heavy. */
    cut: 140,
};

// Of a dip: s to go down, s to come back.
const DIP = 0.035;
const RETURN = 0.25;

/** What a kick takes from the held notes, and in how many seconds they give it, then have it back. */
const BREATH = { share: 0.6, out: 0.006, hold: 0.05, back: 0.1 };

export type MixBus = ReturnType<typeof createMixBus>;

export function createMixBus(context: BaseAudioContext, destination: AudioNode) {
    const input = context.createGain();
    input.gain.value = LEVEL;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 10;
    compressor.ratio.value = 2;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.2;
    const air = context.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = AIR.frequency;
    air.gain.value = AIR.gain;
    input.connect(air).connect(compressor).connect(destination);
    const breath = context.createGain();
    breath.connect(input);

    const send = filter('highpass', HALL.cut);
    const hall = context.createConvolver();
    hall.buffer = echoes(context);
    const room = context.createGain();
    room.gain.value = HALL.level;
    send.connect(hall).connect(room).connect(input);

    const channels = new Map<Desk, { full: AudioNode; soft: AudioNode; nodes: readonly AudioNode[] }>();
    let toneFilter: BiquadFilterNode | null = null;
    /** Of the longest dip under way: how deep, and until when. */
    let dip = { db: 0, end: -Infinity };

    function filter(type: BiquadFilterType, frequency: number) {
        const node = context.createBiquadFilter();
        node.type = type;
        node.frequency.value = frequency;
        node.Q.value = -3.01;
        return node;
    }

    /** Made for the first note of its desk. */
    function channelOf(desk: Desk) {
        const known = channels.get(desk);
        if (known) return known;
        const { pan, hall: share, manner } = DESKS[desk];
        const seat = context.createStereoPanner();
        seat.pan.value = pan;
        const aux = context.createGain();
        aux.gain.value = share;
        const veil = filter('lowpass', VEIL);
        veil.connect(seat).connect(manner === 'held' ? breath : input);
        seat.connect(aux).connect(send);
        const channel = { full: seat, soft: veil, nodes: [seat, aux, veil] };
        channels.set(desk, channel);
        return channel;
    }

    return {
        inputOf: (desk: Desk, soft: boolean) => channelOf(desk)[soft ? 'soft' : 'full'],

        /** A kick is heard at `at`: the louder it is, up to 1, the more room it is given. */
        breathe(at: number, force: number) {
            breath.gain.setTargetAtTime(1 - BREATH.share * Math.min(1, force), at, BREATH.out);
            breath.gain.setTargetAtTime(1, at + BREATH.hold, BREATH.back);
        },

        /** The whole score dips by `db` for `hold` seconds, so that a rare sound stands out. The deepest dip wins. */
        duck(db: number, hold: number) {
            const now = context.currentTime;
            const { gain } = input;
            const under = now < dip.end + RETURN * 3;
            dip = { db: under ? Math.min(dip.db, db) : db, end: Math.max(under ? dip.end : now, now + hold) };
            // From where the level is now. Firefox does not know how to hold it.
            if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(now);
            else {
                gain.cancelScheduledValues(now);
                gain.setValueAtTime(gain.value, now);
            }
            gain.setTargetAtTime(LEVEL * 10 ** (dip.db / 20), now, DIP);
            gain.setTargetAtTime(LEVEL, dip.end, RETURN);
        },

        /** The filter is made the first time that it has something to cut. */
        setTone(cutoff: number, glide: number) {
            if (!toneFilter && cutoff >= TONE_OPEN) return;
            if (!toneFilter) {
                toneFilter = filter('lowpass', TONE_OPEN);
                compressor.disconnect();
                compressor.connect(toneFilter).connect(destination);
            }
            toneFilter.frequency.setTargetAtTime(cutoff, context.currentTime, glide);
        },

        dispose() {
            const nodes = [...channels.values()].flatMap((channel) => channel.nodes);
            for (const node of [input, breath, air, compressor, send, hall, room, toneFilter, ...nodes])
                node?.disconnect();
        },
    };
}

/** A hall, as noise that fades: the walls answer one after the other, then all together, and lose their high notes first. */
function echoes(context: BaseAudioContext) {
    const { sampleRate } = context;
    const { seconds, silence, full, tone } = HALL;
    const buffer = context.createBuffer(2, Math.floor(sampleRate * seconds), sampleRate);
    for (let channel = 0; channel < 2; channel++) {
        const samples = buffer.getChannelData(channel);
        let level = 0;
        for (let index = Math.floor(silence * sampleRate); index < samples.length; index++) {
            const time = index / sampleRate;
            const cutoff = tone.start * (tone.later / tone.start) ** time;
            level += (1 - Math.exp((-TURN * cutoff) / sampleRate)) * (Math.random() * 2 - 1 - level);
            const walls = Math.random() < 0.004 ? 6 : 1;
            const crowd = Math.min(1, (time - silence) / (full - silence));
            samples[index] = level * (crowd < 1 ? crowd * walls : 1) * 10 ** ((-3 * time) / seconds);
        }
    }
    return buffer;
}
