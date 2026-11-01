import { required } from '../shared/required.ts';

export const API_BASE = '/api/game';
export const HUB_URL = '/hubs/immersive';
export const WORLD = {
    gravity: -34,
    baseJump: 15.25,
    runSpeed: 8.5,
    startX: 0,
    playerSize: 1.2,
    groundTop: 1,
    cameraHeight: 5.8,
    cameraDistance: 11,
    levelPadding: 12,
};

export const LEVEL_DURATION = {
    minSeconds: 30,
    maxSeconds: 90,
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
    { color: '#ef4444', name: 'Rouge neon', price: 12 },
];
export const DEFAULT_CUBE_COLOR = required(COLOR_SHOP[0], 'COLOR_SHOP[0]').color;
export const SETTINGS_STORAGE_KEY = 'immersive-settings-v1';
