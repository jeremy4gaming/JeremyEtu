import { applyRendererQuality } from '../../immersive/scene.ts';
import { SETTINGS_STORAGE_KEY } from '../../immersive/config.ts';
import { isRaceRunning } from '../../immersive/race-phase.ts';
import { applyAudioMix } from '../../immersive/sound.ts';
import { parseGameSettings, serializeGameSettings } from '../../immersive/storage.ts';
import type { Quality } from '../../immersive/state.ts';
import { clampUnit, reportIgnoredError } from '../../immersive/util.ts';
import { startMusicForLevel, stopMusic } from './audio.ts';
import { state } from './context.ts';
import { rebuildLevel } from './level.ts';
import { resetRun } from './run.ts';

export function restoreGameSettings() {
    try {
        const settings = parseGameSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
        state.audio.enabled = settings.enabled;
        state.audio.musicVolume = settings.musicVolume;
        state.audio.sfxVolume = settings.sfxVolume;
        state.settings.quality = settings.quality;
        state.settings.reducedEffects = settings.reducedEffects;
    } catch (error) {
        reportIgnoredError('settings.restore', error);
        state.audio.enabled = true;
        state.audio.musicVolume = 0.62;
        state.audio.sfxVolume = 0.82;
        state.settings.quality = 'balanced';
        state.settings.reducedEffects = false;
    }
}

function saveGameSettings() {
    try {
        localStorage.setItem(
            SETTINGS_STORAGE_KEY,
            serializeGameSettings({
                enabled: state.audio.enabled,
                musicVolume: state.audio.musicVolume,
                sfxVolume: state.audio.sfxVolume,
                quality: state.settings.quality,
                reducedEffects: state.settings.reducedEffects,
            })
        );
    } catch (error) {
        reportIgnoredError('settings.save', error);
    }
}

export function getSettingsSnapshot() {
    return {
        soundEnabled: state.audio.enabled,
        musicVolume: Math.round(state.audio.musicVolume * 100),
        sfxVolume: Math.round(state.audio.sfxVolume * 100),
        quality: state.settings.quality,
        reducedEffects: state.settings.reducedEffects,
        isFullscreen: Boolean(document.fullscreenElement),
    };
}

export function getGameSettings() {
    return getSettingsSnapshot();
}

export function setSoundEnabled(enabled: unknown) {
    state.audio.enabled = enabled === true;
    applyAudioMix();
    saveGameSettings();
    if (!state.audio.enabled) {
        stopMusic();
    } else if (isRaceRunning(state.race)) {
        startMusicForLevel(true);
    }
}

export function setMusicVolume(volume: unknown) {
    state.audio.musicVolume = clampUnit(volume, state.audio.musicVolume);
    applyAudioMix();
    saveGameSettings();
}

export function setSfxVolume(volume: unknown) {
    state.audio.sfxVolume = clampUnit(volume, state.audio.sfxVolume);
    applyAudioMix();
    saveGameSettings();
}

export function setQuality(quality: string) {
    const qualities: Quality[] = ['performance', 'balanced', 'high'];
    state.settings.quality = qualities.find((candidate) => candidate === quality) ?? 'balanced';
    if (state.view.renderer) {
        applyRendererQuality(state.view.renderer, state.settings.quality);
    }
    saveGameSettings();
    if (state.level.current) {
        rebuildLevel();
        resetRun(false, false);
    }
}

export function setReducedEffects(enabled: unknown) {
    state.settings.reducedEffects = enabled === true;
    saveGameSettings();
}

export async function toggleFullscreen() {
    try {
        if (document.fullscreenElement) {
            await document.exitFullscreen();
        } else {
            await document.documentElement.requestFullscreen();
        }
    } catch (error) {
        reportIgnoredError('fullscreen.toggle', error);
    }
    return Boolean(document.fullscreenElement);
}
