// Original synthesis for the Échos score and effects. Web Audio API only: no sample,
// file, fetch or worklet. Percussive and plucked sounds are rendered ONCE into
// AudioBuffers by plain DSP and replayed with playbackRate for pitch. Sustained sounds are
// small oscillator graphs. Everything is deterministic: noise comes from a seeded xorshift.
// The implementation lives in ./instruments/; this module keeps the public surface.
export type {
    ModalPartial,
    ModalSpec,
    Rendered,
    SampleRef,
    PitchedRef,
    Voice,
    StripSpec,
    PlayParams,
    SfxParams,
} from './instruments/types.ts';
export { midiHz, createRng } from './instruments/dsp.ts';
export { renderPluck } from './instruments/pluck.ts';
export { renderDrum } from './instruments/drums.ts';
export { renderImpulse } from './instruments/room.ts';
export { renderPink } from './instruments/noise.ts';
export { createKit } from './instruments/kit.ts';
