// The sound of a run. One context, made by the first gesture: the music, the effects and the ambience each have a bus,
// then come the master and a limiter.
import { createMusic, loadBank } from '../music.ts';
import { createSfx } from '../sfx.ts';
import { createAmbience, type Ambience } from './audio/ambience.ts';
import { setAudioBiome } from './audio/cues.ts';
import { followRun } from './audio/events.ts';
import type { JourneyState } from './state.ts';

export { updateAmbient } from './audio/ambience.ts';
export { playSfx, setAudioBiome } from './audio/cues.ts';
export { updateMusic } from './audio/music.ts';

type Bus = keyof JourneyState['volumes'];

export interface AudioGraph {
    readonly context: AudioContext;
    readonly buses: Readonly<Record<Bus, GainNode>>;
    readonly ambience: Ambience;
    readonly stopListening: () => void;
    /** Of the board, already heard in the jump under way. */
    turns: number;
}

// What goes above -6 dBFS is held under -3: the weather, the music and the effects never clip together. Web Audio adds a
// gain of its own to a compressor, (1 / curve(1))^0.6 in its specification, which makes 6 dB here: the master feeds it 6 dB
// less. The knee is hard because browsers are free to round a soft one.
const LIMITER = { threshold: -12, knee: 0, ratio: 6, attack: 0.003, release: 0.25 };
export const LIMITER_GAIN_DB = 0.6 * -LIMITER.threshold * (1 - 1 / LIMITER.ratio);
/**
 * Of each bus at full volume: a run is heard around -20 LUFS, a little under the songs of Immersive. The recordings of the
 * orchestra are louder than the effects, which are made from nothing.
 */
export const LEVELS: Readonly<Record<Bus, number>> = {
    master: 1.8 * 10 ** (-LIMITER_GAIN_DB / 20),
    music: 0.5,
    sfx: 1,
    ambient: 1,
};

const levelOf = ({ sound, volumes }: JourneyState, channel: Bus) =>
    channel === 'master' && !sound ? 0 : LEVELS[channel] * volumes[channel];

function createLimiter(context: AudioContext) {
    const limiter = context.createDynamicsCompressor();
    for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const)
        limiter[name].value = LIMITER[name];
    return limiter;
}

/** Before the first run, the page asks for it behind its menus. Nothing is downloaded for a player who does not hear it. */
export function loadOrchestra(state: JourneyState) {
    if (state.sound && state.volumes.music > 0) state.orchestra ??= loadBank();
}

/** At each start of a run: a browser only lets a gesture make a sound. */
export function initAudio(state: JourneyState) {
    loadOrchestra(state);
    if (state.audio) {
        state.audio.context.resume().catch(() => {});
        return;
    }
    const context = new AudioContext();
    const limiter = createLimiter(context);
    limiter.connect(context.destination);
    const bus = (channel: Bus, output: AudioNode) => {
        const gain = context.createGain();
        gain.gain.value = levelOf(state, channel);
        gain.connect(output);
        return gain;
    };
    const master = bus('master', limiter);
    const buses = { master, music: bus('music', master), sfx: bus('sfx', master), ambient: bus('ambient', master) };
    state.audio = {
        context,
        buses,
        ambience: createAmbience(context, buses.ambient),
        stopListening: followRun(state),
        turns: 0,
    };
    state.scoreMusic = createMusic(
        context,
        buses.music,
        (biome) => state.sfx?.setBiome(biome),
        () => state.orchestra?.bank ?? null
    );
    state.sfx = createSfx(context, buses.sfx);
    if (state.level) setAudioBiome(state, state.level.id);
}

export function setSound(state: JourneyState, enabled: boolean) {
    state.sound = enabled;
    setVolume(state, 'master', state.volumes.master);
}

/** From 0 to 1. */
export function setVolume(state: JourneyState, channel: Bus, value: number) {
    state.volumes[channel] = value;
    if (!state.audio) return;
    loadOrchestra(state);
    const { buses, context } = state.audio;
    buses[channel].gain.setTargetAtTime(levelOf(state, channel), context.currentTime, 0.035);
}

/** Closing the context stops all that it plays. */
export async function disposeAudio(state: JourneyState) {
    const { audio, orchestra, scoreMusic, sfx } = state;
    state.audio = null;
    state.orchestra = null;
    state.scoreMusic = null;
    state.sfx = null;
    orchestra?.cancel();
    audio?.stopListening();
    scoreMusic?.dispose();
    sfx?.dispose();
    await audio?.context.close().catch(() => {});
}
