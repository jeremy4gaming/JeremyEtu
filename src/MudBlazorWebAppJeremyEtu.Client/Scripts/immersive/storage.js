// @ts-check
// Conversion des réglages et de l'économie Immersive vers/depuis le stockage local.
// Fonctions pures : le jeu lit et écrit localStorage, ce module ne fait que les formats.

import { DEFAULT_CUBE_COLOR } from './config.js';
import { clampUnit, isShopColor } from './util.js';

/** @typedef {'performance' | 'balanced' | 'high'} Quality */
/** @typedef {{ enabled: boolean, musicVolume: number, sfxVolume: number, quality: Quality, reducedEffects: boolean }} GameSettings */

/** @type {Quality[]} */
const QUALITIES = ['performance', 'balanced', 'high'];

/**
 * @param {string | null | undefined} raw
 * @returns {GameSettings}
 */
export function parseGameSettings(raw) {
    const saved = JSON.parse(raw || '{}');
    return {
        enabled: saved.soundEnabled !== false,
        musicVolume: clampUnit(saved.musicVolume, 0.62),
        sfxVolume: clampUnit(saved.sfxVolume, 0.82),
        quality: QUALITIES.includes(saved.quality) ? saved.quality : 'balanced',
        reducedEffects: saved.reducedEffects === true
    };
}

/**
 * @param {GameSettings} settings
 * @returns {string}
 */
export function serializeGameSettings(settings) {
    return JSON.stringify({
        soundEnabled: settings.enabled,
        musicVolume: settings.musicVolume,
        sfxVolume: settings.sfxVolume,
        quality: settings.quality,
        reducedEffects: settings.reducedEffects
    });
}

/**
 * @param {string | null | undefined} raw
 * @returns {{ bigCoinsByLevel: Record<string, unknown>, ownedColors: Set<string>, selectedColor: string }}
 */
export function parseEconomy(raw) {
    const saved = JSON.parse(raw || '{}');
    const bigCoinsByLevel = saved.bigCoinsByLevel && typeof saved.bigCoinsByLevel === 'object' ? saved.bigCoinsByLevel : {};
    const ownedColors = new Set((Array.isArray(saved.ownedColors) ? saved.ownedColors : [DEFAULT_CUBE_COLOR]).filter(isShopColor));
    ownedColors.add(DEFAULT_CUBE_COLOR);
    const selectedColor = isShopColor(saved.selectedColor) && ownedColors.has(saved.selectedColor) ? saved.selectedColor : DEFAULT_CUBE_COLOR;
    return { bigCoinsByLevel, ownedColors, selectedColor };
}
