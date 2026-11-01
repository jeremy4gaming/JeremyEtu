import { audioProfileFor, visualProfileFor, themeKeyFor } from '../../immersive/themes.ts';
import { state } from './context.ts';

export function getAudioProfile() {
    return audioProfileFor(getThemeKey());
}

export function getVisualProfile() {
    return visualProfileFor(getThemeKey());
}

function getThemeKey() {
    return themeKeyFor(state.level.current?.metadata?.theme);
}
