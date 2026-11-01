// Cosmétiques débloquables : tenues, planches, écharpes et traînées.
import { deepFreeze } from './Freeze.ts';

// ---------------------------------------------------------------- cosmetics
// source: { type: 'default' | 'level' | 'mission' | 'chapter' | 'ending' | 'memories' | 'achievement', ... }
// fallback: alternative source used while the primary one is feature-gated.
// color: suggested tint (ArtDirection review pending); null = current look.
export const COSMETIC_SLOTS = deepFreeze(['outfit', 'board', 'scarf', 'trail']);

export const COSMETICS = deepFreeze([
    { id: 'S0', slot: 'scarf', name: 'Couleur du biome', color: null, source: { type: 'default' } },
    {
        id: 'S1',
        slot: 'scarf',
        name: "Fil d'aube",
        color: '#f7c9a0',
        source: { type: 'chapter', id: 'ch1' },
        requires: ['voyage'],
    },
    { id: 'S2', slot: 'scarf', name: 'Rose des falaises', color: '#e58a93', source: { type: 'level', level: 2 } },
    { id: 'S3', slot: 'scarf', name: 'Vert des sources', color: '#7fc0a2', source: { type: 'level', level: 4 } },
    { id: 'S4', slot: 'scarf', name: 'Indigo', color: '#4b4f9e', source: { type: 'level', level: 6 } },
    { id: 'S5', slot: 'scarf', name: 'Lanterne', color: '#ffb54d', source: { type: 'mission', id: 'M08' } },
    { id: 'S6', slot: 'scarf', name: 'Ivoire', color: '#f3ecd9', source: { type: 'level', level: 9 } },
    {
        id: 'S7',
        slot: 'scarf',
        name: 'Aurore',
        color: '#ff9d7a',
        source: { type: 'chapter', id: 'ch5' },
        requires: ['voyage'],
    },
    { id: 'S8', slot: 'scarf', name: 'Encre de nuit', color: '#1d2340', source: { type: 'mission', id: 'M29' } },
    { id: 'S9', slot: 'scarf', name: 'Cuivre', color: '#b8683d', source: { type: 'level', level: 13 } },
    { id: 'S10', slot: 'scarf', name: 'Soie de lune', color: '#c9c6ee', source: { type: 'level', level: 17 } },
    { id: 'B0', slot: 'board', name: 'Planche du village', color: null, source: { type: 'default' } },
    {
        id: 'B1',
        slot: 'board',
        name: 'Grès',
        color: '#c98a64',
        source: { type: 'chapter', id: 'ch2' },
        requires: ['voyage'],
    },
    { id: 'B2', slot: 'board', name: 'Cèdre clair', color: '#d9b48a', source: { type: 'level', level: 3 } },
    { id: 'B3', slot: 'board', name: 'Laiton', color: '#c9a24a', source: { type: 'mission', id: 'M14' } },
    { id: 'B4', slot: 'board', name: 'Obsidienne', color: '#2a2530', source: { type: 'level', level: 11 } },
    { id: 'B5', slot: 'board', name: 'Nacre', color: '#e8e4f0', source: { type: 'mission', id: 'M28' } },
    { id: 'B6', slot: 'board', name: 'Sablier', color: '#e0c28f', source: { type: 'level', level: 19 } },
    { id: 'T0', slot: 'trail', name: 'Sable', color: null, source: { type: 'default' } },
    {
        id: 'T1',
        slot: 'trail',
        name: 'Lucioles',
        color: '#e8f59a',
        source: { type: 'chapter', id: 'ch3' },
        requires: ['voyage'],
    },
    { id: 'T2', slot: 'trail', name: 'Pétales', color: '#f4b6c8', source: { type: 'level', level: 7 } },
    { id: 'T3', slot: 'trail', name: 'Braises', color: '#ff7a3d', source: { type: 'mission', id: 'M20' } },
    { id: 'T4', slot: 'trail', name: "Poussière d'étoiles", color: '#dfe6ff', source: { type: 'mission', id: 'M30' } },
    {
        id: 'T5',
        slot: 'trail',
        name: 'Souvenirs',
        color: '#f2d9b0',
        source: { type: 'memories' },
        requires: ['voyage'],
    },
    { id: 'T6', slot: 'trail', name: 'Aube nouvelle', color: '#ffd9a8', source: { type: 'achievement', id: 'A20' } },
    { id: 'O0', slot: 'outfit', name: 'Manteau de route', color: null, source: { type: 'default' } },
    {
        id: 'O1',
        slot: 'outfit',
        name: 'Veilleuse',
        color: '#5a6a9c',
        source: { type: 'chapter', id: 'ch4' },
        requires: ['voyage'],
    },
    { id: 'O2', slot: 'outfit', name: 'Caravanière', color: '#b5774e', source: { type: 'level', level: 5 } },
    {
        id: 'O3',
        slot: 'outfit',
        name: 'Cartographe',
        color: '#6f8a6a',
        source: { type: 'mission', id: 'M25' },
        fallback: { type: 'level', level: 10 },
    },
    {
        id: 'O4',
        slot: 'outfit',
        name: 'Ysé — la clochette',
        color: '#d8a95b',
        source: { type: 'ending' },
        requires: ['voyage'],
    },
    { id: 'O5', slot: 'outfit', name: 'Enfant du vent', color: '#9fc3d6', source: { type: 'level', level: 15 } },
    {
        id: 'O6',
        slot: 'outfit',
        name: 'Répertoire',
        color: '#8d6fb0',
        source: { type: 'achievement', id: 'A19' },
        requires: ['grab', 'grind'],
    },
    // Flow V4 — medals (Libre records, `medal`: at least `tier` on `count` levels) and stars (past level 20).
    { id: 'T7', slot: 'trail', name: 'Or du couchant', color: '#ffc861', source: { type: 'medal', tier: 3, count: 1 } },
    {
        id: 'B8',
        slot: 'board',
        name: 'Argent des crêtes',
        color: '#cfd6e0',
        source: { type: 'medal', tier: 2, count: 3 },
    },
    { id: 'S13', slot: 'scarf', name: 'Quatre vents', color: '#e9b04f', source: { type: 'medal', tier: 3, count: 4 } },
    { id: 'O8', slot: 'outfit', name: 'Tempêtière', color: '#a36a4a', source: { type: 'medal', tier: 4, count: 1 } },
    { id: 'S11', slot: 'scarf', name: 'Voie lactée', color: '#d8def7', source: { type: 'stars', stars: 5 } },
    { id: 'B7', slot: 'board', name: 'Météore', color: '#6d6f8c', source: { type: 'stars', stars: 15 } },
    { id: 'O7', slot: 'outfit', name: "Manteau d'étoiles", color: '#2e3563', source: { type: 'stars', stars: 25 } },
    { id: 'T8', slot: 'trail', name: 'Queue de comète', color: '#bfe3ff', source: { type: 'stars', stars: 35 } },
    { id: 'S12', slot: 'scarf', name: 'Nuit claire', color: '#8fa0d8', source: { type: 'stars', stars: 45 } },
]);

export const DEFAULT_EQUIPPED = deepFreeze({ outfit: 'O0', board: 'B0', scarf: 'S0', trail: 'T0' });

export function cosmeticById(id: string) {
    return COSMETICS.find((item) => item.id === id) ?? null;
}
