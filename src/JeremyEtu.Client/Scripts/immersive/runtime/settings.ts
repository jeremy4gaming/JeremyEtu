import { SETTINGS_STORAGE_KEY } from '../config.ts';
import { reportIgnoredError } from '../report.ts';
import { applyVolumes } from '../sound/engine.ts';
import { parseGameSettings } from '../storage.ts';
import type { GameSettings, Quality } from '../storage.ts';
import { closeSong, openSong, wakeSound } from './audio.ts';
import { state } from './context.ts';
import { fitPicture } from './view.ts';

export function restoreGameSettings() {
    try {
        Object.assign(state.settings, parseGameSettings(localStorage.getItem(SETTINGS_STORAGE_KEY)));
    } catch (error) {
        reportIgnoredError('settings.restore', error);
    }
}

function change(settings: Partial<GameSettings>) {
    Object.assign(state.settings, settings);
    try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(state.settings));
    } catch (error) {
        reportIgnoredError('settings.save', error);
    }
}

/** The settings as the page shows them: the volumes in percents. */
export function getGameSettings() {
    const { musicVolume, sfxVolume } = state.settings;
    return {
        ...state.settings,
        musicVolume: Math.round(musicVolume * 100),
        sfxVolume: Math.round(sfxVolume * 100),
        isFullscreen: Boolean(document.fullscreenElement),
    };
}

export function setSoundEnabled(soundEnabled: boolean) {
    change({ soundEnabled });
    applyVolumes(state.settings);
    if (soundEnabled) {
        wakeSound();
        openSong();
    } else {
        closeSong();
    }
}

export function setMusicVolume(musicVolume: number) {
    change({ musicVolume });
    applyVolumes(state.settings);
}

export function setSfxVolume(sfxVolume: number) {
    change({ sfxVolume });
    applyVolumes(state.settings);
}

export function setQuality(quality: Quality) {
    change({ quality });
    fitPicture();
}

export function setReducedEffects(reducedEffects: boolean) {
    change({ reducedEffects });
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
