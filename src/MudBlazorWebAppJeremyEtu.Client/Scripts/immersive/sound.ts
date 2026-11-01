// Son Immersive : graphe Web Audio, effets sonores et planificateur musical.
// Le jeu fournit l'état audio (activation, volumes, battement courant) ; ce module joue les sons.
// Le détail est réparti dans ./sound/ ; ce fichier reste le point d'entrée public.

export { applyAudioMix, bindAudioMix, closeAudio, prepareAudio } from './sound/engine.ts';
export { playSfx } from './sound/sfx.ts';
export { scheduleMusicBeat } from './sound/scheduler.ts';
export type { AudioMix, AudioProfile, Groove, ToneOptions } from './sound/types.ts';
