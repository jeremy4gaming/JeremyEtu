// The desks that no library has: the instruments of Immersive, one note at a time, without their echo nor their room. The
// hall of the orchestra gives them its own.
import { BANDS } from '../../Scripts/immersive/music/bands.ts';
import { PATCHES } from '../../Scripts/immersive/music/patches.ts';
import { makeKit, type Drum } from '../../Scripts/immersive/music/synth/kit.ts';
import { stereo } from '../../Scripts/immersive/music/synth/oscillators.ts';
import { Synth } from '../../Scripts/immersive/music/synth/voice.ts';
import type { Recording } from './library.ts';

const RATE = 48000;
/** The kick ends on this MIDI note: a G, that no theme of Horizons is far from. */
const KICK_NOTE = 31;

export function playNote(patch: keyof typeof PATCHES, midi: number, seconds: number): Recording {
    const bus = () => stereo(Math.ceil((seconds + 0.2) * RATE));
    const desk = { drums: bus(), bass: bus(), synths: bus(), echo: bus(), room: bus() };
    const note = { midi, from: midi, start: 0, seconds, velocity: 1, brightness: 0, wobble: 0 };
    new Synth(RATE).play(desk, 'synths', PATCHES[patch], note);
    const { left, right } = desk.synths;
    return { channels: [left, right], rate: RATE };
}

export function hitDrum(drum: Drum): Recording {
    const { left, right } = makeKit(RATE, { ...BANDS.folk.kick, note: KICK_NOTE })[drum];
    return { channels: [left, right], rate: RATE };
}
