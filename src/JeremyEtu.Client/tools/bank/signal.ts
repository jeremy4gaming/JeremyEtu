// What the tool does to a recording: filters, and measures of its attack, its pitch and its loudness.

/** A bump of the tone: its frequency, its gain in dB and its width. */
export type Bell = readonly [hz: number, db: number, q: number];
type Coefficients = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

const decibels = (gain: number) => 10 ** (gain / 20);

function filter(input: Float32Array, [b0, b1, b2, a1, a2]: Coefficients) {
    const output = new Float32Array(input.length);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (const [index, x] of input.entries()) {
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        [x2, x1, y2, y1] = [x1, x, y1, y];
        output[index] = y;
    }
    return output;
}

/** Removes what is under `hz`, by 12 dB per octave. */
export function highPass(input: Float32Array, rate: number, hz: number) {
    const angle = (2 * Math.PI * hz) / rate;
    const [cos, alpha] = [Math.cos(angle), Math.sin(angle) / Math.SQRT2];
    const a0 = 1 + alpha;
    const side = (1 + cos) / 2 / a0;
    return filter(input, [side, -2 * side, side, (-2 * cos) / a0, (1 - alpha) / a0]);
}

export function bell(input: Float32Array, rate: number, [hz, db, q]: Bell) {
    const angle = (2 * Math.PI * hz) / rate;
    const [cos, alpha, gain] = [Math.cos(angle), Math.sin(angle) / (2 * q), decibels(db / 2)];
    const a0 = 1 + alpha / gain;
    return filter(input, [
        (1 + alpha * gain) / a0,
        (-2 * cos) / a0,
        (1 - alpha * gain) / a0,
        (-2 * cos) / a0,
        (1 - alpha / gain) / a0,
    ]);
}

/** As loud as an ear hears it: the weighting of ITU-R BS.1770, whatever the rate. */
function weighted(input: Float32Array, rate: number) {
    const shelf = Math.tan((Math.PI * 1681.974450955533) / rate);
    const q = 0.7071752369554196;
    const high = decibels(3.999843853973347);
    const middle = high ** 0.4996667741545416;
    const a0 = 1 + shelf / q + shelf ** 2;
    const lifted = filter(input, [
        (high + (middle * shelf) / q + shelf ** 2) / a0,
        (2 * (shelf ** 2 - high)) / a0,
        (high - (middle * shelf) / q + shelf ** 2) / a0,
        (2 * (shelf ** 2 - 1)) / a0,
        (1 - shelf / q + shelf ** 2) / a0,
    ]);
    const low = Math.tan((Math.PI * 38.13547087602444) / rate);
    const width = 0.5003270373238773;
    const b0 = 1 + low / width + low ** 2;
    return filter(lifted, [1, -2, 1, (2 * (low ** 2 - 1)) / b0, (1 - low / width + low ** 2) / b0]);
}

/** In dB, between two times. */
export function loudness(channels: readonly Float32Array[], rate: number, from: number, to: number) {
    const start = Math.round(from * rate);
    let power = 0;
    for (const channel of channels) {
        const heard = weighted(channel.subarray(0, Math.round(to * rate)), rate).subarray(start);
        power += heard.reduce((sum, value) => sum + value ** 2, 0) / heard.length / channels.length;
    }
    return 10 * Math.log10(power + 1e-12);
}

/** The level of each stretch of `seconds`. */
export function envelope(input: Float32Array, rate: number, seconds: number) {
    const width = Math.round(rate * seconds);
    return Array.from({ length: Math.floor(input.length / width) }, (_, index) =>
        Math.sqrt(
            input.subarray(index * width, (index + 1) * width).reduce((sum, value) => sum + value ** 2, 0) / width
        )
    );
}

/** How far a recording is from the note of its name, in semitones: the period that repeats best, half a tone around it. */
export function detune(input: Float32Array, rate: number, note: number, from: number) {
    const start = Math.round(from * rate);
    const expected = rate / (440 * 2 ** ((note - 69) / 12));
    // Over several periods, the best one stands out; over too many, the next one would be as good.
    const cycles = Math.min(10, Math.max(1, Math.round((rate * 0.012) / expected)));
    const length = Math.min(Math.round(rate * 0.25), Math.floor((input.length - start) / 2));
    const match = (lag: number) => {
        const whole = Math.floor(lag);
        const part = lag - whole;
        let [both, first, second] = [0, 0, 0];
        for (let index = start; index < start + length; index++) {
            const now = input[index] ?? 0;
            const later = (input[index + whole] ?? 0) * (1 - part) + (input[index + whole + 1] ?? 0) * part;
            both += now * later;
            first += now * now;
            second += later * later;
        }
        return both / Math.sqrt(first * second + 1e-20);
    };
    let best = { cents: 0, score: -1 };
    for (let cents = -60; cents <= 60; cents++) {
        const score = match(expected * cycles * 2 ** (-cents / 1200));
        if (score > best.score) best = { cents, score };
    }
    return best.score > 0.5 && Math.abs(best.cents) < 60 ? best.cents / 100 : 0;
}
