import { createBanks } from './banks.ts';
import { ambientBed } from './ambient.ts';
import { createRng, midiHz } from './dsp.ts';
import { createKitGraph, STRIP_OF } from './graph.ts';
import { oneShot, pitchedRef } from './oneshot.ts';
import { bassVoice, padVoice, riserVoice } from './sustained.ts';
import { fluteVoice, reedVoice, synthVoice } from './leads.ts';
import { sfxVoice } from './sfx.ts';
import { createWaveSetter } from './waves.ts';
import type { KitContext, PitchedRef, PlayParams, SfxParams, Voice } from './types.ts';

type Lead = (
    k: KitContext,
    p: {
        when: number;
        midi: number;
        duration: number;
        velocity: number;
        detune?: number;
        destination?: AudioNode | undefined;
    }
) => Voice;
const LEADS: Record<string, Lead> = { flute: fluteVoice, reed: reedVoice, synth: synthVoice };

// The voices that take a pitch list or a duration rather than a bank sample, keyed by name.
function sustainedVoices(k: KitContext) {
    const voices = new Map<string, (p: PlayParams, velocity: number) => Voice | null>([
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
                          tone: p.tone,
                      })
                    : null,
        ],
        [
            'bass',
            (p, velocity) =>
                p.midi !== undefined
                    ? bassVoice(k, { when: p.when, midi: p.midi, duration: p.duration ?? 0.4, velocity, tone: p.tone })
                    : null,
        ],
        [
            'riser',
            (p, velocity) =>
                p.duration !== undefined ? riserVoice(k, { when: p.when, duration: p.duration, velocity }) : null,
        ],
    ]);
    for (const [name, lead] of Object.entries(LEADS))
        voices.set(name, (p, velocity) =>
            p.midi !== undefined
                ? lead(k, {
                      when: p.when,
                      midi: p.midi,
                      duration: p.duration ?? 0.5,
                      velocity,
                      detune: (k.rng() - 0.5) * 10,
                      destination: p.destination,
                  })
                : null
        );
    return voices;
}

// How long a struck or plucked note is left to ring past its written length.
const RING: Record<string, [number, number]> = {
    bell: [1.5, 0.5],
    glass: [1.4, 0.4],
    vibes: [1.4, 0.4],
    kalimba: [1.5, 0.3],
    musicbox: [1.5, 0.35],
    harp: [1.6, 0.3],
};
const JITTERED = new Set(['hat', 'openHat', 'shaker', 'snare', 'clap']);
const bankHold = (name: string, duration: number) => {
    const ring = RING[name];
    return ring ? duration * ring[0] + ring[1] : Math.min(1.6, Math.max(0.45, duration * 1.8));
};

export function createKit(
    context: BaseAudioContext,
    { music, effects, ambient, bpm = 96 }: { music: AudioNode; effects: AudioNode; ambient: AudioNode; bpm?: number }
) {
    const graph = createKitGraph(context, { music, effects, bpm });
    const { banks, bankOf, drums, white, pinkA, pinkB } = createBanks(context, context.sampleRate);
    const k: KitContext = {
        context,
        ambient,
        strips: graph.strips,
        fxStrip: graph.fxStrip,
        bankOf,
        bassIn: graph.bassIn,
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
        const handler = sustained.get(name);
        if (handler) return handler(p, velocity);
        const bank = bankOf(name);
        if (bank) return playPitched(name, bank, p, velocity, destination);
        return playDrum(name, p, velocity, destination);
    }

    function playPitched(
        name: string,
        bank: PitchedRef[],
        p: PlayParams,
        velocity: number,
        destination: AudioNode
    ): Voice | null {
        if (p.midi === undefined) return null;
        return oneShot(k, pitchedRef(bank, p.midi), {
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
        const jitter = JITTERED.has(name) ? 1 + (k.rng() - 0.5) * 0.05 : 1;
        // The kick pushes the bass down for an instant: both stay readable in the low end.
        if (name === 'kick') {
            graph.bassIn.gain.setTargetAtTime(1 - 0.45 * Math.min(1, velocity), p.when, 0.004);
            graph.bassIn.gain.setTargetAtTime(1, p.when + 0.06, 0.07);
        }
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
            for (const sweep of graph.sweeps) {
                try {
                    sweep.stop();
                } catch {
                    /* Already stopped. */
                }
            }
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
