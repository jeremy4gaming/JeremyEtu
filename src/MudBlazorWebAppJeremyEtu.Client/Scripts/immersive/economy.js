// @ts-check
// Économie Immersive : grosses pièces collectées, solde et boutique de couleurs.
// Fonctions pures sur l'état économique ; le jeu gère le stockage et les messages.

import { BIG_COIN_COUNT_PER_LEVEL, COLOR_SHOP } from './config.js';

/** @typedef {Record<string, unknown>} BigCoinsByLevel */

/** @param {BigCoinsByLevel} bigCoinsByLevel */
export function countTotalBigCoins(bigCoinsByLevel) {
    return Object.values(bigCoinsByLevel).reduce((/** @type {number} */ total, coins) => {
        return total + Math.min(BIG_COIN_COUNT_PER_LEVEL, Array.isArray(coins) ? new Set(coins.map(String)).size : 0);
    }, 0);
}

/**
 * @param {BigCoinsByLevel} bigCoinsByLevel
 * @param {string | null | undefined} levelId
 * @returns {Set<string>}
 */
export function collectedCoinSet(bigCoinsByLevel, levelId) {
    const coins = bigCoinsByLevel[levelId || ''] || [];
    return new Set(Array.isArray(coins) ? coins.map(String) : []);
}

/** @typedef {{ ownedColors: Set<string>, totalBigCoins: number, bigCoinsByLevel: BigCoinsByLevel }} Economy */

/** @param {Economy} economy */
export function economyBalance(economy) {
    const spent = COLOR_SHOP.reduce((total, item) => total + (economy.ownedColors.has(item.color) ? item.price : 0), 0);
    return Math.max(0, economy.totalBigCoins - spent);
}

/**
 * @param {Economy} economy
 * @param {string | null | undefined} levelId
 * @param {string} selectedColor
 */
export function economyView(economy, levelId, selectedColor) {
    const balance = economyBalance(economy);
    return {
        totalBigCoins: economy.totalBigCoins,
        currentLevelBigCoins: collectedCoinSet(economy.bigCoinsByLevel, levelId).size,
        maxBigCoinsPerLevel: BIG_COIN_COUNT_PER_LEVEL,
        balance,
        shop: COLOR_SHOP.map(item => ({
            ...item,
            owned: economy.ownedColors.has(item.color),
            selected: selectedColor.toLowerCase() === item.color.toLowerCase(),
            affordable: balance >= item.price
        }))
    };
}
