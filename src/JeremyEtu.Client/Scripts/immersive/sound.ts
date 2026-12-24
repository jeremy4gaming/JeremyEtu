// Sound: Web Audio graph, effects and music scheduler. The game gives the state (on or off, volumes, current beat).
// The parts are in ./sound/.

export { applyAudioMix, bindAudioMix, closeAudio, prepareAudio } from './sound/engine.ts';
export { playSfx } from './sound/sfx.ts';
export { scheduleMusicBeat } from './sound/scheduler.ts';
