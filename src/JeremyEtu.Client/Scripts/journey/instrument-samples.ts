// Compact, locally hosted instrument bank. Each note is transposed from the
// nearest recorded pitch; keep the range narrow enough to preserve the timbre.
export const SAMPLE_NOTES: Record<string, Record<string, number>> = {
    trumpet: { C4: 60, F4: 65, As4: 70, D5: 74, F5: 77 },
    'french-horn': { F3: 53, C4: 60, D5: 74 },
    flute: { C5: 72, E5: 76, A5: 81 },
    violin: { C4: 60, C5: 72, E5: 76 },
    cello: { C2: 36, C3: 48, C4: 60 },
    harp: { C3: 48, D4: 62, C5: 72 },
};

const TIMBRES: Record<string, string> = { strings: 'violin', horn: 'french-horn' };

export function nearestSample(
    timbre: string,
    pitch: number,
    bank: Map<string, AudioBuffer>
): { buffer: AudioBuffer; root: number } | null {
    const instrument = TIMBRES[timbre] || timbre;
    const available = SAMPLE_NOTES[instrument];
    if (!available) return null;
    let match: { buffer: AudioBuffer; root: number } | null = null;
    for (const [name, root] of Object.entries(available)) {
        const buffer = bank.get(`${instrument}-${name}`);
        if (buffer && (!match || Math.abs(pitch - root) < Math.abs(pitch - match.root))) {
            match = { buffer, root };
        }
    }
    return match && Math.abs(pitch - match.root) <= 10 ? match : null;
}

export function loadInstrumentSamples(context: BaseAudioContext) {
    const bank = new Map<string, AudioBuffer>();
    const controller = new AbortController();
    let disposed = false;
    const ready = Promise.allSettled(
        Object.entries(SAMPLE_NOTES).flatMap(([instrument, notes]) =>
            Object.keys(notes).map(async (name) => {
                const file = new URL(`./samples/${instrument}-${name}.mp3`, import.meta.url);
                const response = await fetch(file, { signal: controller.signal });
                if (!response.ok) throw new Error(`Sample ${instrument}-${name}: ${response.status}`);
                const decoded = await context.decodeAudioData(await response.arrayBuffer());
                if (!disposed) bank.set(`${instrument}-${name}`, decoded);
            })
        )
    );

    return {
        bank,
        ready,
        dispose() {
            disposed = true;
            controller.abort();
            bank.clear();
        },
    };
}
