// The sound of a run. One context, made by the first gesture: music, effects and ambience each have a bus into the master,
// then a limiter. The parts are in ./audio/; this file holds the context, the master and the volumes.
import { createSfx } from '../sfx.ts';
import { createMusic } from '../music.ts';
import { followRun } from './audio/events.ts';
import { createAmbientBuffer, createWeatherLayers, loopSource } from './audio/ambience.ts';
import type { VolumeChannel } from './audio/types.ts';

export type * from './audio/types.ts';
export { updateAmbient } from './audio/ambience.ts';
export { playSfx, musicSting, musicAccent, setAudioBiome, musicResolve } from './audio/cues.ts';
export { updateMusic } from './audio/music.ts';
import type { JourneyState } from './state.ts';

// Level of the master at volume 1, and the limiter: a run usually peaks around -17 dBFS, and what goes above -6 is held
// under -3, so that weather, music and effects never clip together. Web Audio adds a makeup gain of (1 / curve(1))^0.6
// (spec § 1.19), exactly +6 dB here, so the master feeds it 6 dB less. A hard knee gives the same gain in every browser,
// the shape of a soft one is left to them.
const MASTER_LEVEL = 0.24;
export const LIMITER = Object.freeze({ threshold: -12, knee: 0, ratio: 6, attack: 0.003, release: 0.25 });
export const LIMITER_MAKEUP_DB = 0.6 * -LIMITER.threshold * (1 - 1 / LIMITER.ratio);
const MASTER_TRIM = 10 ** (-LIMITER_MAKEUP_DB / 20);

function masterGain(state: JourneyState) {
    return state.sound ? MASTER_LEVEL * MASTER_TRIM * state.volumes.master : 0;
}

function createLimiter(context: AudioContext) {
    const limiter = context.createDynamicsCompressor();
    for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const)
        limiter[name].value = LIMITER[name];
    return limiter;
}

export function initAudio(state: JourneyState) {
    if (state.audio) {
        state.audio.context.resume().catch(() => {});
        return;
    }
    const context = new AudioContext();
    const master = context.createGain();
    // Created once with the context (inside the Start gesture); mute and volume
    // stay on the master gain in front of it; disposeAudio disconnects it.
    const limiter = createLimiter(context);
    master.gain.value = masterGain(state);
    master.connect(limiter).connect(context.destination);
    const music = context.createGain(),
        sfx = context.createGain(),
        ambient = context.createGain();
    for (const [name, node] of [
        ['music', music],
        ['sfx', sfx],
        ['ambient', ambient],
    ] as Array<[VolumeChannel, GainNode]>) {
        node.gain.value = state.volumes[name];
        node.connect(master);
    }
    const { buffer, whiteEnd } = createAmbientBuffer(context);
    const wind = loopSource(context, buffer, 0, whiteEnd, 1);
    const windFilter = context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 480;
    const windLevel = context.createGain();
    windLevel.gain.value = 0;
    wind.connect(windFilter).connect(windLevel).connect(ambient);
    wind.start(0, 0);
    state.audio = {
        context,
        master,
        limiter,
        music,
        sfx,
        ambient,
        wind,
        windFilter,
        windLevel,
        weather: createWeatherLayers(context, ambient, buffer, whiteEnd, windFilter, windLevel),
        stopListening: followRun(state),
    };
    state.scoreMusic = createMusic(context, music, state.level?.id);
    state.sfx = createSfx(context, sfx);
    const levelId = state.level?.id;
    if (levelId !== undefined) state.sfx.setBiome(levelId);
}

export function setSound(state: JourneyState, enabled: boolean) {
    state.sound = enabled;
    state.audio?.master.gain.setTargetAtTime(masterGain(state), state.audio.context.currentTime, 0.03);
}

/** From 0 to 1. */
export function setVolume(state: JourneyState, channel: VolumeChannel, value: number) {
    state.volumes[channel] = value;
    if (!state.audio) return;
    const gain = channel === 'master' ? masterGain(state) : value;
    state.audio[channel].gain.setTargetAtTime(gain, state.audio.context.currentTime, 0.035);
}

export async function disposeAudio(state: JourneyState) {
    state.scoreMusic?.dispose();
    state.scoreMusic = null;
    state.sfx?.dispose();
    state.sfx = null;
    if (state.audio) {
        const { context, wind, windFilter, windLevel, ambient, sfx, music, master, limiter, weather } = state.audio;
        state.audio.stopListening();
        try {
            wind.stop();
        } catch {
            /* Already stopped. */
        }
        wind.disconnect();
        if (weather) {
            for (const source of weather.sources) {
                try {
                    source.stop();
                } catch {
                    /* Already stopped. */
                }
                source.disconnect();
            }
            for (const node of weather.nodes) node.disconnect();
        }
        windFilter.disconnect();
        windLevel.disconnect();
        ambient.disconnect();
        sfx.disconnect();
        music.disconnect();
        master.disconnect();
        limiter.disconnect();
        await context.close().catch(() => {});
    }
    state.audio = null;
}
