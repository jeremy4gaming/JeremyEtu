// Cosmetics to unlock: outfits, boards, scarves and trails.
import type { Feat } from './feats.ts';
import { deepFreeze } from '../../../shared/freeze.ts';
import { required } from '../../../shared/required.ts';

export const COSMETIC_SLOTS = ['outfit', 'board', 'scarf', 'trail'] as const;
export type CosmeticSlot = (typeof COSMETIC_SLOTS)[number];

/** What a cosmetic can reward. */
export type CosmeticFeat = Extract<
    Feat,
    { kind: 'level' | 'stars' | 'medal' | 'mission' | 'achievement' | 'chapter' | 'memories' }
>;

interface Cosmetic {
    id: string;
    slot: CosmeticSlot;
    name: string;
    /** Null keeps the look of the landscape. */
    color: string | null;
    /** What gives it; null when it is there from the start. */
    feat: CosmeticFeat | null;
}

export const COSMETICS: readonly Cosmetic[] = deepFreeze<Cosmetic[]>([
    { id: 'S0', slot: 'scarf', name: 'Couleur du paysage', color: null, feat: null },
    {
        id: 'S1',
        slot: 'scarf',
        name: 'Fil d’aube',
        color: '#f7c9a0',
        feat: { kind: 'chapter', id: 'ch1' },
    },
    { id: 'S2', slot: 'scarf', name: 'Rose des falaises', color: '#e58a93', feat: { kind: 'level', level: 2 } },
    { id: 'S3', slot: 'scarf', name: 'Vert des sources', color: '#7fc0a2', feat: { kind: 'level', level: 4 } },
    { id: 'S4', slot: 'scarf', name: 'Indigo', color: '#4b4f9e', feat: { kind: 'level', level: 6 } },
    { id: 'S5', slot: 'scarf', name: 'Lanterne', color: '#ffb54d', feat: { kind: 'mission', id: 'M08' } },
    { id: 'S6', slot: 'scarf', name: 'Ivoire', color: '#f3ecd9', feat: { kind: 'level', level: 9 } },
    {
        id: 'S7',
        slot: 'scarf',
        name: 'Aurore',
        color: '#ff9d7a',
        feat: { kind: 'chapter', id: 'ch5' },
    },
    { id: 'S8', slot: 'scarf', name: 'Encre de nuit', color: '#1d2340', feat: { kind: 'mission', id: 'M29' } },
    { id: 'S9', slot: 'scarf', name: 'Cuivre', color: '#b8683d', feat: { kind: 'level', level: 13 } },
    { id: 'S10', slot: 'scarf', name: 'Soie de lune', color: '#c9c6ee', feat: { kind: 'level', level: 17 } },
    { id: 'B0', slot: 'board', name: 'Planche du village', color: null, feat: null },
    {
        id: 'B1',
        slot: 'board',
        name: 'Grès',
        color: '#c98a64',
        feat: { kind: 'chapter', id: 'ch2' },
    },
    { id: 'B2', slot: 'board', name: 'Cèdre clair', color: '#d9b48a', feat: { kind: 'level', level: 3 } },
    { id: 'B3', slot: 'board', name: 'Laiton', color: '#c9a24a', feat: { kind: 'mission', id: 'M14' } },
    { id: 'B4', slot: 'board', name: 'Obsidienne', color: '#2a2530', feat: { kind: 'level', level: 11 } },
    { id: 'B5', slot: 'board', name: 'Nacre', color: '#e8e4f0', feat: { kind: 'mission', id: 'M28' } },
    { id: 'B6', slot: 'board', name: 'Sablier', color: '#e0c28f', feat: { kind: 'level', level: 19 } },
    { id: 'T0', slot: 'trail', name: 'Sable', color: null, feat: null },
    {
        id: 'T1',
        slot: 'trail',
        name: 'Lucioles',
        color: '#e8f59a',
        feat: { kind: 'chapter', id: 'ch3' },
    },
    { id: 'T2', slot: 'trail', name: 'Pétales', color: '#f4b6c8', feat: { kind: 'level', level: 7 } },
    { id: 'T3', slot: 'trail', name: 'Braises', color: '#ff7a3d', feat: { kind: 'mission', id: 'M20' } },
    { id: 'T4', slot: 'trail', name: 'Poussière d’étoiles', color: '#dfe6ff', feat: { kind: 'mission', id: 'M30' } },
    {
        id: 'T5',
        slot: 'trail',
        name: 'Souvenirs',
        color: '#f2d9b0',
        feat: { kind: 'memories' },
    },
    { id: 'T6', slot: 'trail', name: 'Aube nouvelle', color: '#ffd9a8', feat: { kind: 'achievement', id: 'A20' } },
    { id: 'O0', slot: 'outfit', name: 'Manteau de route', color: null, feat: null },
    {
        id: 'O1',
        slot: 'outfit',
        name: 'Veilleuse',
        color: '#5a6a9c',
        feat: { kind: 'chapter', id: 'ch4' },
    },
    { id: 'O2', slot: 'outfit', name: 'Caravanière', color: '#b5774e', feat: { kind: 'level', level: 5 } },
    {
        id: 'O3',
        slot: 'outfit',
        name: 'Cartographe',
        color: '#6f8a6a',
        feat: { kind: 'mission', id: 'M25' },
    },
    {
        id: 'O4',
        slot: 'outfit',
        name: 'Ysé à la clochette',
        color: '#d8a95b',
        feat: { kind: 'chapter', id: 'ch5' },
    },
    { id: 'O5', slot: 'outfit', name: 'Enfant du vent', color: '#9fc3d6', feat: { kind: 'level', level: 15 } },
    {
        id: 'O6',
        slot: 'outfit',
        name: 'Répertoire',
        color: '#8d6fb0',
        feat: { kind: 'achievement', id: 'A19' },
    },
    { id: 'T7', slot: 'trail', name: 'Or du couchant', color: '#ffc861', feat: { kind: 'medal', tier: 3, count: 1 } },
    {
        id: 'B8',
        slot: 'board',
        name: 'Argent des crêtes',
        color: '#cfd6e0',
        feat: { kind: 'medal', tier: 2, count: 3 },
    },
    { id: 'S13', slot: 'scarf', name: 'Quatre vents', color: '#e9b04f', feat: { kind: 'medal', tier: 3, count: 4 } },
    { id: 'O8', slot: 'outfit', name: 'Tempêtière', color: '#a36a4a', feat: { kind: 'medal', tier: 4, count: 1 } },
    { id: 'S11', slot: 'scarf', name: 'Voie lactée', color: '#d8def7', feat: { kind: 'stars', stars: 5 } },
    { id: 'B7', slot: 'board', name: 'Météore', color: '#6d6f8c', feat: { kind: 'stars', stars: 15 } },
    { id: 'O7', slot: 'outfit', name: 'Manteau d’étoiles', color: '#2e3563', feat: { kind: 'stars', stars: 25 } },
    { id: 'T8', slot: 'trail', name: 'Queue de comète', color: '#bfe3ff', feat: { kind: 'stars', stars: 35 } },
    { id: 'S12', slot: 'scarf', name: 'Nuit claire', color: '#8fa0d8', feat: { kind: 'stars', stars: 45 } },
]);

type Outfit = Record<CosmeticSlot, string>;

export const DEFAULT_EQUIPPED: Readonly<Outfit> = Object.freeze({
    outfit: 'O0',
    board: 'B0',
    scarf: 'S0',
    trail: 'T0',
});

export const cosmeticById = (id: string) =>
    required(
        COSMETICS.find((cosmetic) => cosmetic.id === id),
        id
    );
