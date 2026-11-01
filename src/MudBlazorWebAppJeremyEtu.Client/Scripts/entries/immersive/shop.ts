import { colorPurchaseStatus } from '../../immersive/account.ts';
import { getShopItem } from '../../immersive/util.ts';
import { applyPlayerColor } from './color.ts';
import { state } from './context.ts';
import { getEconomyBalance, saveEconomy } from './economy-store.ts';
import { broadcastLocalPresence, joinRealtimeLevel } from './realtime.ts';
import { sendState } from './sync.ts';

export async function setPlayerColor(color: string) {
    const item = getShopItem(color);
    if (item && !state.economy.ownedColors.has(item.color)) {
        await buyCubeColor(item.color);
        return;
    }

    await selectCubeColor(item?.color || color);
}

export async function buyCubeColor(color: string) {
    const item = getShopItem(color);
    if (!item) {
        return false;
    }

    const status = colorPurchaseStatus(item, state.economy.ownedColors, getEconomyBalance());
    if (status === 'insufficient') {
        state.hud.message = 'Pas assez de grosses pièces';
        await sendState();
        return false;
    }

    if (status === 'affordable') {
        state.economy.ownedColors.add(item.color);
        saveEconomy();
        state.hud.message = `${item.name} débloquée`;
    }

    await selectCubeColor(item.color);
    return true;
}

async function selectCubeColor(color: string) {
    applyPlayerColor(color);
    saveEconomy();
    await joinRealtimeLevel(true);
    broadcastLocalPresence(true);
    await sendState();
}
