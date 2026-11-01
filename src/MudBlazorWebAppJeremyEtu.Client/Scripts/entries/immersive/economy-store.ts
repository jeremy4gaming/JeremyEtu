import { collectedCoinSet, countTotalBigCoins, economyBalance, economyView } from '../../immersive/economy.ts';
import { DEFAULT_CUBE_COLOR } from '../../immersive/config.ts';
import { parseEconomy } from '../../immersive/storage.ts';
import { reportIgnoredError } from '../../immersive/util.ts';
import { applyPlayerColor } from './color.ts';
import { state } from './context.ts';

export function restoreEconomy() {
    try {
        const economy = parseEconomy(localStorage.getItem('immersive-economy'));
        state.economy.bigCoinsByLevel = economy.bigCoinsByLevel;
        state.economy.ownedColors = economy.ownedColors;
        applyPlayerColor(economy.selectedColor);
    } catch (error) {
        reportIgnoredError('economy.restore', error);
        state.economy.bigCoinsByLevel = {};
        state.economy.ownedColors = new Set([DEFAULT_CUBE_COLOR]);
        applyPlayerColor(DEFAULT_CUBE_COLOR);
    }
    updateTotalBigCoins();
}

export function saveEconomy() {
    updateTotalBigCoins();
    localStorage.setItem(
        'immersive-economy',
        JSON.stringify({
            bigCoinsByLevel: state.economy.bigCoinsByLevel,
            ownedColors: [...state.economy.ownedColors],
            selectedColor: state.presence.color,
        })
    );
}

function updateTotalBigCoins() {
    state.economy.totalBigCoins = countTotalBigCoins(state.economy.bigCoinsByLevel);
}

export function getCollectedBigCoinSet(levelId: string | null | undefined) {
    return collectedCoinSet(state.economy.bigCoinsByLevel, levelId);
}

export function getEconomyBalance() {
    return economyBalance(state.economy);
}

export function getEconomyState() {
    return economyView(state.economy, state.level.id, state.presence.color);
}
