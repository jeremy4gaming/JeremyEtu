// Niveaux de la musique : scénarios du score joués sur le graphe enregistreur, puis mesurés.
import { createMusic } from '../../Scripts/journey/Music.ts';
import { SAMPLE_NOTES } from '../../Scripts/journey/InstrumentSamples.ts';
import { recordingContext } from './journey-audio-levels-graph.ts';
import type { MockNode, RecordingContext } from './journey-audio-levels-graph.ts';
import { waveFactor, kWeight, noiseRms } from './journey-audio-levels-noise.ts';
import { DEFAULT_VOLUMES, MASTER, db, makeupDb, measure } from './journey-audio-levels-measure.ts';
import type { Component, LevelRow, Volumes } from './journey-audio-levels-measure.ts';
import { required } from '../../Scripts/shared/required.ts';

export type MusicHandle = ReturnType<typeof createMusic>;
export interface MusicExtra {
    at: number;
    run: (music: MusicHandle) => void;
    range?: [number, number];
}
export interface MusicRunOptions {
    speed: number;
    level: number;
    seconds?: number;
    extra?: MusicExtra | null;
    flow?: number;
    storm?: [number, number] | null;
}
export interface MusicRun {
    layers: Map<string, Component[]>;
    all: Component[];
    cue: Component[];
    start: number;
    seconds: number;
    makeup: number;
}

// Measured with afconvert + a 300 ms sliding RMS (peak 0.707 for all files).
const SAMPLE_RMS: Record<string, [number, number]> = {
    'cello-C2': [0.301, 3.82],
    'cello-C3': [0.309, 3.1],
    'cello-C4': [0.305, 3.29],
    'flute-A5': [0.328, 7.34],
    'flute-C5': [0.298, 7.59],
    'flute-E5': [0.321, 8.1],
    'french-horn-C4': [0.345, 14.28],
    'french-horn-D5': [0.39, 8.19],
    'french-horn-F3': [0.269, 12.26],
    'harp-C3': [0.302, 8.96],
    'harp-C5': [0.115, 7.01],
    'harp-D4': [0.216, 10.89],
    'trumpet-As4': [0.191, 6.36],
    'trumpet-C4': [0.195, 4.6],
    'trumpet-D5': [0.323, 5.64],
    'trumpet-F4': [0.229, 5.54],
    'trumpet-F5': [0.311, 5.71],
    'violin-C4': [0.268, 13.23],
    'violin-C5': [0.279, 14.16],
    'violin-E5': [0.204, 13.41],
};

const SAMPLE_ROOTS: Record<string, number> = Object.fromEntries(
    Object.entries(SAMPLE_NOTES).flatMap(([instrument, notes]) =>
        Object.entries(notes).map(([name, root]) => [`${instrument}-${name}`, root])
    )
);

// Layers are recognised from the pans the scheduler gives them.
type LayerRule = [matches: (timbre: string, pan: number, volume: number) => boolean, layer: string];

const near = (pan: number, value: number) => Math.abs(pan - value) < 1e-6;
// Règles dans l'ordre d'origine : la première qui correspond nomme la couche.
const LAYER_RULES: LayerRule[] = [
    [(timbre) => timbre === 'noise', 'percussion'],
    [
        (timbre, pan) => timbre === 'strings' && (near(pan, -0.55) || near(pan, 0) || near(pan, 0.55)),
        'pads (3 violins)',
    ],
    [(timbre, pan) => timbre === 'strings' && near(pan, -0.5), 'L2 descant'],
    // Flow V4 layers (pans from Music.js FLOW_PLUCK_PAN / FLOW_PAD_PANS).
    [(timbre, pan) => timbre === 'strings' && (near(pan, -0.72) || near(pan, 0.08) || near(pan, 0.72)), 'flow pad'],
    [(_timbre, pan) => near(pan, 0.28) || near(pan, -0.28), 'flow arpeggio'],
    [(timbre, pan) => timbre === 'cello' && near(pan, -0.12), 'storm ostinato'],
    [(timbre, pan) => timbre === 'cello' && near(pan, -0.4), 'cello root'],
    [(timbre) => timbre === 'bass', 'bass'],
    [(timbre, pan) => timbre === 'harp' && near(pan, -0.38), 'harp offbeats'],
    [(timbre, pan) => timbre === 'harp' && near(pan, 0.42), 'L1 arpeggio'],
    [(_timbre, pan) => near(pan, 0.2), 'lead'],
    [(_timbre, pan) => near(pan, 0.62), 'L2 fills'],
    [(_timbre, pan, volume) => near(pan, -0.35) && volume < 0.04, 'speed counter'],
];

function musicLayer(timbre: string, pan: number, volume: number) {
    return LAYER_RULES.find(([matches]) => matches(timbre, pan, volume))?.[1] ?? 'flourish/other';
}

