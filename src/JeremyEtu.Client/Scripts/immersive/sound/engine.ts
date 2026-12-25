// One audio context, a bus for the music, one for the effects, and a compressor behind them.
import { reportIgnoredError } from '../report.ts';
import type { AudioSettings, Bus } from './types.ts';

interface Graph {
    context: AudioContext;
    music: GainNode;
    sfx: GainNode;
}

let graph: Graph | null = null;

function createGraph(): Graph {
    const context = new AudioContext();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 16;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.2;
    compressor.connect(context.destination);
    const master = context.createGain();
    master.gain.value = 0.82;
    master.connect(compressor);
    const music = context.createGain();
    const sfx = context.createGain();
    music.connect(master);
    sfx.connect(master);
    return { context, music, sfx };
}

/** Null when the player has turned the sound off. The browser may have put the context to sleep: this wakes it up. */
export function openBus(settings: AudioSettings, name: 'music' | 'sfx'): Bus | null {
    if (!settings.soundEnabled) return null;
    graph ??= createGraph();
    const { context } = graph;
    if (context.state === 'suspended') {
        void context.resume().catch((error) => reportIgnoredError('audio.resume', error));
    }
    applyVolumes(settings);
    return { context, output: graph[name] };
}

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
