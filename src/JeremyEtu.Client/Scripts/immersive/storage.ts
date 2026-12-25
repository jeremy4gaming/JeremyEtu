// Settings and economy, as the local storage gives them back. Pure functions: the game reads and writes localStorage.

import { DEFAULT_CUBE_COLOR } from './config.ts';
import { shopItem } from './economy.ts';

export type Quality = 'performance' | 'balanced' | 'high';
export interface GameSettings {
    soundEnabled: boolean;
    musicVolume: number;
    sfxVolume: number;
    quality: Quality;
    reducedEffects: boolean;
}

const QUALITIES: Quality[] = ['performance', 'balanced', 'high'];

const volume = (value: unknown, fallback: number) =>
    typeof value === 'number' ? Math.min(1, Math.max(0, value)) : fallback;

export function parseGameSettings(raw: string | null): GameSettings {
    const saved = JSON.parse(raw || '{}');
    return {
        soundEnabled: saved.soundEnabled !== false,
        musicVolume: volume(saved.musicVolume, 0.62),
        sfxVolume: volume(saved.sfxVolume, 0.82),
        quality: QUALITIES.includes(saved.quality) ? saved.quality : 'balanced',
        reducedEffects: saved.reducedEffects === true,
    };
}

export function parseEconomy(raw: string | null): {
    bigCoinsByLevel: Record<string, unknown>;
    ownedColors: Set<string>;
    selectedColor: string;
} {
    const saved = JSON.parse(raw || '{}');
    const bigCoinsByLevel =
        saved.bigCoinsByLevel && typeof saved.bigCoinsByLevel === 'object' ? saved.bigCoinsByLevel : {};
    const ownedColors = new Set<string>(
        (Array.isArray(saved.ownedColors) ? saved.ownedColors : [DEFAULT_CUBE_COLOR]).filter(shopItem)
    );
    ownedColors.add(DEFAULT_CUBE_COLOR);
    const selectedColor = ownedColors.has(saved.selectedColor) ? saved.selectedColor : DEFAULT_CUBE_COLOR;
    return { bigCoinsByLevel, ownedColors, selectedColor };
}
