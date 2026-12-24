import assert from 'node:assert/strict';
import test from 'node:test';

const kept = new Map<string, string>();
const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
};
Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    location: { protocol: 'http:', host: 'localhost' },
});
const useStorage = (value: unknown) => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true });

const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { getPlayerName } = await import('../../Scripts/immersive/runtime/players.ts');
const { restorePlayerName, setPlayerName } = await import('../../Scripts/immersive/runtime/player-name.ts');

void test('a name is kept for the next visit', async () => {
    useStorage(storage);
    await setPlayerName('  Zoé  ');
    state.playerName = '';
    restorePlayerName();
    assert.deepEqual([state.playerName, getPlayerName()], ['Zoé', 'Zoé']);
});

void test('without a name, the others see « Invité » and the field stays empty', async () => {
    useStorage(storage);
    await setPlayerName('   ');
    restorePlayerName();
    assert.deepEqual([state.playerName, getPlayerName()], ['', 'Invité']);
});

void test('a browser that keeps nothing still lets the player choose a name', async () => {
    const refuse = () => {
        throw new Error('denied');
    };
    useStorage({ getItem: refuse, setItem: refuse });
    await setPlayerName('Ada');
    restorePlayerName();
    assert.equal(getPlayerName(), 'Ada');
});
