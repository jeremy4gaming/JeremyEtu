import { createKit } from '../Instruments.ts';
import type { PreviewSession } from './session.ts';
import type { BusName } from './types.ts';

export const BUS_NAMES: BusName[] = ['master', 'music', 'effects', 'ambient'];

export function createGraph(context: BaseAudioContext, bpm: number) {
    const gain = () => context.createGain();
    const master = gain();
    const music = gain();
    const effects = gain();
    const ambient = gain();
    const gate = gain();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    music.connect(master);
    effects.connect(master);
    ambient.connect(master);
    master.connect(gate);
    gate.connect(limiter);
    limiter.connect(context.destination);
    const kit = createKit(context, { music, effects, ambient, bpm });
    return { master, music, effects, ambient, gate, limiter, kit };
}

export type Graph = ReturnType<typeof createGraph>;

export function applyVolumes(s: PreviewSession) {
    if (!s.context || !s.graph) return;
    for (const name of BUS_NAMES)
        s.graph[name].gain.setTargetAtTime(s.volumes[name] / 100, s.context.currentTime, 0.025);
}

export function createGraphNow(s: PreviewSession, audio: BaseAudioContext) {
    s.graph = createGraph(audio, s.score.bpm);
    applyVolumes(s);
}
