import { canUseColor } from '../economy.ts';
import { getShopItem } from '../util.ts';
import { applyPlayerColor } from './color.ts';
import { state } from './context.ts';
import { getEconomyBalance, saveEconomy } from './economy-store.ts';
import { broadcastLocalPresence } from './realtime.ts';
import { sendState } from './sync.ts';

/** Buys the colour if the player does not have it yet, then paints the cube. Nothing happens without enough coins. */
export async function buyCubeColor(color: string) {
    const item = getShopItem(color);
    if (!item || !canUseColor(item, state.economy.ownedColors, getEconomyBalance())) {
        return;
    }

    state.economy.ownedColors.add(item.color);
    applyPlayerColor(item.color);
    saveEconomy();
    broadcastLocalPresence(true);
    await sendState();
}
