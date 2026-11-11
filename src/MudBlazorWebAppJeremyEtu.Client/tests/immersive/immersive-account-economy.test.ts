import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    authFailureMessage,
    authSuccessMessage,
    colorPurchaseStatus,
    persistAccount,
    persistLocalProfile,
} from '../../Scripts/immersive/account.ts';
import { countTotalBigCoins, collectedCoinSet, economyBalance, economyView } from '../../Scripts/immersive/economy.ts';
import { createResources } from '../../Scripts/immersive/resources.ts';
import { themeKeyFor } from '../../Scripts/immersive/themes.ts';

void test('a purchase is owned, affordable or insufficient, and owning a colour wins over price', () => {
    const owned = new Set(['#22d3ee']);
    assert.equal(colorPurchaseStatus({ color: '#22d3ee', price: 0 }, owned, 0), 'owned');
    assert.equal(colorPurchaseStatus({ color: '#f472b6', price: 2 }, owned, 2), 'affordable');
    assert.equal(colorPurchaseStatus({ color: '#f472b6', price: 2 }, owned, 1), 'insufficient');
});

void test('auth messages describe login and sign-up outcomes', () => {
    assert.equal(authFailureMessage('login'), 'Connexion refusée');
    assert.equal(authFailureMessage('register'), 'Inscription impossible');
    assert.equal(authSuccessMessage('login', 'Ada'), 'Connecté: Ada');
    assert.equal(authSuccessMessage('register', 'Ada'), 'Compte créé: Ada');
});

void test('persisting an account stores the token and profile, and a local profile clears the token', () => {
    const values = new Map<string, string>([['immersive-token', 'old']]);
    const storage = {
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
    };
    persistAccount(storage, 'abc', { displayName: 'Ada' });
    assert.equal(values.get('immersive-token'), 'abc');
    assert.equal(values.get('immersive-profile'), '{"displayName":"Ada"}');
    persistLocalProfile(storage, { displayName: 'Bo' });
    assert.equal(values.has('immersive-token'), false);
    assert.equal(values.get('immersive-profile'), '{"displayName":"Bo"}');
});

void test('a denied storage never breaks the account flow', () => {
    const denied = {
        setItem() {
            throw new Error('denied');
        },
        removeItem() {
            throw new Error('denied');
        },
    };
    assert.doesNotThrow(() => persistAccount(denied, 'abc', {}));
    assert.doesNotThrow(() => persistLocalProfile(denied, {}));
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

void test('theme names map to a fixed palette key, with neon as the fallback', () => {
    assert.equal(themeKeyFor('Volcanic Finale'), 'volcanic');
    assert.equal(themeKeyFor('Sunrise'), 'sunrise');
    assert.equal(themeKeyFor(undefined), 'neon');
    assert.equal(themeKeyFor('Unknown'), 'neon');
});

void test('releasing resources removes listeners and clears timers exactly once', () => {
    const calls: [string, number][] = [];
    const host = {
        setTimeout: (_callback: () => void, delay: number) => {
            calls.push(['setTimeout', delay]);
            return 7;
        },
        setInterval: (_callback: () => void, delay: number) => {
            calls.push(['setInterval', delay]);
            return 8;
        },
        clearTimeout: (id: number) => calls.push(['clearTimeout', id]),
        clearInterval: (id: number) => calls.push(['clearInterval', id]),
        requestAnimationFrame: () => 9,
        cancelAnimationFrame: (id: number) => calls.push(['cancelAnimationFrame', id]),
    };
    const listeners: [string, string, unknown][] = [];
    const target = {
        addEventListener: (type: string, handler: unknown) => listeners.push(['add', type, handler]),
        removeEventListener: (type: string, handler: unknown) => listeners.push(['remove', type, handler]),
    } as unknown as EventTarget;
    const resources = createResources(host as unknown as Window & typeof globalThis);
    const handler = () => {};
    resources.listen(target, 'resize', handler);
    resources.timeout(() => {}, 520);
    resources.interval(() => {}, 40);
    resources.frame(() => {});
    resources.release();
    resources.release();

    assert.deepEqual(listeners, [
        ['add', 'resize', handler],
        ['remove', 'resize', handler],
    ]);
    assert.deepEqual(
        calls.filter(([name]) => name === 'cancelAnimationFrame'),
        [['cancelAnimationFrame', 9]]
    );
    assert.ok(calls.some(([name, id]) => name === 'clearTimeout' && id === 7));
    assert.ok(calls.some(([name, id]) => name === 'clearInterval' && id === 8));
});

void test('a timer cleared by its owner is not cleared again on release', () => {
    const cleared: number[] = [];
    const host = {
        setTimeout: () => 3,
        setInterval: () => 4,
        clearTimeout: (id: number) => cleared.push(id),
        clearInterval: () => {},
        requestAnimationFrame: () => 0,
        cancelAnimationFrame: () => {},
    };
    const resources = createResources(host as unknown as Window & typeof globalThis);
    const id = resources.interval(() => {}, 25);
    resources.clearTimer(id);
    resources.release();
    assert.deepEqual(cleared, [4]);
});
