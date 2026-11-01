import { createBanks } from './banks.ts';
import { ambientBed } from './ambient.ts';
import { createRng, midiHz } from './dsp.ts';
import { createKitGraph, PITCHED_BANKS, STRIP_OF } from './graph.ts';
import { oneShot, pitchedRef } from './oneshot.ts';
import { bassVoice, fluteVoice, padVoice, riserVoice } from './sustained.ts';
import { sfxVoice } from './sfx.ts';
import { createWaveSetter } from './waves.ts';
import type { KitContext, PlayParams, SfxParams, Voice } from './types.ts';

// The voices that take a pitch list or a duration rather than a bank sample, keyed by name.
function sustainedVoices(k: KitContext) {
    return new Map<string, (p: PlayParams, velocity: number) => Voice | null>([
        [
            'pad',
            (p, velocity) =>
                p.notes && p.duration !== undefined
                    ? padVoice(k, {
                          when: p.when,
                          notes: p.notes,
                          duration: p.duration,
                          velocity,
                          attack: p.attack,
                          release: p.release,
                          bright: p.bright,
                      })
                    : null,
        ],
        [
            'bass',
            (p, velocity) =>
                p.midi !== undefined
                    ? bassVoice(k, { when: p.when, midi: p.midi, duration: p.duration ?? 0.4, velocity })
                    : null,
        ],
        [
            'flute',
            (p, velocity) =>
                p.midi !== undefined
                    ? fluteVoice(k, {
                          when: p.when,
                          midi: p.midi,
                          duration: p.duration ?? 0.5,
                          velocity,
                          detune: (k.rng() - 0.5) * 10,
                      })
                    : null,
        ],
        [
            'riser',
            (p, velocity) =>
                p.duration !== undefined ? riserVoice(k, { when: p.when, duration: p.duration, velocity }) : null,
        ],
    ]);
}

const bankHold = (name: string, duration: number) =>
    name === 'bell'
        ? duration * 1.5 + 0.5
        : name === 'kalimba'
          ? duration * 1.5 + 0.3
          : Math.min(1.6, Math.max(0.45, duration * 1.8));

export function createKit(
    context: BaseAudioContext,
    { music, effects, ambient, bpm = 96 }: { music: AudioNode; effects: AudioNode; ambient: AudioNode; bpm?: number }
) {
    const graph = createKitGraph(context, { music, effects, bpm });
    const { banks, drums, white, pinkA, pinkB } = createBanks(context, context.sampleRate);
    const k: KitContext = {
        context,
        ambient,
        strips: graph.strips,
        fxStrip: graph.fxStrip,
        banks,
        drums,
        white,
        pinkA,
        pinkB,
        rng: createRng(90210),
        setWave: createWaveSetter(context),
    };

    const sustained = sustainedVoices(k);

    // The music instruments. `p.destination` is optional (stingers and ambience route elsewhere).
    function play(name: string, p: PlayParams): Voice | null {
        const { velocity = 0.5 } = p;
        const stripName = STRIP_OF[name];
        const destination = p.destination ?? (stripName === undefined ? undefined : graph.strips[stripName]);
        if (!destination || !(velocity > 0)) return null;
        if (PITCHED_BANKS.includes(name)) return playPitched(name, p, velocity, destination);
        const handler = sustained.get(name);
        if (handler) return handler(p, velocity);
        return playDrum(name, p, velocity, destination);
    }

    function playPitched(name: string, p: PlayParams, velocity: number, destination: AudioNode): Voice | null {
        if (p.midi === undefined) return null;
        const reference = pitchedRef(banks, name, p.midi);
        return oneShot(k, reference, {
            when: p.when,
            hz: midiHz(p.midi),
            velocity,
            hold: p.hold ?? bankHold(name, p.duration ?? 0.4),
            destination,
            detune: (k.rng() - 0.5) * 8,
        });
    }

    function playDrum(name: string, p: PlayParams, velocity: number, destination: AudioNode): Voice | null {
        const drum = drums[name];
        if (!drum) return null;
        const pitchedDrum = name === 'wood' || name === 'tom';
        const hz = pitchedDrum && p.midi ? midiHz(p.midi) : 0;
        const jitter = name === 'hat' || name === 'shaker' || name === 'snare' ? 1 + (k.rng() - 0.5) * 0.05 : 1;
        return oneShot(k, drum, { when: p.when, hz: hz || drum.hz * jitter, velocity, release: 0.04, destination });
    }

    return {
        strips: graph.strips,
        play,
        sfx: (kind: string, p: SfxParams): Voice => sfxVoice(k, kind, p),
        ambientBed: (type: string, options: { when: number; level?: number }): Voice => ambientBed(k, type, options),
        banks,
        drums,
        setTempo(nextBpm: number, now: number) {
            graph.delay.delayTime.setTargetAtTime((0.75 * 60) / nextBpm, now, 0.05);
        },
        dispose() {
            for (const node of graph.owned) {
                try {
                    node.disconnect();
                } catch {
                    /* Already disconnected. */
                }
            }
            graph.owned.length = 0;
            for (const name of Object.keys(banks)) delete banks[name];
        },
    };
}
