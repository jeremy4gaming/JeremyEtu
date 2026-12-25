// What the voices play into: a bus with its echo and its room, then a compressor, then a low-pass that the weather and
// the storm close.

const LEVEL = 0.76;
const ECHO = 0.1;
const FEEDBACK = 0.17;
/** Without a filter, or with one that lets everything through. */
export const TONE_OPEN = 20000;

const NOISE_SECONDS = 0.25;
const ROOM_SECONDS = 1.25;

// Of a dip: s to go down, s to come back.
const DIP = 0.035;
const RETURN = 0.25;

export type MixBus = ReturnType<typeof createMixBus>;

export function createMixBus(context: AudioContext, destination: AudioNode) {
    const input = context.createGain();
    input.gain.value = LEVEL;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -19;
    compressor.knee.value = 16;
    compressor.ratio.value = 2.5;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.25;
    input.connect(compressor).connect(destination);

    const delay = context.createDelay(0.8);
    delay.delayTime.value = 0.31;
    const feedback = context.createGain();
    feedback.gain.value = FEEDBACK;
    const echo = context.createGain();
    echo.gain.value = ECHO;
    input.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(echo).connect(compressor);

    const convolver = context.createConvolver();
    convolver.buffer = noise(2, ROOM_SECONDS, (progress) => (1 - progress) ** 3 * 0.24);
    const room = context.createGain();
    room.gain.value = 0.18;
    input.connect(convolver).connect(room).connect(compressor);

    let toneFilter: BiquadFilterNode | null = null;
    /** Of the longest dip under way: how deep, and until when. */
    let dip = { db: 0, end: -Infinity };

    function noise(channels: number, seconds: number, level = (_progress: number) => 1) {
        const length = Math.floor(context.sampleRate * seconds);
        const buffer = context.createBuffer(channels, length, context.sampleRate);
        for (let channel = 0; channel < channels; channel++) {
            const samples = buffer.getChannelData(channel);
            for (let index = 0; index < length; index++)
                samples[index] = (Math.random() * 2 - 1) * level(index / length);
        }
        return buffer;
    }

    /** Without a click, and without the echo of what was playing before. */
    function fadeTo(share: number, roomLevel: number) {
        const now = context.currentTime;
        dip = { db: 0, end: -Infinity };
        for (const [{ gain }, level] of [
            [input, LEVEL],
            [echo, ECHO],
            [room, roomLevel],
        ] as const) {
            gain.cancelScheduledValues(now);
            gain.setTargetAtTime(level * share, now, share ? 0.035 : 0.015);
        }
        feedback.gain.cancelScheduledValues(now);
        feedback.gain.setTargetAtTime(FEEDBACK * share, now, 0.015);
    }

    return {
        input,
        noise: noise(1, NOISE_SECONDS),
        open: (roomLevel: number) => fadeTo(1, roomLevel),
        close: () => fadeTo(0, 0),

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

        setRoom(level: number) {
            room.gain.setTargetAtTime(level, context.currentTime, 1.2);
        },

        /** The filter is made the first time that it has something to cut. */
        setTone(cutoff: number, glide: number) {
            if (!toneFilter && cutoff >= TONE_OPEN) return;
            if (!toneFilter) {
                toneFilter = context.createBiquadFilter();
                toneFilter.type = 'lowpass';
                toneFilter.frequency.value = TONE_OPEN;
                toneFilter.Q.value = -3.01;
                compressor.disconnect();
                compressor.connect(toneFilter).connect(destination);
            }
            toneFilter.frequency.setTargetAtTime(cutoff, context.currentTime, glide);
        },

        dispose() {
            for (const node of [input, compressor, delay, feedback, echo, convolver, room, toneFilter])
                node?.disconnect();
        },
    };
}
