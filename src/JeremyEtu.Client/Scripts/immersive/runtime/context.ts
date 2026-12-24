import { createImmersiveState } from '../state.ts';
import { bindAudioMix } from '../sound.ts';

export const state = createImmersiveState();

bindAudioMix(state.audio);

/** Where the finish line is. */
export const courseLength = () => state.level.current?.metadata.length ?? 0;
