// The schedule of the music: step times, synthesised voices and transitions, shared by the tests.
import assert from 'node:assert/strict';
import type { AudioRig, FakeNode } from './rig.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { THEMES } from '../../../Scripts/journey/music/themes.ts';
import { scoreAt } from '../../../Scripts/journey/music/score.ts';
import { stingLift } from '../../../Scripts/journey/music/instruments.ts';
import type { SwitchHook, Theme, Timbre } from '../../../Scripts/journey/music/types.ts';

export const themeOf = (id: string) => required(THEMES[id], `theme ${id}`);
export const transitionOf = (music: AudioRig['music']) => {
    const transition = music.getTransition();
    assert.ok(transition);
    return transition;
};
export const lastOf = <T>(items: readonly T[]): T => required(items[items.length - 1], 'last item');
export const PULSE = scoreAt(themeOf('aube-des-dunes'), 0, 7).pulse; // start at 10.05, speed 7
export const stepOf = (time: number) => Math.round((time - 10.05) / PULSE);
export const midiOf = (frequency: number) => Math.round(69 + 12 * Math.log2(frequency / 440));
export const pitchClasses = (chord: readonly number[]) => new Set(chord.map((note) => ((note % 12) + 12) % 12));
// Group synth partials into voices (oscillator -> partial -> filter -> envelope -> panner).
export interface SynthVoice {
    start: number;
    frequency: number;
    filter: FakeNode;
    panner: FakeNode;
    volume: number;
}

export function synthVoices(rig: Pick<AudioRig, 'sources'>, { pan, from = 0 }: { pan?: number; from?: number } = {}) {
    const voices = new Map<FakeNode, SynthVoice>();
    for (const item of rig.sources.slice(from)) {
        if (item.kind !== 'oscillator') continue;
        const filter = item.to?.to;
        const panner = filter?.to?.to;
        if (!panner || (pan !== undefined && Math.abs(panner.pan.value - pan) > 1e-9)) continue;
        const voice: SynthVoice = voices.get(filter) || {
            start: item.started,
            frequency: Infinity,
            filter,
            panner,
            volume: required(
                filter.to.gain.events.find((event) => event[0] === 'linear')?.[1],
                'linear envelope volume'
            ),
        };
        voice.frequency = Math.min(voice.frequency, item.frequency.value);
        voices.set(filter, voice);
    }
    return [...voices.values()].sort((a, b) => a.start - b.start);
}
export const ARPEGGIO_PAN = 0.42;
export const DESCANT_PAN = -0.5;

// Advance the audio clock like the render loop; `each` runs before every update.
export function run(
    rig: Pick<AudioRig, 'context' | 'tick' | 'music'>,
    until: number,
    each?: ((time: number) => void) | null,
    muted = false
) {
    for (let time = rig.context.currentTime + 0.05; time <= until + 1e-9; time += 0.05) {
        rig.tick(time);
        each?.(time);
        rig.music.update(7, false, muted);
    }
}
// Every step has a noise hit (timpani/brush/shaker) in the synth rig; stings and flourishes are pitched.
export const lastScheduledStep = (rig: AudioRig) =>
    stepOf(Math.max(...rig.sources.filter((item) => item.kind === 'buffer').map((item) => item.started)));
export const ARCHES = themeOf('arches-de-lune');
export const ARCHES_PULSE = scoreAt(ARCHES, 0, 7).pulse; // start at 10.05, speed 7
export const archesStep = (time: number) => Math.round((time - 10.05) / ARCHES_PULSE);
export const LEAD_PAN = 0.2;
export const FILL_PAN = 0.62;
export const AUBE = themeOf('aube-des-dunes');
export const JARDINS = themeOf('jardins-du-ciel');
export const FALAISES = themeOf('les-falaises-roses');
const PAD_PANS = [-0.55, 0, 0.55];
export const near = (a: number, b: number, epsilon = 1e-6) => Math.abs(a - b) < epsilon;

// Every synth voice with its envelope: `replayed` voices were silenced before they
// sounded (pause/mute rollback), `continuation`s are held sustains faded back in.
interface VoiceRecord {
    start: number;
    end: number;
    frequency: number;
    pan: number;
    envelope: FakeNode;
    volume: number;
}
export interface HeardVoice extends VoiceRecord {
    midi: number;
    replayed: boolean;
    continuation: boolean;
}

export function voiceList(rig: Pick<AudioRig, 'sources'>, from = 0): HeardVoice[] {
    const map = new Map<FakeNode, VoiceRecord>();
    for (const item of rig.sources.slice(from)) {
        if (item.kind !== 'oscillator') continue;
        const filter = item.to?.to;
        const envelope = filter?.to;
        const panner = envelope?.to;
        if (!panner) continue;
        let voice = map.get(filter);
        if (!voice) {
            voice = {
                start: item.started,
                end: item.stopped,
                frequency: item.frequency.value,
                pan: panner.pan.value,
                envelope,
                volume: required(
                    envelope.gain.events.find((event) => event[0] === 'linear')?.[1],
                    'linear envelope volume'
                ),
            };
            map.set(filter, voice);
        }
        voice.frequency = Math.min(voice.frequency, item.frequency.value);
        voice.end = Math.max(voice.end, item.stopped);
    }
    return [...map.values()]
        .map((voice) => ({
            ...voice,
            midi: midiOf(voice.frequency),
            replayed: voice.envelope.gain.events.some(
                ([kind, time]) => kind === 'cancel' && required(time, 'cancel time') <= voice.start + 1e-9
            ),
            continuation: voice.envelope.gain.events[0]?.[0] === 'set' && voice.envelope.gain.events[0][1] === 0,
        }))
        .sort((a, b) => a.start - b.start);
}
export const heard = (rig: Pick<AudioRig, 'sources'>) =>
    voiceList(rig).filter((voice) => !voice.replayed && !voice.continuation);
