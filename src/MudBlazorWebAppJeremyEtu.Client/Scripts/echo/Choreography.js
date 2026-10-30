// @ts-check
// Authored movement demonstration. This is NOT a physics/collision controller.
// Positions describe an original run → strike → jump → glide → landing preview, so the
// desired Rayman-like flow can be evaluated before building the real platformer.
export const SEQUENCE_SECONDS = 4.8;

/**
 * @param {number} seconds
 * @param {boolean} [portrait]
 */
export function sequencePose(seconds, portrait = false) {
    const time = Math.min(SEQUENCE_SECONDS, Math.max(0, Number(seconds) || 0));
    const start = portrait ? -5.1 : -6;
    const first = portrait ? 3.2 : 3.7;
    const last = portrait ? 10.1 : 12.5;
    let x;
    let y = 1.06;
    let squash = 1;
    let lean = 0;
    let run = 0;
    let state = 'course';
    /** @param {number} value */
    const ease = value => value * value * (3 - 2 * value);
    if (time < 1) {
        const phase = time;
        x = start + (portrait ? 4 : 4.65) * phase;
        run = Math.sin(time * 19);
        lean = -0.12;
        if (time >= 0.17 && time < 0.47) state = 'frappe';
    } else if (time < 1.16) {
        const phase = (time - 1) / 0.16;
        x = start + (portrait ? 4 : 4.65);
        squash = 1 - Math.sin(phase * Math.PI) * 0.13;
        state = 'anticipation';
    } else if (time < 2.16) {
        const phase = time - 1.16;
        const lip = start + (portrait ? 4 : 4.65);
        x = lip + (first - lip) * phase;
        y = 1.06 + (1.89 - 1.06) * phase + Math.sin(phase * Math.PI) * 3.1;
        squash = 1 + Math.sin(phase * Math.PI) * 0.05;
        lean = -0.08;
        state = 'saut';
    } else if (time < 2.37) {
        const phase = (time - 2.16) / 0.21;
        x = first;
        y = 1.89;
        squash = 1 - Math.sin(phase * Math.PI) * 0.14;
        state = 'réception';
    } else if (time < 3.12) {
        const phase = (time - 2.37) / 0.75;
        x = first + (last - first) * ease(phase) * 0.45;
        y = 1.89 + (3.6 - 1.89) * phase + Math.sin(phase * Math.PI) * 1.55;
        lean = -0.1;
        squash = 1.03;
        state = 'saut';
    } else if (time < 4.17) {
        const phase = (time - 3.12) / 1.05;
        const from = first + (last - first) * 0.45;
        x = from + (last - from) * phase;
        y = 3.6 + (2.58 - 3.6) * phase;
        lean = -0.04;
        state = 'plané';
    } else {
        const phase = Math.min(1, (time - 4.17) / 0.28);
        x = last;
        y = 2.58;
        squash = 1 - Math.sin(phase * Math.PI) * 0.11;
        state = time < 4.45 ? 'réception' : 'repos';
    }
    return { x, y, squash, lean, run, state, finished: time >= SEQUENCE_SECONDS };
}
