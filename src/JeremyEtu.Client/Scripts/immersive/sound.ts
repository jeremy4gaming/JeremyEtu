// Web Audio: the music and the effects of the game, which gives the settings and keeps the cursor of the music.
export { applyVolumes, closeAudio, openBus } from './sound/engine.ts';
export { scheduleMusicBeat } from './sound/scheduler.ts';
export { playSfx } from './sound/sfx.ts';
export type { SfxKind } from './sound/sfx.ts';
export type { AudioProfile, MusicCursor } from './sound/types.ts';
