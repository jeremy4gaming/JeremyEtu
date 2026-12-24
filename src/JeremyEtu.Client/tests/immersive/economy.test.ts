import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    canUseColor,
    collectedCoinSet,
    countTotalBigCoins,
    economyBalance,
    economyView,
} from '../../Scripts/immersive/economy.ts';

void test('a colour can be used once bought, or with enough coins to buy it', () => {
    const owned = new Set(['#22d3ee', '#c084fc']);
    assert.equal(canUseColor({ color: '#c084fc', price: 6 }, owned, 0), true);
    assert.equal(canUseColor({ color: '#f472b6', price: 2 }, owned, 2), true);
    assert.equal(canUseColor({ color: '#f472b6', price: 2 }, owned, 1), false);
});

void test('big coins count at most three per level and the balance is what remains after the shop', () => {
    const bigCoinsByLevel = { a: ['1', '2', '3', '3'], b: ['1'], c: 'bad' };
    assert.equal(countTotalBigCoins(bigCoinsByLevel), 4);
    assert.deepEqual([...collectedCoinSet(bigCoinsByLevel, 'a')], ['1', '2', '3']);
    assert.equal(
        economyBalance({ totalBigCoins: 4, bigCoinsByLevel: {}, ownedColors: new Set(['#22d3ee', '#f472b6']) }),
        2
    );
    assert.equal(
        economyBalance({ totalBigCoins: 0, bigCoinsByLevel: {}, ownedColors: new Set(['#22d3ee', '#f472b6']) }),
        0
    );
});

void test('the economy view marks the selected, owned and affordable shop entries', () => {
    const view = economyView(
        { totalBigCoins: 3, bigCoinsByLevel: { x: ['1'] }, ownedColors: new Set(['#22d3ee']) },
        'x',
        '#22D3EE'
    );
    assert.equal(view.currentLevelBigCoins, 1);
    assert.equal(view.balance, 3);
    const cyan = view.shop.find((item) => item.color === '#22d3ee');
    assert.ok(cyan);
    assert.equal(cyan.selected, true);
    assert.equal(cyan.owned, true);
    assert.equal(view.shop.find((item) => item.color === '#f472b6')?.affordable, true);
    assert.equal(view.shop.find((item) => item.color === '#ef4444')?.affordable, false);
});
