import { createImmersiveState } from '../state.ts';

export const state = createImmersiveState();

/** The course on screen; null until there is one. */
export const courseId = () => state.level.open?.id ?? null;
