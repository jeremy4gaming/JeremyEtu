import { required } from '../shared/required.ts';

/** Lengths in units of the game, times in beats of the song. The server has the same ones (RaceReplay.cs). */
export const WORLD = {
    /** Side of the cube. The ground is at 0. */
    cube: 1,
    speed: 4,
    gravity: 18,
    /** A jump lands one beat after it left. */
    jump: 9.075,
    /** Share of its weight that a ship climbs with, and sinks with. */
    wings: 0.5,
    shipSpeed: 4.5,
    /** Share of its weight that a saucer falls with. One hop per beat keeps it at the same height. */
    float: 2 / 3,
    hop: 6.1,
};

export const BIG_COIN_COUNT_PER_LEVEL = 3;
export const COLOR_SHOP = [
    { color: '#22d3ee', name: 'Cyan', price: 0 },
    { color: '#f472b6', name: 'Rose', price: 2 },
    { color: '#a3e635', name: 'Lime', price: 3 },
    { color: '#facc15', name: 'Or', price: 4 },
    { color: '#fb7185', name: 'Corail', price: 5 },
    { color: '#c084fc', name: 'Violet', price: 6 },
    { color: '#ffffff', name: 'Chrome', price: 8 },
    { color: '#38bdf8', name: 'Azur', price: 10 },
    { color: '#ef4444', name: 'Rouge néon', price: 12 },
];
export const DEFAULT_CUBE_COLOR = required(COLOR_SHOP[0], 'COLOR_SHOP[0]').color;
export const SETTINGS_STORAGE_KEY = 'immersive-settings-v1';
