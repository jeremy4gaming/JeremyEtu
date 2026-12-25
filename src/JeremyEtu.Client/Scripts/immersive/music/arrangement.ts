// Who plays what, bar after bar: a quiet start, a climb, a drop where everything comes in, a breath, and again.
import { lerp } from '../../shared/math.ts';
import { required } from '../../shared/required.ts';
import { BANDS } from './bands.ts';
import type { Band, Beat } from './bands.ts';
import { PATCHES, riser } from './patches.ts';
import { BEATS_PER_BAR, degreeOf, placeOf, readPattern, semitones, tonicFrom } from './song.ts';
import type { Place, Sign, Song } from './song.ts';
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

/** One bar being written. */
class BarWriter implements BarScore {
    readonly hits: Hit[] = [];
    readonly tones: Tone[] = [];
    readonly place: Place;
    readonly chord: number;
    readonly #song: Song;
    /** Bars since the start of the song. */
    readonly #bar: number;

    constructor(song: Song, bar: number) {
        this.#song = song;
        this.#bar = bar;
        this.place = placeOf(song, bar);
        // The progression starts again with each section.
        this.chord = degreeOf(song.chords.charAt(this.place.bar % song.chords.length));
    }

    get isLast() {
        return this.place.bar === this.place.bars - 1;
    }

    /** From 0 at the start of the section to 1 at its end. */
    progress(at = 0) {
        return (this.place.bar + at / BEATS_PER_BAR) / this.place.bars;
    }

    hit(drum: Drum, at: number, velocity = 1) {
        this.hits.push({ drum, at, velocity });
    }

    /** Drums, up to the beat where a fill takes over. */
    drums(beat: Beat, until = BEATS_PER_BAR) {
        for (const [drum, pattern] of Object.entries(beat) as [Drum, string][]) {
            for (const [index, sign] of Array.from(pattern).entries()) {
                const at = index / 4;
                const velocity = HITS[sign];
                if (velocity && at < until) this.hit(drum, at, velocity);
            }
        }
    }

    tone(part: Part, midi: number, { at, beats }: Pick<Sign, 'at' | 'beats'>) {
        this.tones.push({ brightness: 0, wobble: 0, ...part, midi, at, beats });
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
                root + this.#low(semitones(this.#song, this.chord + ((degree - 1) % 7))) + (degree > 7 ? 12 : 0);
            const speed = wobble ? Number(wobble.charAt((this.place.bar * 5 + index) % wobble.length)) : 0;
            this.tone({ ...part, wobble: speed }, midi, sign);
        }
    }

    /** The bass never climbs with the chords: the high ones are played an octave lower. */
    #low(interval: number) {
        return interval > 7 ? interval - 12 : interval;
    }

    /** Three notes and the octave of the lowest, always in the same part of the keyboard. */
    chords(part: Part, pattern: string) {
        const lowest = tonicFrom(this.#song, CHORDS_FROM) - 5;
        const root = tonicFrom(this.#song, CHORDS_FROM);
        const notes = [1, 2, 3].map((index) => {
            const midi = root + semitones(this.#song, chordTone(this.chord, index));
            return lowest + ((midi - lowest) % 12);
        });
        notes.push(Math.min(...notes) + 12);
        for (const sign of this.signsOf(pattern)) {
            for (const midi of notes) this.tone(part, midi, sign);
        }
    }

    melody(part: Part, pattern: string, octave = 0) {
        const root = tonicFrom(this.#song, LEAD_FROM) + octave * 12;
        for (const sign of this.signsOf(pattern)) {
            this.tone(part, root + semitones(this.#song, degreeOf(sign.sign)), sign);
        }
    }

    arpeggio(part: Part, brightnessAt: (at: number) => number = () => 0) {
        const root = tonicFrom(this.#song, ARPEGGIO_FROM);
        // The chords of the top of the scale are taken below the tonic: the line never leaps an octave.
        const chord = this.chord > 4 ? this.chord - 7 : this.chord;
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

function writeIntro(bar: BarWriter, { sounds, drums, bass }: Band) {
    const opening = (at: number) => lerp(-1.4, 0.4, bar.progress(at));
    bar.drums(drums.light);
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.95 }, opening);
    bar.chords({ bus: 'synths', patch: PATCHES.veil, velocity: 0.7, brightness: opening(0) }, 'x---------------');
    if (bar.place.bar >= bar.place.bars / 2) bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 0.85 }, bass.groove);
    if (bar.isLast) bar.hit('swell', BEATS_PER_BAR, 0.8);
}

function writeVerse(bar: BarWriter, song: Song, { sounds, drums, bass, chords }: Band) {
    welcome(bar);
    bar.drums(drums.groove, bar.isLast ? 3 : BEATS_PER_BAR);
    if (bar.isLast) fill(bar, 3);
    bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 1 }, bass.groove);
    bar.chords({ bus: 'synths', patch: PATCHES.stab, velocity: 0.62, brightness: -0.8 }, chords.groove);
    bar.melody({ bus: 'synths', patch: sounds.voice, velocity: 1.05 }, song.verse, 1);
    // The second half adds what the first one leaves room for.
    if (bar.place.bar >= bar.place.bars / 2) bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.55 });
}

