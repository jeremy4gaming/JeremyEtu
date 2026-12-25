// One audio context, with a bus for the music and one for the effects. A song is already mixed: only the effects go
// through a compressor.
import { reportIgnoredError } from '../report.ts';

/** Samples per second, whatever the device: a song is rendered before anything can be played. */
export const SAMPLE_RATE = 48_000;

interface AudioSettings {
    soundEnabled: boolean;
    musicVolume: number;
    sfxVolume: number;
}

/** Where a sound plays. */
export interface Bus {
    context: AudioContext;
    output: GainNode;
}

interface Graph {
    context: AudioContext;
    music: GainNode;
    sfx: GainNode;
}

let graph: Graph | null = null;

function createGraph(): Graph {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const music = context.createGain();
    music.connect(context.destination);
    const sfx = context.createGain();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.15;
    sfx.connect(compressor).connect(context.destination);
    return { context, music, sfx };
}

/** For a gesture of the player: until the first one, a browser lets nothing be heard. It may also put the sound to sleep. */
export function wakeAudio(settings: AudioSettings) {
    if (!settings.soundEnabled) return;
    graph ??= createGraph();
    applyVolumes(settings);
    if (graph.context.state === 'running') return;
    graph.context.resume().catch((error) => reportIgnoredError('audio.resume', error));
}

/** Null as long as nothing can be heard. */
export const openBus = ({ soundEnabled }: AudioSettings, name: 'music' | 'sfx'): Bus | null =>
    soundEnabled && graph?.context.state === 'running' ? { context: graph.context, output: graph[name] } : null;

export function applyVolumes({ soundEnabled, musicVolume, sfxVolume }: AudioSettings) {
    if (!graph) return;
    graph.music.gain.value = soundEnabled ? musicVolume : 0;
    graph.sfx.gain.value = soundEnabled ? sfxVolume : 0;
}

export async function closeAudio() {
    const context = graph?.context;
    graph = null;
    try {
        await context?.close();
    } catch (error) {
        reportIgnoredError('audio.close', error);
    }
}
