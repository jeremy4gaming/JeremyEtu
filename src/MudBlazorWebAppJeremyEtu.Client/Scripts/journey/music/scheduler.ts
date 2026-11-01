import type { Engine } from './engine.ts';
import { advanceIntensity } from './intensity.ts';
import { FLOW_ARP, FLOW_PAD_PANS, FLOW_PLUCK_PAN } from './shapes.ts';
import { scoreAt, toneAt, type StepEvent } from './score.ts';
import { advanceTransition } from './transition.ts';
import type { PendingStep } from './types.ts';
import { required } from '../../shared/required.ts';

const BASS_DOWNBEAT = 0.104;
const BASS_OFFBEAT = 0.067;
const DESCANT_VOLUME = 0.026;

export function update(e: Engine, speed: number, airborne: boolean, muted: boolean) {
    if (!e.running || e.paused) return;
    if (muted && !e.wasMuted) e.voices.silence();
    e.wasMuted = muted;
    if (e.coda) return; // the score has resolved: no further steps
    if (e.nextTime < e.context.currentTime - 0.2) e.nextTime = e.context.currentTime + 0.02;
    while (e.pending.length && required(e.pending[0], 'pending[0]').time < e.context.currentTime) e.pending.shift();
    while (e.nextTime < e.context.currentTime + 0.17) scheduleStep(e, speed, airborne, muted);
}

function scheduleStep(e: Engine, speed: number, airborne: boolean, muted: boolean) {
    const entry: PendingStep = {
        step: e.step,
        time: e.nextTime,
        level: e.level,
        levelStep: e.levelStep,
        direction: e.direction,
        urgent: e.urgent,
        mixPulse: e.mixPulse,
        mixBright: e.mixBright,
        mixDrums: e.mixDrums,
        mixArp: e.mixArp,
        mixPad: e.mixPad,
        mixOstinato: e.mixOstinato,
        mixHeart: e.mixHeart,
        theme: e.theme,
        biomeId: e.biomeId,
        origin: e.origin,
        transition: e.transition,
        sounding: e.theme,
        local: 0,
    };
    e.pending.push(entry);
    advanceTransition(e);
    advanceIntensity(e);
    const local = e.step - e.origin;
    entry.sounding = e.theme;
    entry.local = local;
    const event = scoreAt(e.theme, local, speed);
    const pulse = e.transition === null ? event.pulse : 60 / (e.cueTempo + event.intensity * 22) / 2;
    // Everything but the pads, cello, bass, harp offbeats and brush thins out during a transition.
    const keep = 1 - e.cueThin;
    e.lastPulse = pulse;
    if (!muted) playStep(e, event, pulse, keep, airborne);
    e.step++;
    e.nextTime += pulse;
}

function playStep(e: Engine, ev: StepEvent, pulse: number, keep: number, airborne: boolean) {
    const at = e.nextTime;
    playBed(e, ev, pulse, airborne, at);
    if (keep > 0.001) playLead(e, ev, pulse, keep, at);
    if (ev.beat === 2 || ev.beat === 6) e.voices.percussion(at, 'brush', 0.043 + ev.intensity * 0.009);
    // The phrase-end flourish only plays in a settled score.
    if (keep > 0.999 && ev.bar % 8 === 7 && ev.beat === 6) playFlourish(e, ev, pulse, at);
    playIntensityLayers(e, ev, pulse, keep, at);
    playFlowLayers(e, ev, pulse, keep, at);
}

// Fond : pads et violoncelle sur le temps fort, basse, offbeats de harpe.
function playBed(e: Engine, ev: StepEvent, pulse: number, airborne: boolean, at: number) {
    const { play } = e.voices;
    const { beat, chord } = ev;
    if (beat === 0) {
        for (const [index, chordNote] of chord.slice(2).entries()) {
            play(chordNote, at, pulse * 7.2, 'strings', 0.014, (index - 1) * 0.55);
        }
        play(toneAt(chord, 0), at, pulse * 5.5, 'cello', 0.018, -0.4);
    }
    if (beat % 2 === 0 || beat === 7) {
        play(ev.bassNote, at, pulse * 1.55, 'bass', beat === 0 || beat === 4 ? BASS_DOWNBEAT : BASS_OFFBEAT, -0.25);
    }
    if (beat % 2 === 1) play(ev.rhythmNote + (airborne ? 12 : 0), at, pulse * 0.64, 'harp', 0.058, -0.38);
}

// Mélodie, contre-chant et percussions du rythme de base.
function playLead(e: Engine, ev: StepEvent, pulse: number, keep: number, at: number) {
    const { play, percussion } = e.voices;
    const { beat, intensity, chord } = ev;
    if (ev.note !== null) {
        play(
            ev.note,
            at,
            pulse * (beat % 2 ? 0.85 : 1.4),
            e.theme.lead,
            (0.053 + intensity * 0.016) * keep * e.shape.lead * e.stormTarget.lead,
            0.2
        );
    }
    if ((beat === 3 || beat === 7) && intensity > 0.24) {
        play(
            toneAt(chord, 3) + 12,
            at,
            pulse * 0.88,
            e.theme.counter,
            (0.024 + intensity * 0.012) * keep * e.shape.sparse * e.stormTarget.lead,
            -0.35
        );
    }
    if (beat === 0 || beat === 4) percussion(at, 'timpani', (0.09 + intensity * 0.025) * keep);
    if (beat % 2 === 1) percussion(at, 'shaker', (0.012 + intensity * 0.006) * keep * e.shape.sparse);
}

