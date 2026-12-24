import { ACT_LENGTH } from './constants.ts';
import { hash } from './noise.ts';
import { required } from '../../shared/required.ts';
import type { BiomeKind } from './types.ts';

// Authored level id -> biome kind. Exact ids only: an unknown id keeps the
// historical 'desert' fallback instead of guessing from fragments of its name.
const BIOME_KINDS: Readonly<Record<string, BiomeKind>> = Object.freeze({
    'aube-des-dunes': 'desert',
    'les-falaises-roses': 'canyon',
    'jardins-du-ciel': 'oasis',
    'arches-de-lune': 'ruins',
    // Voyage finale (story-exclusive): a dunes-rhythm desert under its own dawn palette.
    'aube-retrouvee': 'desert',
});
// Per-biome seeds and relief; the first three values predate 'ruins' and must not change.
const BIOME_SALTS: Readonly<Record<BiomeKind, number>> = Object.freeze({
    desert: 43,
    canyon: 71,
    oasis: 109,
    ruins: 157,
});
const RELIEF_AMPLITUDES: Readonly<Record<BiomeKind, number>> = Object.freeze({
    desert: 1,
    canyon: 1.25,
    oasis: 0.8,
    ruins: 0.7,
});

export function biomeKind(levelId: string | null | undefined): BiomeKind {
    if (typeof levelId !== 'string' || !Object.hasOwn(BIOME_KINDS, levelId)) return 'desert';
    return required(BIOME_KINDS[levelId], `biome of level ${levelId}`);
}

// Small, seeded rhythmic variations; the first act teaches an unchanging line.
export function rewardOffset(levelId: string | null | undefined, actIndex: number, slot: number) {
    if (actIndex === 0 || ![108, 124, 140].includes(slot)) return 0;
    return required(
        [-2, 0, 1][Math.floor(hash(actIndex * 7 + slot, BIOME_SALTS[biomeKind(levelId)]) * 3)],
        'reward offset'
    );
}

const moods: Record<BiomeKind, string[]> = {
    desert: ['Dunes de verre', 'Vestiges ensablés', 'Caravane des vents', 'Mer dorée', 'Sanctuaires oubliés'],
    canyon: ['Portes de pierre', 'Gorges écarlates', 'Forêt de flèches', 'Ponts anciens', 'Hauts plateaux'],
    oasis: ['Jardins suspendus', 'Rives des lucioles', 'Bosquets bleus', 'Temple des sources', 'Palmeraie nocturne'],
    ruins: [
        'Colonnade du silence',
        'Terrasses d’argent',
        'Aqueduc endormi',
        'Cour des lanternes',
        'Veille des étoiles',
    ],
};

// Direct-mapped, fixed-size phrase cache per biome. A miss always reconstructs
// from phrase indices, never from cache history; distant chunks stay identical
// regardless of loading order. Each entry holds all five corrected slots.
const PHRASE_CACHE_SIZE = 32;
const phraseCache: Record<string, ({ phrase: number; order: number[] } | undefined)[]> = Object.fromEntries(
    Object.keys(moods).map((kind) => [kind, Array(PHRASE_CACHE_SIZE)])
);

function actVariant(index: number, kind: BiomeKind) {
    const phrase = Math.floor(index / 5);
    const slot = index % 5;
    const cache = required(phraseCache[kind], `phrase cache ${kind}`);
    const cacheSlot = phrase % PHRASE_CACHE_SIZE;
    const cached = cache[cacheSlot];
    if (cached?.phrase === phrase) return required(cached.order[slot], 'phrase order slot');

    const salt = BIOME_SALTS[kind];
    const order = phraseOrder(phrase, salt);
    if (phrase > 0) {
        // Swapping only slots 0 and 1 never changes the preceding phrase's last slot.
        const previous = phraseOrder(phrase - 1, salt)[4];
        if (order[0] === previous) exchange(order, 0, 1);
    }
    cache[cacheSlot] = { phrase, order };
    return required(order[slot], 'phrase order slot');
}

function phraseOrder(phrase: number, salt: number) {
    const order = [0, 1, 2, 3, 4];
    for (let position = 4; position > 0; position--) {
        const swap = Math.floor(hash(phrase * 5 + position, salt) * (position + 1));
        exchange(order, position, swap);
    }
    return order;
}

function exchange(order: number[], i: number, j: number) {
    const value = required(order[i], 'order[i]');
    order[i] = required(order[j], 'order[j]');
    order[j] = value;
}

export function worldAct(levelId: string | null | undefined, x: number) {
    const index = Math.max(0, Math.floor(x / ACT_LENGTH));
    const kind = biomeKind(levelId);
    const variant = actVariant(index, kind);
    return { index, kind, variant, name: required(moods[kind][variant], 'mood name'), start: index * ACT_LENGTH };
}

// Zero at each act boundary, so the terrain and rider collision stay seamless.
export function journeyRelief(levelId: string | null | undefined, x: number) {
    if (x <= 0) return 0;
    const act = worldAct(levelId, x);
    const t = (x - act.start) / ACT_LENGTH;
    const envelope = Math.sin(Math.PI * t) ** 2;
    const seed = hash(act.index, 18) * Math.PI * 2;
    const amplitude = RELIEF_AMPLITUDES[act.kind];
    return envelope * amplitude * (Math.sin(t * Math.PI * 6 + seed) * 0.63 + Math.sin(t * Math.PI * 12 - seed) * 0.24);
}
