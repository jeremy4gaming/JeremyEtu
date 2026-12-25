// The recorded notes of the instruments. The others are the nearest recording, played faster or slower.
import type { Timbre } from './instruments.ts';

type Instrument = 'trumpet' | 'french-horn' | 'flute' | 'violin' | 'cello' | 'harp';

export interface Sample {
    readonly buffer: AudioBuffer;
    /** The note that was recorded. */
    readonly root: number;
}
export type SampleBank = ReadonlyMap<string, AudioBuffer>;

/** As MIDI numbers, under the name that the file has after its instrument. */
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

/** In semitones. Further from its recording, a note would lose its timbre. */
const REACH = 10;

/** Whether a recording reaches this note, loaded or not. */
export function isRecorded(timbre: Timbre, note: number) {
    const instrument = RECORDED[timbre];
    return !!instrument && Object.values(SAMPLE_NOTES[instrument]).some((root) => Math.abs(note - root) <= REACH);
}

export function nearestSample(timbre: Timbre, note: number, bank: SampleBank) {
    const instrument = RECORDED[timbre];
    if (!instrument) return null;
    let nearest: Sample | null = null;
    for (const [name, root] of Object.entries(SAMPLE_NOTES[instrument])) {
        const buffer = bank.get(`${instrument}-${name}`);
        const distance = Math.abs(note - root);
        if (buffer && distance <= REACH && (!nearest || distance < Math.abs(note - nearest.root)))
            nearest = { buffer, root };
    }
    return nearest;
}

/** The bank fills up while the music plays. A recording that never comes leaves its notes to the synth. */
export function loadSamples(context: BaseAudioContext) {
    const bank = new Map<string, AudioBuffer>();
    const controller = new AbortController();
    const load = async (key: string) => {
        const response = await fetch(new URL(`./samples/${key}.mp3`, import.meta.url), { signal: controller.signal });
        if (response.ok) bank.set(key, await context.decodeAudioData(await response.arrayBuffer()));
    };
    for (const [instrument, notes] of Object.entries(SAMPLE_NOTES))
        for (const name of Object.keys(notes)) load(`${instrument}-${name}`).catch(() => {});
    return { bank: bank as SampleBank, dispose: () => controller.abort() };
}
