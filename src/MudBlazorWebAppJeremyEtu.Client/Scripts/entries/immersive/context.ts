import { createImmersiveState } from '../../immersive/state.ts';
import { bindAudioMix } from '../../immersive/sound.ts';

export const state = createImmersiveState();

bindAudioMix(state.audio);
