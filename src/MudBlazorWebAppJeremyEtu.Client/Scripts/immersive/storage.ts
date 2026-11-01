// Conversion des réglages et de l'économie Immersive vers/depuis le stockage local.
// Fonctions pures : le jeu lit et écrit localStorage, ce module ne fait que les formats.

import { DEFAULT_CUBE_COLOR } from './config.ts';
import { clampUnit, isShopColor } from './util.ts';

export type Quality = 'performance' | 'balanced' | 'high';
export interface GameSettings {
    enabled: boolean;
    musicVolume: number;
    sfxVolume: number;
    quality: Quality;
    reducedEffects: boolean;
}

const QUALITIES: Quality[] = ['performance', 'balanced', 'high'];

export function parseGameSettings(raw: string | null | undefined): GameSettings {
    const saved = JSON.parse(raw || '{}');
    return {
        enabled: saved.soundEnabled !== false,
        musicVolume: clampUnit(saved.musicVolume, 0.62),
        sfxVolume: clampUnit(saved.sfxVolume, 0.82),
        quality: QUALITIES.includes(saved.quality) ? saved.quality : 'balanced',
        reducedEffects: saved.reducedEffects === true,
    };
}

export function serializeGameSettings(settings: GameSettings): string {
    return JSON.stringify({
        soundEnabled: settings.enabled,
        musicVolume: settings.musicVolume,
        sfxVolume: settings.sfxVolume,
        quality: settings.quality,
        reducedEffects: settings.reducedEffects,
    });
}

export function parseEconomy(raw: string | null | undefined): {
    bigCoinsByLevel: Record<string, unknown>;
    ownedColors: Set<string>;
    selectedColor: string;
} {
    const saved = JSON.parse(raw || '{}');
    const bigCoinsByLevel =
        saved.bigCoinsByLevel && typeof saved.bigCoinsByLevel === 'object' ? saved.bigCoinsByLevel : {};
    const ownedColors = new Set<string>(
        (Array.isArray(saved.ownedColors) ? saved.ownedColors : [DEFAULT_CUBE_COLOR]).filter(isShopColor)
    );
    ownedColors.add(DEFAULT_CUBE_COLOR);
    const selectedColor =
        isShopColor(saved.selectedColor) && ownedColors.has(saved.selectedColor)
            ? saved.selectedColor
            : DEFAULT_CUBE_COLOR;
    return { bigCoinsByLevel, ownedColors, selectedColor };
}
