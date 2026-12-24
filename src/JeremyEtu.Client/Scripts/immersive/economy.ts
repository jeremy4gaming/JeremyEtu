// Economy: big coins, balance and colour shop. Pure functions; the game handles the storage and the messages.

import { BIG_COIN_COUNT_PER_LEVEL, COLOR_SHOP } from './config.ts';

export type BigCoinsByLevel = Record<string, unknown>;

export function countTotalBigCoins(bigCoinsByLevel: BigCoinsByLevel): number {
    return Object.values(bigCoinsByLevel).reduce((total: number, coins) => {
        return total + Math.min(BIG_COIN_COUNT_PER_LEVEL, Array.isArray(coins) ? new Set(coins.map(String)).size : 0);
    }, 0);
}

export function collectedCoinSet(bigCoinsByLevel: BigCoinsByLevel, levelId: string | null | undefined): Set<string> {
    const coins = bigCoinsByLevel[levelId || ''] || [];
    return new Set(Array.isArray(coins) ? coins.map(String) : []);
}

export interface Economy {
    ownedColors: Set<string>;
    totalBigCoins: number;
    bigCoinsByLevel: BigCoinsByLevel;
}

export function economyBalance(economy: Economy) {
    const spent = COLOR_SHOP.reduce((total, item) => total + (economy.ownedColors.has(item.color) ? item.price : 0), 0);
    return Math.max(0, economy.totalBigCoins - spent);
}

/** A colour already bought stays usable, whatever its price. */
export function canUseColor(item: { color: string; price: number }, ownedColors: Set<string>, balance: number) {
    return ownedColors.has(item.color) || balance >= item.price;
}

export function economyView(economy: Economy, levelId: string | null | undefined, selectedColor: string) {
    const balance = economyBalance(economy);
    return {
        totalBigCoins: economy.totalBigCoins,
        currentLevelBigCoins: collectedCoinSet(economy.bigCoinsByLevel, levelId).size,
        maxBigCoinsPerLevel: BIG_COIN_COUNT_PER_LEVEL,
        balance,
        shop: COLOR_SHOP.map((item) => ({
            ...item,
            owned: economy.ownedColors.has(item.color),
            selected: selectedColor.toLowerCase() === item.color.toLowerCase(),
            affordable: balance >= item.price,
        })),
    };
}
