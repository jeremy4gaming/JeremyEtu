import { createImmersiveState } from '../state.ts';
import { themeOf } from '../themes.ts';

export const state = createImmersiveState();

/** Where the finish line is. */
export const courseLength = () => state.level.current?.metadata.length ?? 0;

export const courseTheme = () => themeOf(state.level.current?.metadata.theme);