interface SampleTag {
    name: string;
    rms: number;
}
type SampleTags = Map<object, SampleTag>;
interface Classified {
    timbre: string;
    factor: number;
    volume: number;
    pan: number;
}

const SAMPLE_TIMBRES: Record<string, string> = { violin: 'strings', 'french-horn': 'horn' };
// Mélanges de partiels des voix de synthèse, reconnus à leurs gains.
const PARTIAL_TIMBRES: Record<string, string> = {
    '0.520,0.240,0.110': 'strings',
    '0.480,0.320,0.150': 'horn',
    '0.830,0.100,0.035': 'flute',
    '0.800,0.180': 'bass',
};

function sampleFetch(tags: SampleTags) {
    return (async (url: unknown) => {
        const name = String(url).split('/').pop()!.replace('.mp3', '');
        const [rms, duration] = SAMPLE_RMS[name] ?? [0.3, 3];
        const decoded = { duration, numberOfChannels: 1 };
        tags.set(decoded, { name, rms });
        return { ok: true, arrayBuffer: async () => ({ decoded }) };
    }) as unknown as typeof fetch;
}

// Crée le score avec une banque d'échantillons étiquetée par nom de fichier (sans réseau).
function createScore(context: RecordingContext, biome: string, tags: SampleTags): MusicHandle {
    const previousFetch = globalThis.fetch;
    globalThis.fetch = sampleFetch(tags);
    const music = createMusic(context as unknown as AudioContext, context.destination as unknown as AudioNode, biome);
    globalThis.fetch = previousFetch;
    return music;
}

function sampledVoice(envelope: MockNode, panner: MockNode, input: MockNode, tag: SampleTag): Classified {
    const instrument = tag.name.replace(/-[A-G]s?\d$/, '');
    const root = required(SAMPLE_ROOTS[tag.name], `SAMPLE_ROOTS[${tag.name}]`);
    return {
        timbre: SAMPLE_TIMBRES[instrument] ?? instrument,
        factor: tag.rms * kWeight(440 * 2 ** ((root - 69) / 12) * input.playbackRate.value),
        volume: Math.max(...envelope.gain.events.map((event) => event[1] ?? 0)) / 1.7,
        pan: panner.pan.value,
    };
}

function synthTimbre(filter: MockNode, oscillators: (MockNode | undefined)[]): string {
    const amounts = filter.inputs.map((partial) => partial.gain.value.toFixed(3)).join(',');
    // 0.750/0.220 : harpe si l'oscillateur est un sinus, sinon trompette.
    if (amounts === '0.750,0.220') return oscillators[0]?.type === 'sine' ? 'harp' : 'trumpet';
    const timbre = PARTIAL_TIMBRES[amounts] ?? 'synth';
    return timbre === 'strings' && filter.frequency.value === 650 ? 'cello' : timbre;
}

function synthVoice(envelope: MockNode, panner: MockNode, filter: MockNode): Classified {
    const oscillators = filter.inputs.map((partial) => partial.inputs[0]);
    const factor = Math.sqrt(
        filter.inputs.reduce(
            (sum, partial, partialIndex) =>
                sum +
                (partial.gain.value *
                    waveFactor(oscillators[partialIndex]?.type) *
                    kWeight(oscillators[partialIndex]?.frequency.events[0]?.[1] ?? 440)) **
                    2,
            0
        )
    );
    return {
        timbre: synthTimbre(filter, oscillators),
        factor,
        volume: Math.max(...envelope.gain.events.map((event) => event[1] ?? 0)),
        pan: panner.pan.value,
    };
}

function classifyEnvelope(envelope: MockNode, bus: MockNode, tags: SampleTags): Classified | null {
    const next = envelope.outputs[0];
    const input = envelope.inputs[0];
    if (next?.kind === 'panner' && input?.kind === 'buffer' && tags.has(input.buffer!)) {
        return sampledVoice(envelope, next, input, tags.get(input.buffer!)!);
    }
    if (next?.kind === 'panner' && input?.kind === 'filter') return synthVoice(envelope, next, input);
    if (next === bus && input?.kind === 'filter' && input.inputs[0]?.kind === 'buffer') {
        return {
            timbre: 'noise',
            factor: noiseRms(input.type, input.frequency.value, input.Q.value),
            volume: 0,
            pan: 0,
        };
    }
    return null;
}

// Fait avancer le score à 60 Hz ; `extra` n'est joué qu'une fois, `at` secondes après le départ.
function advance(
    context: RecordingContext,
    music: MusicHandle,
    speed: number,
    seconds: number,
    extra: MusicExtra | null
) {
    const start = context.currentTime;
    for (let time = start; time < start + seconds; time += 1 / 60) {
        context.currentTime = time;
        music.update(speed, false, false);
        if (extra && extra.range === undefined && time - start >= extra.at) {
            const first = context.nodes.length;
            extra.run(music);
            extra.range = [first, context.nodes.length];
        }
    }
    return start;
}

