// Who plays what, bar after bar: a quiet start, a climb, a drop where everything comes in, a breath, and again.
import { lerp } from '../../shared/math.ts';
import { required } from '../../shared/required.ts';
import { BANDS } from './bands.ts';
import type { Band, Beat } from './bands.ts';
import { DOWNFALL, PATCHES, riser } from './patches.ts';
import { BEATS_PER_BAR, chordsOf, degreeOf, placeOf, readPattern, semitones, tonicFrom } from './song.ts';
import type { Chord, Place, Sign, Song } from './song.ts';
import type { Drum } from './synth/kit.ts';
import type { Patch } from './synth/voice.ts';

/** `at` and `beats` count from the start of the bar. */
export interface Hit {
    drum: Drum;
    at: number;
    velocity: number;
}

export interface Tone {
    bus: 'bass' | 'synths';
    patch: Patch;
    midi: number;
    /** The note that it slides from; the same one when it does not. */
    from: number;
    at: number;
    beats: number;
    velocity: number;
    /** Octaves added to the filter. */
    brightness: number;
    /** Times per beat that the filter closes. */
    wobble: number;
}

interface BarScore {
    hits: readonly Hit[];
    tones: readonly Tone[];
}

type Part = Pick<Tone, 'bus' | 'patch' | 'velocity'> & Partial<Pick<Tone, 'brightness' | 'wobble'>>;

const HITS: Readonly<Record<string, number>> = { x: 1, o: 0.5, ',': 0.25 };

// Lowest note of each part.
const BASS_FROM = 28;
const CHORDS_FROM = 55;
const LEAD_FROM = 55;
const ARPEGGIO_FROM = 60;

/** The degrees of a chord of three notes, from its lowest. */
const chordTone = (chord: number, index: number) => {
    const turns = Math.floor((index - 1) / 3);
    return chord + ((index - 1) % 3) * 2 + turns * 7;
};

/** The closest note of a chord that sings under this one: a third away, or a little more. */
function underneath(chord: number, degree: number) {
    let lower = degree - 2;
    while ((((lower - chord) % 7) + 7) % 7 > 4 || (((lower - chord) % 7) + 7) % 2 === 1) lower -= 1;
    return lower;
}

/** One bar being written. */
class BarWriter implements BarScore {
    readonly hits: Hit[] = [];
    readonly tones: Tone[] = [];
    readonly place: Place;
    readonly #chord: Chord;
    readonly #song: Song;
    readonly #band: Band;
    /** Bars since the start of the song. */
    readonly #bar: number;

    constructor(song: Song, bar: number) {
        this.#song = song;
        this.#band = BANDS[song.band];
        this.#bar = bar;
        this.place = placeOf(song, bar);
        // The progression starts again with each section.
        const chords = chordsOf(song);
        this.#chord = required(chords[this.place.bar % chords.length], 'chord of a bar');
    }

    get isLast() {
        return this.place.bar === this.place.bars - 1;
    }

    /** From 0 at the start of the section to 1 at its end. */
    progress(at = 0) {
        return (this.place.bar + at / BEATS_PER_BAR) / this.place.bars;
    }