// Downbeats: start time -> sorted string-pad pitches (volume 0.014 on the three pad pans).
export interface Downbeat {
    time: number;
    pads: number[];
}

export function downbeats(voices: readonly HeardVoice[]) {
    const bars = new Map<string, Downbeat>();
    for (const voice of voices) {
        if (!near(voice.volume, 0.014, 1e-12) || !PAD_PANS.some((pan) => near(voice.pan, pan, 1e-9))) continue;
        const key = voice.start.toFixed(6);
        const bar = bars.get(key) || { time: voice.start, pads: [] };
        bar.pads = [...bar.pads, voice.midi].sort((a, b) => a - b);
        bars.set(key, bar);
    }
    return [...bars.values()];
}
export const cellos = (voices: readonly HeardVoice[]) =>
    voices.filter((voice) => near(voice.volume, 0.018, 1e-12) && near(voice.pan, -0.4, 1e-9));
export const padsOf = (theme: Theme, bar: number) => required(theme.chords[bar % 8], 'chord of bar').slice(2);
export const envelopesOf = (rig: Pick<AudioRig, 'nodes'>) =>
    rig.nodes.filter((item) => item.kind === 'gain' && item.to?.kind === 'panner');
// The heard volume at time t (peak levels of every sounding voice).
export const loudness = (voices: readonly HeardVoice[], time: number) =>
    voices.reduce((sum, voice) => (voice.start <= time && time < voice.end ? sum + voice.volume : sum), 0);
// Step times of a transition's bloom: the base tempo glides linearly over `span` steps.
export function bloomTimes(from: Theme, to: Theme, switchTime: number, count: number, span = 16) {
    let time = switchTime;
    const times = [time];
    for (let index = 0; index < count; index++) {
        const tempo = from.tempo + (to.tempo - from.tempo) * Math.min(1, index / span);
        time += 60 / tempo / 2;
        times.push(time);
    }
    return times;
}
// Starts a run, requests the transition from mid-bar 1 and returns its planned switch.
export function midRunTransition(
    rig: AudioRig,
    id: string,
    { level = 1, bars = 2, onSwitch }: { level?: number; bars?: number; onSwitch?: SwitchHook | undefined } = {}
) {
    rig.music.start();
    rig.music.setIntensity(level);
    run(rig, 12.8);
    const next = lastScheduledStep(rig) + 1;
    assert.ok(next % 8 > 0 && next < 16, 'requested mid-bar 1');
    assert.equal(rig.music.transitionTo(id, { bars, onSwitch }), true);
    let lead = bars * 8 - (next % 8);
    if (lead < 4) lead += 8;
    return { next, lead, switchStep: next + lead, switchTime: 10.05 + (next + lead) * PULSE };
}

type ScoreEvent = ReturnType<typeof scoreAt>;
// Every pitch that a voice of the theme plays belongs to the given scale.
export function assertPitchesIn(event: ScoreEvent, scale: ReadonlySet<number>) {
    for (const pitch of [event.bassNote, event.rhythmNote, event.arpeggio, event.descant, event.fill])
        assert.ok(pitch === null || scale.has(pitch % 12));
}
// Every [instrument, MIDI note] pair that a theme can ask of the sample banks.
export function sampleRanges(theme: Theme): [Timbre, number | null][] {
    const ranges: [Timbre, number | null][] = [];
    for (let step = 0; step < 64; step++) {
        const event = scoreAt(theme, step, 11);
        const { chord, beat, note } = event;
        ranges.push(
            [theme.lead, note],
            ['harp', event.rhythmNote],
            ['harp', event.rhythmNote + 12],
            ['harp', event.arpeggio],
            ['strings', event.descant],
            [theme.counter, event.fill]
        );
        if (beat === 0) {
            for (const pad of chord.slice(2)) ranges.push(['strings', pad], ['horn', pad + 12]);
            ranges.push(['cello', required(chord[0], 'chord root')]);
            // comboBank sting (with its octave lift) and wipeout sigh.
            const lift = stingLift(theme.counter, chord);
            for (const tone of chord.slice(1, 5)) ranges.push([theme.counter, tone + 12 + lift], ['harp', tone]);
        }
        if (beat === 3 || beat === 7) ranges.push([theme.counter, required(chord[3], 'chord[3]') + 12]);
    }
    for (const pitch of required(theme.chords[7], 'chords[7]').slice(2)) ranges.push(['horn', pitch + 12]);
    return ranges;
}