function collectLayers(context: RecordingContext, bus: MockNode, tags: SampleTags, extra: MusicExtra | null) {
    const layers = new Map<string, Component[]>();
    const all: Component[] = [];
    const cue: Component[] = [];
    for (const [index, envelope] of context.nodes.entries()) {
        if (envelope.kind !== 'gain' || !envelope.gain.events.length) continue;
        const found = classifyEnvelope(envelope, bus, tags);
        if (!found) continue;
        const component: Component = { param: envelope.gain, factor: found.factor };
        all.push(component);
        if (extra?.range && index >= extra.range[0] && index < extra.range[1]) cue.push(component);
        const layer = musicLayer(found.timbre, found.pan, found.volume);
        if (!layers.has(layer)) layers.set(layer, []);
        layers.get(layer)!.push(component);
    }
    return { layers, all, cue };
}

async function musicRun(
    biome: string,
    { speed, level, seconds = 12, extra = null, flow = 0, storm = null }: MusicRunOptions
): Promise<MusicRun> {
    const context = recordingContext();
    const tags: SampleTags = new Map();
    const music = createScore(context, biome, tags);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    const bus = context.nodes.find((node) => node.kind === 'gain' && node.outputs[0]?.kind === 'compressor')!;
    const { threshold, knee, ratio } = required(bus.outputs[0], 'bus.outputs[0]');
    const makeup = makeupDb(threshold.value, knee.value, ratio.value);
    music.start();
    music.setIntensity(level);
    music.setFlow(flow);
    if (storm) music.setStorm(storm[0], storm[1]);
    const start = advance(context, music, speed, seconds, extra);
    const { layers, all, cue } = collectLayers(context, bus, tags, extra);
    music.dispose();
    return { layers, all, cue, start, seconds, makeup };
}

// Music bus 0.76 (Music.js) -> compressor (its fixed makeup, about +4 dB, is
// included; the knee only trims the loudest peaks) -> music bus (volume) ->
// master.
export async function musicLevels(volumes: Volumes = DEFAULT_VOLUMES): Promise<LevelRow[]> {
    const probe = await musicRun('aube-des-dunes', { speed: 7, level: 0, seconds: 0.1 });
    const scale = 0.76 * 10 ** (probe.makeup / 20) * volumes.music * MASTER * volumes.master;
    const rows: LevelRow[] = [];
    const scenarios: [string, string, MusicRunOptions][] = [
        ['calm L0 speed 7', 'aube-des-dunes', { speed: 7, level: 0 }],
        ['combo L2 speed 20', 'aube-des-dunes', { speed: 20, level: 2 }],
        ['arches L2 speed 20', 'arches-de-lune', { speed: 20, level: 2 }],
        ['jardins L2 speed 20', 'jardins-du-ciel', { speed: 20, level: 2 }],
        // Flow V4: Flow III at Flow speed, and the storm's last chance (tone and lead dip, ostinato, heartbeat).
        ['flow III speed 44', 'aube-des-dunes', { speed: 44, level: 2, flow: 3 }],
        ['storm last chance L2 speed 20', 'aube-des-dunes', { speed: 20, level: 2, storm: [1, 2] }],
    ];
    for (const [label, biome, options] of scenarios) {
        const run = await musicRun(biome, options);
        const from = run.start + 1,
            to = run.start + run.seconds - 0.5;
        const total = measure(run.all, from, to, scale, 0.004);
        rows.push({
            group: 'music',
            name: `full mix · ${label}`,
            role: 'music',
            rms: db(total.rms),
            peak: db(total.peak),
        });
        if (
            label.startsWith('combo') ||
            label.startsWith('calm') ||
            label.startsWith('flow') ||
            label.startsWith('storm')
        ) {
            for (const [layer, components] of [...run.layers].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) {
                const level = measure(components, from, to, scale, 0.004);
                rows.push({
                    group: 'music',
                    name: `${layer} · ${label}`,
                    role: 'music layer',
                    rms: db(level.rms),
                    peak: db(level.peak),
                });
            }
        }
    }
    // Stings and accent, measured over a running calm score.
    const cues: [string, (music: MusicHandle) => void][] = [
        ['sting comboBank', (m) => m.sting('comboBank')],
        ['sting wipeout', (m) => m.sting('wipeout')],
        ['accent (horn)', (m) => m.accent()],
    ];
    for (const [label, run] of cues) {
        const withCue = await musicRun('aube-des-dunes', { speed: 7, level: 0, seconds: 4, extra: { at: 2, run } });
        const level = measure(withCue.cue, withCue.start + 1.9, withCue.start + 4, scale, 0.004);
        rows.push({ group: 'music', name: label, role: 'music cue', rms: db(level.rms), peak: db(level.peak) });
    }
    return rows;
}
