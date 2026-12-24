// The settings of the player, applied to the run: the sound, the controls, the movement and the effects.
import { browserStorage } from '../meta/save.ts';
import { setSound, setVolume } from './audio.ts';
import { showControls } from './hud-view.ts';
import { TOGGLE_OWNER, resetInput } from './input.ts';
import { loadSettings, storeSettings, type Settings, type SettingsPatch } from './settings/stored.ts';
import type { JourneyState } from './state.ts';

/** The sound starts with the first run: until then, it is the state that keeps the volumes for it. */
export function applySettings(state: JourneyState, settings: Settings) {
    const { sound, volumes, jumpMode } = settings;
    // A charge that one way of jumping has started is lost with it: it never turns into a jump.
    if (jumpMode !== state.settings.jumpMode && state.inputOwner === TOGGLE_OWNER) resetInput(state);
    state.settings = settings;
    setSound(state, sound);
    setVolume(state, 'master', volumes.master / 100);
    setVolume(state, 'music', volumes.music / 100);
    setVolume(state, 'sfx', volumes.sfx / 100);
    setVolume(state, 'ambient', volumes.ambient / 100);
    if (state.hud) showControls(state.hud, settings);
}

const merge = (settings: Settings, patch: SettingsPatch): Settings => ({
    ...settings,
    ...patch,
    volumes: { ...settings.volumes, ...patch.volumes },
});

/** What another tab has stored since stays stored, and this visit keeps its own settings, even without a storage. */
export function changeSettings(state: JourneyState, patch: SettingsPatch, storage = browserStorage()) {
    storeSettings(merge(loadSettings(storage), patch), storage);
    applySettings(state, merge(state.settings, patch));
}

let calm: MediaQueryList | undefined;

/** Asked at every image. */
export function prefersReducedMotion({ reducedMotion }: Settings) {
    if (reducedMotion !== 'system') return reducedMotion === 'on';
    calm ??= matchMedia('(prefers-reduced-motion: reduce)');
    return calm.matches;
}