/** The snare gets closer and closer, everything opens, then half a bar of nothing: the drop falls into it. */
function writeBuild(bar: BarWriter, song: Song, { sounds, drums }: Band) {
    const { place } = bar;
    const left = place.bars - place.bar;
    const end = left === 1 ? 3 : BEATS_PER_BAR;
    const spacing = left > 2 ? 1 : left === 2 ? 0.5 : 0.25;
    for (let at = 0; at < end; at += spacing) bar.hit('snare', at, lerp(0.4, 0.9, bar.progress(at)));
    if (left > 1) bar.drums({ kick: required(drums.light.kick, 'kick of a build') });
    if (place.bar === 0) {
        const beats = place.bars * BEATS_PER_BAR - 1;
        bar.tone({ bus: 'synths', patch: riser(bar.secondsIn(beats)), velocity: 1 }, tonicFrom(song, 50), {
            at: 0,
            beats,
        });
    }
    const opening = (at: number) => lerp(-1.6, 1, bar.progress(at));
    const chords = left === 1 ? 'xxxxxxxxxxxx....' : left === 2 ? 'x-x-x-x-x-x-x-x-' : 'x---x---x---x---';
    bar.chords({ bus: 'synths', patch: PATCHES.wall, velocity: 0.75, brightness: opening(0) }, chords);
    bar.bass(
        { bus: 'bass', patch: sounds.bass, velocity: 0.8, brightness: opening(0) },
        left === 1 ? '1.1.1.1.1.1.....' : '1.1.1.1.1.1.1.1.'
    );
    if (left > 1) bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.8 }, opening);
    if (left === 1) bar.hit('swell', BEATS_PER_BAR, 1);
}

function writeDrop(bar: BarWriter, song: Song, { sounds, drums, bass, chords, wobble }: Band) {
    const { place } = bar;
    const isSecondHalf = place.bar >= place.bars / 2;
    welcome(bar);
    if (place.bar === 0) bar.hit('impact', 0, 1);
    const isEndOfPhrase = place.bar % 4 === 3;
    bar.drums(drums.full, isEndOfPhrase ? 3 : BEATS_PER_BAR);
    if (isEndOfPhrase) fill(bar, bar.isLast ? 2 : 3);
    bar.bass({ bus: 'bass', patch: sounds.heavyBass ?? sounds.bass, velocity: 1.05 }, bass.full, wobble);
    bar.chords({ bus: 'synths', patch: sounds.chords, velocity: 0.8 }, chords.full);
    bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 1 }, song.hook);
    if (isSecondHalf) bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 0.5 }, song.hook, 1);
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: isSecondHalf ? 0.6 : 0.4 }, () => 0.6);
}

function writeBreak(bar: BarWriter, song: Song, { sounds }: Band) {
    welcome(bar);
    bar.chords(
        { bus: 'synths', patch: PATCHES.veil, velocity: 0.75, brightness: lerp(0, 1.2, bar.progress()) },
        'x---------------'
    );
    bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 0.6, brightness: -1.5 }, '1---------------');
    bar.melody({ bus: 'synths', patch: PATCHES.bell, velocity: 0.7 }, song.hook, 1);
    bar.arpeggio({ bus: 'synths', patch: sounds.arpeggio, velocity: 0.5 }, (at) => lerp(-1.5, 0.3, bar.progress(at)));
    if (bar.place.bar >= bar.place.bars / 2) bar.drums({ hat: 'o...o...o...o...' });
    if (bar.isLast) {
        fill(bar, 3);
        bar.hit('swell', BEATS_PER_BAR, 0.9);
    }
}

/** The groove once more, then a last chord that rings behind the finish line. */
function writeOutro(bar: BarWriter, song: Song, { sounds, drums, bass, chords }: Band) {
    if (bar.isLast) {
        bar.hit('crash', 0, 1);
        bar.hit('impact', 0, 0.9);
        bar.hit('kick', 0, 1);
        bar.chords({ bus: 'synths', patch: PATCHES.wall, velocity: 0.9 }, 'x-------........');
        bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 1 }, '1-------........');
        return;
    }
    bar.drums(drums.full);
    bar.bass({ bus: 'bass', patch: sounds.bass, velocity: 1 }, bass.groove);
    bar.chords({ bus: 'synths', patch: sounds.chords, velocity: 0.8 }, chords.full);
    bar.melody({ bus: 'synths', patch: sounds.lead, velocity: 0.9 }, song.hook);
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