    /** Every other sixteenth waits a little. */
    #swung(at: number) {
        return (at * 4) % 2 === 1 ? at + this.#band.swing / 4 : at;
    }

    hit(drum: Drum, at: number, velocity = 1) {
        this.hits.push({ drum, at: this.#swung(at), velocity });
    }

    /** `until`: the beat where a fill takes over. */
    drums(beat: Beat, { until = BEATS_PER_BAR, level = 1 } = {}) {
        for (const [drum, pattern] of Object.entries(beat) as [Drum, string][]) {
            for (const [index, sign] of Array.from(pattern).entries()) {
                const at = index / 4;
                const velocity = HITS[sign];
                if (velocity && at < until) this.hit(drum, at, velocity * level);
            }
        }
    }

    /** `late`: beats after its turn. */
    tone(part: Part, midi: number, { at, beats }: Pick<Sign, 'at' | 'beats'>, { from = midi, late = 0 } = {}) {
        this.tones.push({ brightness: 0, wobble: 0, ...part, midi, from, at: this.#swung(at) + late, beats });
    }

    signsOf(pattern: string, bar = this.place.bar) {
        const bars = readPattern(pattern);
        return required(bars[bar % bars.length], 'bar of a pattern');
    }

    bass(part: Part, pattern: string, wobble = '') {
        const root = tonicFrom(this.#song, BASS_FROM);
        for (const [index, sign] of this.signsOf(pattern).entries()) {
            const degree = degreeOf(sign.sign);
            // The octave of a chord is not a degree of the scale: it is the same note, higher.
            const midi =
                root + this.#low(semitones(this.#song, this.#chord.bass + ((degree - 1) % 7))) + (degree > 7 ? 12 : 0);
            const speed = wobble ? Number(wobble.charAt((this.place.bar * 5 + index) % wobble.length)) : 0;
            this.tone({ ...part, wobble: speed }, midi, sign);
        }
    }

    /** The bass never climbs with the chords: the high ones are played an octave lower. */
    #low(interval: number) {
        return interval > 7 ? interval - 12 : interval;
    }

    /**
     * Three notes and the octave of the lowest, always in the same part of the keyboard. `strum`: seconds from one string
     * to the next, up on the beats and down between them.
     */
    chords(part: Part, pattern: string, strum = 0) {
        const lowest = tonicFrom(this.#song, CHORDS_FROM) - 5;
        const root = tonicFrom(this.#song, CHORDS_FROM);
        const notes = [1, 2, 3]
            .map((index) => root + semitones(this.#song, chordTone(this.#chord.root, index)))
            .map((midi) => lowest + ((midi - lowest) % 12))
            .toSorted((a, b) => a - b);
        notes.push(required(notes[0], 'chord') + 12);
        const string = (strum * this.#song.tempo) / 60;
        for (const sign of this.signsOf(pattern)) {
            const onBeat = sign.at % 1 === 0;
            const velocity = part.velocity * (onBeat ? 1 : 0.86);
            for (const [index, midi] of (onBeat ? notes : notes.toReversed()).entries()) {
                this.tone({ ...part, velocity }, midi, sign, { late: index * string });
            }
        }
    }

    /** `under`: a second voice, on the notes of the chord. */
    melody(part: Part, pattern: string, { octave = 0, under = false } = {}) {
        const root = tonicFrom(this.#song, LEAD_FROM) + octave * 12;
        let [last, end] = [0, Number.NaN];
        for (const sign of this.signsOf(pattern)) {
            const degree = degreeOf(sign.sign);
            const midi = root + semitones(this.#song, under ? underneath(this.#chord.root, degree) : degree);
            // It only slides between two notes that touch.
            this.tone(part, midi, sign, { from: end === sign.at ? last : midi });
            last = midi;
            end = sign.at + sign.beats;
        }
    }

    arpeggio(part: Part, brightnessAt: (at: number) => number = () => 0) {
        const root = tonicFrom(this.#song, ARPEGGIO_FROM);
        // The chords of the top of the scale are taken below the tonic: the line never leaps an octave.
        const chord = this.#chord.root > 4 ? this.#chord.root - 7 : this.#chord.root;
        for (const sign of this.signsOf(this.#song.arpeggio, this.#bar)) {
            const degree = chordTone(chord, degreeOf(sign.sign));
            const brightness = brightnessAt(sign.at);
            this.tone({ ...part, brightness }, root + semitones(this.#song, degree), sign);
        }
    }

    secondsIn(beats: number) {
        return (beats * 60) / this.#song.tempo;
    }
}

/** The last beats before a new section. */
function fill(bar: BarWriter, from: number) {
    for (let at = from; at < BEATS_PER_BAR; at += 0.25) {
        const step = (at - from) * 4;
        if (step % 4 !== 1) bar.hit(step % 4 === 0 ? 'snare' : 'tom', at, 0.55 + (0.35 * step) / 8);
    }
}

function welcome(bar: BarWriter) {
    if (bar.place.bar === 0) bar.hit('crash', 0, 0.8);
}

function writeIntro(bar: BarWriter, { sounds, strum, drums, bass, chords }: Band) {
    const opening = (at: number) => lerp(-1, 0.3, bar.progress(at));
    const isSecondHalf = bar.place.bar >= bar.place.bars / 2;
    bar.drums(drums.light, { level: lerp(0.4, 0.8, bar.progress()) });
    bar.chords({ bus: 'synths', patch: sounds.keys, velocity: 0.75, brightness: opening(0) }, chords.groove, strum);
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: isSecondHalf ? 0.6 : 0.4 }, opening);
    bar.chords({ bus: 'synths', patch: PATCHES.veil, velocity: 0.45, brightness: opening(0) }, 'x---------------');
    if (isSecondHalf) bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 0.85 }, bass.groove);
    if (bar.isLast) bar.hit('swell', BEATS_PER_BAR, 0.8);
}

function writeVerse(bar: BarWriter, song: Song, { sounds, strum, drums, bass, chords }: Band) {
    const isSecondHalf = bar.place.bar >= bar.place.bars / 2;
    welcome(bar);
    bar.drums(drums.groove, { until: bar.isLast ? 3 : BEATS_PER_BAR, level: 0.9 });
    if (bar.isLast) fill(bar, 3);
    bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 1 }, bass.groove);
    bar.chords({ bus: 'synths', patch: sounds.keys, velocity: 0.52 }, chords.groove, strum);
    bar.melody({ bus: 'synths', patch: sounds.voice, velocity: 1.4 }, song.verse);
    if (!isSecondHalf) return;
    // The second half adds what the first one leaves room for.
    bar.melody({ bus: 'synths', patch: sounds.voice, velocity: 0.55 }, song.verse, { octave: 1 });
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.45 });
}

/**
 * The snare gets closer and closer, everything opens, and the hook comes from far away; then half a bar of nothing: the
 * drop falls into it.
 */
function writeBuild(bar: BarWriter, song: Song, { sounds, drums }: Band) {
    const { place } = bar;
    const left = place.bars - place.bar;
    const end = left === 1 ? 3 : BEATS_PER_BAR;
    const spacing = left > 2 ? 1 : left === 2 ? 0.5 : 0.25;
    for (let at = 0; at < end; at += spacing) bar.hit('snare', at, lerp(0.3, 0.85, bar.progress(at)));
    if (left > 1) bar.drums({ kick: drums.light.kick ?? drums.groove.kick ?? '' });
    if (place.bar === 0) {
        const beats = place.bars * BEATS_PER_BAR - 1;
        bar.tone({ bus: 'synths', patch: riser(bar.secondsIn(beats)), velocity: 1 }, tonicFrom(song, 50), {
            at: 0,
            beats,
        });
    }
    const opening = (at: number) => lerp(-1.6, 1, bar.progress(at));
    const chords = left === 1 ? 'xxxxxxxxxxxx....' : left === 2 ? 'x-x-x-x-x-x-x-x-' : 'x---x---x---x---';
    bar.chords({ bus: 'synths', patch: PATCHES.wall, velocity: 0.7, brightness: opening(0) }, chords);
    bar.bass(
        { bus: 'bass', patch: sounds.bass, velocity: 0.8, brightness: opening(0) },
        left === 1 ? '1.1.1.1.1.1.....' : '1.1.1.1.1.1.1.1.'
    );
    if (left > 1) {
        const velocity = lerp(0.5, 0.95, bar.progress());
        bar.melody({ bus: 'synths', patch: sounds.double, velocity, brightness: opening(0) / 2 }, song.hook);
        bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.6 }, opening);
    } else {
        bar.hit('swell', BEATS_PER_BAR, 1);
    }
}

function writeDrop(bar: BarWriter, song: Song, { sounds, drums, bass, chords, wobble }: Band) {
    const { place } = bar;
    const isSecondHalf = place.bar >= place.bars / 2;
    welcome(bar);
    if (place.bar === 0) {
        bar.hit('impact', 0, 1);
        const beats = 2 * BEATS_PER_BAR;
        bar.tone({ bus: 'synths', patch: DOWNFALL, velocity: 1 }, tonicFrom(song, 60), { at: 0, beats });
    }
    const isEndOfPhrase = place.bar % 4 === 3;
    bar.drums(drums.full, { until: isEndOfPhrase ? 3 : BEATS_PER_BAR });
    if (isEndOfPhrase) fill(bar, bar.isLast ? 2 : 3);
    bar.bass({ bus: 'bass', patch: sounds.heavyBass ?? sounds.bass, velocity: 1.05 }, bass.full, wobble);
    bar.chords({ bus: 'synths', patch: sounds.chords, velocity: 0.72 }, chords.full);
    bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 1 }, song.hook);
    bar.melody({ bus: 'synths', patch: sounds.double, velocity: 0.85 }, song.hook, { octave: 1 });
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: isSecondHalf ? 0.6 : 0.4 }, () => 0.6);
    // The last drop is the one where everybody sings.
    if (place.again > 0) bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 0.55 }, song.hook, { under: true });
    if (isSecondHalf) bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 0.4 }, song.hook, { octave: 1 });
}

