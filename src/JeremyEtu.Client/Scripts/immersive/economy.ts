// Economy: big coins, balance and colour shop. Pure functions; the game handles the storage and the messages.

import { BIG_COIN_COUNT_PER_LEVEL, COLOR_SHOP } from './config.ts';

type BigCoinsByLevel = Record<string, unknown>;

export function countTotalBigCoins(bigCoinsByLevel: BigCoinsByLevel): number {
    return Object.values(bigCoinsByLevel).reduce((total: number, coins) => {
        return total + Math.min(BIG_COIN_COUNT_PER_LEVEL, Array.isArray(coins) ? new Set(coins.map(String)).size : 0);
    }, 0);
}

export function collectedCoinSet(bigCoinsByLevel: BigCoinsByLevel, levelId: string | null): Set<string> {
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

export const shopItem = (color: unknown) => COLOR_SHOP.find((item) => item.color === color);

/** A colour already bought stays usable, whatever its price. */
export function canUseColor(item: { color: string; price: number }, ownedColors: Set<string>, balance: number) {
    return ownedColors.has(item.color) || balance >= item.price;
}

export function economyView(economy: Economy, levelId: string | null, selectedColor: string) {
    const balance = economyBalance(economy);
    return {
        currentLevelBigCoins: collectedCoinSet(economy.bigCoinsByLevel, levelId).size,
        maxBigCoinsPerLevel: BIG_COIN_COUNT_PER_LEVEL,
        balance,
        shop: COLOR_SHOP.map((item) => ({
            ...item,
            owned: economy.ownedColors.has(item.color),
            selected: selectedColor === item.color,
            affordable: balance >= item.price,
        })),
    };
}
