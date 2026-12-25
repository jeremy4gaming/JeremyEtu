// The voices of the score. A note is a take of its desk, played a little faster or slower to be in tune; it ends by
// itself, and its nodes leave the graph with it.
import { strengthOf, takesFor, type Bank, type Take } from './bank.ts';
import { DESKS, type Desk } from './desks.ts';
import type { MixBus } from './mix-bus.ts';

/** Times are in seconds, on the audio clock. */
export interface Note {
    readonly desk: Desk;
    /** As a MIDI number. Null for a drum. */
    readonly note: number | null;
    readonly at: number;
    readonly length: number;
    /** In dB. */
    readonly gain: number;
    /** Behind a veil, for the notes between two accents. */
    readonly soft?: boolean;
    /** In dB: how much louder it ends than it starts. */
    readonly grow?: number;
    /** How many of them play it together. */
    readonly players?: number;
    /** For a cymbal that rises to its beat: how long before it, whatever its recording took. */
    readonly lead?: number;
}

interface Voice {
    readonly source: AudioBufferSourceNode;
    readonly gain: GainNode;
    readonly note: Note;
    readonly take: Take;
    readonly rate: number;
    readonly level: number;
    readonly start: number;
    end: number;
}
/** A long note that a pause has cut, to be taken up again from where it was. */
export interface HeldNote extends Pick<Voice, 'note' | 'take' | 'rate' | 'level'> {
    readonly elapsed: number;
    readonly left: number;
}

const RELEASE = { held: 0.16, short: 0.09, damped: 0.25, struck: 0 } as const;
/** Of the shortest stroke. */
const STROKE = 0.16;

// How people play together: never to the millisecond, nor at the very same pitch, nor just as loud.
const LATE = 0.004;
const CENTS = 2.5;
const FORCE = 0.6;
/** Between two players of the same note. */
const APART = { seconds: 0.012, cents: 9 };
const around = (amount: number) => (Math.random() * 2 - 1) * amount;

const decibels = (gain: number) => 10 ** (gain / 20);

export type Voices = ReturnType<typeof createVoices>;

export function createVoices(context: BaseAudioContext, bus: MixBus, bank: () => Bank | null) {
    const live = new Set<Voice>();
    const turns = new Map<Desk, number>();

    /** The takes of a desk in turn. */
    function next(desk: Desk, takes: readonly Take[]) {
        const turn = turns.get(desk) ?? 0;
        turns.set(desk, turn + 1);
        return takes[turn % takes.length];
    }

    function begin(voice: Omit<Voice, 'source' | 'gain'>, buffer: AudioBuffer, offset: number, from: number) {
        const { note, take, rate, start, end } = voice;
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        source.connect(gain).connect(bus.inputOf(note.desk, note.soft ?? false));
        source.start(start, take.at + offset * rate);
        const sounding = { ...voice, source, gain };
        shape(sounding, from);
        source.stop(end + RELEASE[DESKS[note.desk].manner]);
        live.add(sounding);
        source.onended = () => {
            if (!live.delete(sounding)) return;
            source.disconnect();
            gain.disconnect();
        };
    }

    const play = (note: Note) => {
        const { desk, players = 1 } = note;
        const buffer = bank()?.get(desk);
        if (!buffer) return;
        if (desk === 'kick') bus.breathe(note.at, decibels(note.gain));
        for (let player = 0; player < players; player++) {
            const take = next(desk, takesFor(desk, note.note, player));
            if (take) begin(voiceOf(note, take, player, context.currentTime), buffer, 0, 0);
        }
    };

    /** The long notes that are heard now. One that starts right now is not: its step is still to be played. */
    const sounding = (): HeldNote[] => {
        const now = context.currentTime;
        return [...live]
            .filter(({ note, start, end }) => DESKS[note.desk].manner === 'held' && start < now && end > now + 0.05)
            .map(({ note, take, rate, level, start, end }) => ({
                note,
                take,
                rate,
                level,
                elapsed: now - start,
                left: end - now,
            }));
    };

    function pickUp({ elapsed, left, ...held }: HeldNote) {
        const buffer = bank()?.get(held.note.desk);
        const start = context.currentTime;
        if (buffer) begin({ ...held, start, end: start + left }, buffer, elapsed, 0.025);
    }

    /** The harmony changes at `at`, sooner than written: what still sounds of the old one stops there. */
    function release(at: number) {
        for (const voice of live) {
            const { note, start, end, gain, level } = voice;
            const { manner } = DESKS[note.desk];
            if (manner === 'struck' || note.note === null || note.grow || start >= at || end <= at) continue;
            voice.end = at;
            gain.gain.cancelScheduledValues(at);
            gain.gain.setValueAtTime(level, at);
            gain.gain.linearRampToValueAtTime(0, at + RELEASE[manner]);
            voice.source.stop(at + RELEASE[manner]);
        }
    }

    /** What is heard fades, in `seconds`, and what was to come never starts. The hall goes on ringing. */
    function silence(seconds: number) {
        const now = context.currentTime;
        for (const { source, gain, start } of live) {
            gain.gain.cancelScheduledValues(now);
            gain.gain.setTargetAtTime(0, now, seconds / 5);
            source.stop(start > now ? start : now + seconds);
        }
    }

    return { play, pickUp, sounding, release, silence };
}

/** When a note starts and stops, for its beat to fall where it is written. */
function voiceOf(note: Note, take: Take, player: number, now: number): Omit<Voice, 'source' | 'gain'> {
    const { desk, at, length, gain, players = 1, lead } = note;
    const { manner } = DESKS[desk];
    const apart = player - (players - 1) / 2;
    const cents = around(CENTS) + apart * APART.cents;
    const pitch = note.note === null || take.note === undefined ? 0 : note.note - take.note;
    const rate = lead ? take.lead / lead : 2 ** ((pitch + cents / 100) / 12);
    const late = around(LATE) + (player > 0 ? Math.random() * APART.seconds : 0);
    const start = Math.max(now, at + late - take.lead / rate);
    const last = start + take.seconds / rate - RELEASE[manner];
    const written = manner === 'short' ? Math.max(length * 1.15, STROKE) : length + 0.03;
    const level = decibels(gain + around(FORCE) - 10 * Math.log10(players)) * strengthOf(desk);
    return { note, take, rate, level, start, end: manner === 'struck' ? last : Math.min(at + written, last) };
}

/** `rise` is for a note that starts in its middle: a recording has an attack of its own. */
function shape({ gain: { gain }, note, level, start, end }: Voice, rise: number) {
    const { grow = 0, desk } = note;
    const top = level * decibels(grow / 2);
    gain.setValueAtTime(rise > 0 ? 0 : level * decibels(-grow / 2), start);
    if (rise > 0) gain.linearRampToValueAtTime(top, start + rise);
    else if (grow > 0) gain.linearRampToValueAtTime(top, end);
    if (DESKS[desk].manner === 'struck') return;
    gain.setValueAtTime(top, end);
    gain.linearRampToValueAtTime(0, end + RELEASE[DESKS[desk].manner]);
}
