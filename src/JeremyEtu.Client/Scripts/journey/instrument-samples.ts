// Compact, locally hosted instrument bank. Each note is transposed from the
// nearest recorded pitch; keep the range narrow enough to preserve the timbre.
import type { Timbre } from './music/types.ts';

type Instrument = 'trumpet' | 'french-horn' | 'flute' | 'violin' | 'cello' | 'harp';

export const SAMPLE_NOTES: Readonly<Record<Instrument, Readonly<Record<string, number>>>> = {
    trumpet: { C4: 60, F4: 65, As4: 70, D5: 74, F5: 77 },
    'french-horn': { F3: 53, C4: 60, D5: 74 },
    flute: { C5: 72, E5: 76, A5: 81 },
    violin: { C4: 60, C5: 72, E5: 76 },
    cello: { C2: 36, C3: 48, C4: 60 },
    harp: { C3: 48, D4: 62, C5: 72 },
};

const RECORDED: Readonly<Partial<Record<Timbre, Instrument>>> = {
    trumpet: 'trumpet',
    horn: 'french-horn',
    flute: 'flute',
    strings: 'violin',
    cello: 'cello',
    harp: 'harp',
};

/** The recorded pitch nearest to a note, among those that `has` accepts. Null when it is too far to keep the timbre. */
export function nearestPitch(timbre: Timbre, pitch: number, has: (key: string) => boolean = () => true) {
    const instrument = RECORDED[timbre];
    if (!instrument) return null;
    let match: { key: string; root: number } | null = null;
    for (const [name, root] of Object.entries(SAMPLE_NOTES[instrument])) {
        const key = `${instrument}-${name}`;
        if (has(key) && (!match || Math.abs(pitch - root) < Math.abs(pitch - match.root))) match = { key, root };
    }
    return match && Math.abs(pitch - match.root) <= 10 ? match : null;
}

export function nearestSample(timbre: Timbre, pitch: number, bank: ReadonlyMap<string, AudioBuffer>) {
    const match = nearestPitch(timbre, pitch, (key) => bank.has(key));
    const buffer = match ? bank.get(match.key) : undefined;
    return match && buffer ? { buffer, root: match.root } : null;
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
