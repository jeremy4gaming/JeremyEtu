import { SETTINGS_STORAGE_KEY } from '../config.ts';
import { isRaceRunning } from '../race-phase.ts';
import { applyVolumes } from '../sound.ts';
import { parseGameSettings } from '../storage.ts';
import type { GameSettings, Quality } from '../storage.ts';
import { reportIgnoredError } from '../report.ts';
import { startMusicForLevel, stopMusic } from './audio.ts';
import { state } from './context.ts';
import { rebuildLevel } from './level.ts';
import { resetRun } from './run.ts';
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
    if (!soundEnabled) {
        stopMusic();
    } else if (isRaceRunning(state.race)) {
        startMusicForLevel(true);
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
    if (state.level.current) {
        rebuildLevel();
        resetRun(false, false);
    }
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