function playFlourish(e: Engine, ev: StepEvent, pulse: number, at: number) {
    for (const [index, chordNote] of ev.chord.slice(2).entries()) {
        e.voices.play(chordNote + 12, at + index * 0.045, pulse * 2, 'horn', 0.025, (index - 1) * 0.35);
    }
}

// Intensity layers: volumes carry the crossfade, so each note keeps its own
// envelope and a change can never click. A full weather mood (drizzle) lets
// the harp arpeggio in on its own.
function playIntensityLayers(e: Engine, ev: StepEvent, pulse: number, keep: number, at: number) {
    const { play, percussion } = e.voices;
    const pulseMix = e.mixPulse * keep;
    const arpeggioMix = (e.mixPulse > e.shape.arpeggio ? e.mixPulse : e.shape.arpeggio) * keep;
    const brightMix = e.mixBright * keep;
    if (arpeggioMix > 0.001 && ev.arpeggio !== null) {
        play(ev.arpeggio, at, pulse * 0.9, 'harp', 0.036 * arpeggioMix, 0.42);
        if (pulseMix > 0.001) percussion(at, 'shaker', 0.008 * pulseMix);
    }
    if (brightMix > 0.001) {
        if (ev.descant !== null) play(ev.descant, at, pulse * 3.6, 'strings', DESCANT_VOLUME * brightMix, -0.5);
        if (ev.fill !== null) {
            play(
                ev.fill,
                at,
                pulse * 0.8,
                e.theme.counter,
                0.028 * brightMix * e.shape.sparse * e.stormTarget.lead,
                0.62
            );
        }
    }
}

// Flow V4: the Flow layer (thinned by transitions like the other layers) and
// the storm's tension (never thinned: the threat does not wait for the music).
function playFlowLayers(e: Engine, ev: StepEvent, pulse: number, keep: number, at: number) {
    const drums = e.mixDrums * keep;
    const arp = e.mixArp * keep;
    const pad = e.mixPad * keep;
    if (drums > 0.001) playFlowKit(e, ev, pulse, drums, at);
    if (arp > 0.001) playFlowPluck(e, ev, pulse, arp, at);
    if (pad > 0.001 && ev.beat === 0) playFlowPad(e, ev, pulse, pad, at);
    playStormTension(e, ev, pulse, at);
}

function playFlowKit(e: Engine, ev: StepEvent, pulse: number, drums: number, at: number) {
    const { percussion, thump } = e.voices;
    percussion(at, 'hat', 0.02 * drums);
    percussion(at + pulse / 2, 'hat', 0.011 * drums);
    if (e.flowTarget.thumps && (ev.beat === 3 || ev.beat === 6)) thump(at, 0.085 * drums);
}

function playFlowPluck(e: Engine, ev: StepEvent, pulse: number, arp: number, at: number) {
    const { play } = e.voices;
    const [first, second] = flowPluckIndices(ev.beat);
    play(toneAt(ev.chord, first) + 12, at, pulse * 0.42, 'pluck', 0.036 * arp, -FLOW_PLUCK_PAN);
    play(toneAt(ev.chord, second) + 12, at + pulse / 2, pulse * 0.42, 'pluck', 0.028 * arp, FLOW_PLUCK_PAN);
}

// The two chord indices of the flow pluck on a beat (FLOW_ARP has one pair per beat).
function flowPluckIndices(beat: number): [number, number] {
    const [first, second] = required(FLOW_ARP[beat], 'FLOW_ARP[beat]');
    return [required(first, 'FLOW_ARP[beat][0]'), required(second, 'FLOW_ARP[beat][1]')];
}

function playFlowPad(e: Engine, ev: StepEvent, pulse: number, pad: number, at: number) {
    const { play } = e.voices;
    for (let index = 0; index < 3; index++) {
        play(
            toneAt(ev.chord, index + 2) + 12,
            at,
            pulse * 7.4,
            'strings',
            0.0145 * pad,
            required(FLOW_PAD_PANS[index], 'FLOW_PAD_PANS[index]')
        );
    }
}

function playStormTension(e: Engine, ev: StepEvent, pulse: number, at: number) {
    const { play, thump } = e.voices;
    const { beat, chord } = ev;
    if (e.mixOstinato > 0.001) {
        const accented = beat === 0 || beat === 3 || beat === 6;
        play(toneAt(chord, 0), at, pulse * 0.5, 'cello', (accented ? 0.026 : 0.014) * e.mixOstinato, -0.12);
    }
    if (e.mixHeart > 0.001 && (beat === 0 || beat === 4)) {
        thump(at, 0.11 * e.mixHeart, 70);
        thump(at + pulse * 0.62, 0.07 * e.mixHeart, 62);
    }
}
