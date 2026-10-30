// @ts-check
// Compact, locally hosted instrument bank. Each note is transposed from the
// nearest recorded pitch; keep the range narrow enough to preserve the timbre.
/** @type {Record<string, Record<string, number>>} */
export const SAMPLE_NOTES = {
    trumpet: { C4: 60, F4: 65, As4: 70, D5: 74, F5: 77 },
    'french-horn': { F3: 53, C4: 60, D5: 74 },
    flute: { C5: 72, E5: 76, A5: 81 },
    violin: { C4: 60, C5: 72, E5: 76 },
    cello: { C2: 36, C3: 48, C4: 60 },
    harp: { C3: 48, D4: 62, C5: 72 }
};

/** @type {Record<string, string>} */
const TIMBRES = { strings: 'violin', horn: 'french-horn' };

/**
 * @param {string} timbre
 * @param {number} pitch
 * @param {Map<string, AudioBuffer>} bank
 * @returns {{ buffer: AudioBuffer, root: number } | null}
 */
export function nearestSample(timbre, pitch, bank) {
    const instrument = TIMBRES[timbre] || timbre;
    const available = SAMPLE_NOTES[instrument];
    if (!available) return null;
    /** @type {{ buffer: AudioBuffer, root: number } | null} */
    let match = null;
    for (const [name, root] of Object.entries(available)) {
        const buffer = bank.get(`${instrument}-${name}`);
        if (buffer && (!match || Math.abs(pitch - root) < Math.abs(pitch - match.root))) {
            match = { buffer, root };
        }
    }
    return match && Math.abs(pitch - match.root) <= 10 ? match : null;
}

/**
 * @param {BaseAudioContext} context
 */
export function loadInstrumentSamples(context) {
    /** @type {Map<string, AudioBuffer>} */
    const bank = new Map();
    const controller = new AbortController();
    let disposed = false;
    const ready = Promise.allSettled(Object.entries(SAMPLE_NOTES).flatMap(([instrument, notes]) =>
        Object.keys(notes).map(async name => {
            const response = await fetch(`/audio/journey/${instrument}-${name}.mp3`, { signal: controller.signal });
            if (!response.ok) throw new Error(`Sample ${instrument}-${name}: ${response.status}`);
            const decoded = await context.decodeAudioData(await response.arrayBuffer());
            if (!disposed) bank.set(`${instrument}-${name}`, decoded);
        })));

    return {
        bank,
        ready,
        dispose() { disposed = true; controller.abort(); bank.clear(); }
    };
}