/** The hook alone, almost bare: this is where it is learnt. */
function writeBreak(bar: BarWriter, song: Song, { sounds, strum, drums }: Band) {
    const isSecondHalf = bar.place.bar >= bar.place.bars / 2;
    welcome(bar);
    bar.chords(
        { bus: 'synths', patch: PATCHES.veil, velocity: 0.7, brightness: lerp(0, 1.2, bar.progress()) },
        'x---------------'
    );
    bar.chords({ bus: 'synths', patch: sounds.keys, velocity: 0.5 }, 'x-------x-------', strum);
    bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 0.6, brightness: -1.5 }, '1---------------');
    bar.melody({ bus: 'synths', patch: sounds.double, velocity: 1.15 }, song.hook);
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.4 }, (at) => lerp(-1.5, 0.3, bar.progress(at)));
    if (isSecondHalf) bar.drums({ ...drums.light, kick: '' });
    if (bar.isLast) {
        fill(bar, 3);
        bar.hit('swell', BEATS_PER_BAR, 0.9);
    }
}

/** The groove once more, then a last chord that rings behind the finish line. */
function writeOutro(bar: BarWriter, song: Song, { sounds, strum, drums, bass, chords }: Band) {
    if (bar.isLast) {
        bar.hit('crash', 0, 1);
        bar.hit('impact', 0, 0.9);
        bar.hit('kick', 0, 1);
        bar.chords({ bus: 'synths', patch: PATCHES.wall, velocity: 0.8 }, 'x-------........');
        bar.chords({ bus: 'synths', patch: sounds.keys, velocity: 1 }, 'x---------------', strum);
        bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 1 }, '1-------........');
        return;
    }
    bar.drums(drums.full);
    bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 1 }, bass.groove);
    bar.chords({ bus: 'synths', patch: sounds.chords, velocity: 0.72 }, chords.full);
    bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 0.95 }, song.hook);
    bar.melody({ bus: 'synths', patch: sounds.double, velocity: 0.6 }, song.hook, { octave: 1 });
}

export function writeBar(song: Song, index: number): BarScore {
    const bar = new BarWriter(song, index);
    const band: Band = BANDS[song.band];
    switch (bar.place.kind) {
        case 'intro':
            writeIntro(bar, band);
            break;
        case 'verse':
            writeVerse(bar, song, band);
            break;
        case 'build':
            writeBuild(bar, song, band);
            break;
        case 'drop':
            writeDrop(bar, song, band);
            break;
        case 'break':
            writeBreak(bar, song, band);
            break;
        case 'outro':
            writeOutro(bar, song, band);
            break;
    }
    return bar;
}
