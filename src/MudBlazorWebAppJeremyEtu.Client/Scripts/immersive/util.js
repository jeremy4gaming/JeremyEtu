// @ts-check
import { BIG_COIN_COUNT_PER_LEVEL, COLOR_SHOP } from './config.js';

/** @typedef {{ left: number, right: number, bottom: number, top: number }} Bounds */

/**
 * @param {unknown} name
 * @returns {string}
 */
export function normalizePlayerName(name) {
    const value = `${name || ''}`.trim();
    return value.length > 0 ? value.slice(0, 32) : 'Invite';
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function trimLabel(value) {
    const label = String(value || 'Invite').trim();
    return label.length <= 18 ? label : `${label.slice(0, 17)}...`;
}

/**
 * @param {unknown} value
 * @param {number} [fallback]
 * @returns {number}
 */
export function clampUnit(value, fallback = 0) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback;
}

/**
 * @param {unknown} color
 * @returns {boolean}
 */
export function isShopColor(color) {
    return COLOR_SHOP.some(item => item.color.toLowerCase() === String(color || '').toLowerCase());
}

/**
 * @param {unknown} color
 */
export function getShopItem(color) {
    return COLOR_SHOP.find(item => item.color.toLowerCase() === String(color || '').toLowerCase());
}

/**
 * @param {number} index
 * @param {number} difficulty
 * @param {number} seed
 * @returns {number}
 */
export function getBigCoinY(index, difficulty, seed) {
    if (difficulty <= 3) {
        return [2.55, 3.45, 3.05][index];
    }

    if (difficulty <= 6) {
        return [3.4, 4.35, 3.9][(index + seed) % 3];
    }

    return [4.2, 5.05, 3.7][(index + seed) % 3];
}

/**
 * @param {string} text
 * @returns {number}
 */
export function hashText(text) {
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
        hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    }
    return hash;
}

/**
 * @param {number} startX
 * @param {number} endX
 * @param {{ x: number, width: number }[]} pits
 * @returns {boolean}
 */
export function overlapsPit(startX, endX, pits) {
    return pits.some(pit => startX < pit.x + pit.width + 4 && endX > pit.x - 4);
}

/**
 * @param {Bounds} left
 * @param {Bounds} right
 * @returns {boolean}
 */
export function intersects(left, right) {
    return left.left < right.right && left.right > right.left && left.bottom < right.top && left.top > right.bottom;
}

/**
 * @param {{ payload?: string | null }} object
 * @returns {boolean}
 */
export function isBigCoin(object) {
    return parsePayload(object.payload).bigCoin === true;
}

/**
 * @param {{ payload?: string | null }} object
 * @returns {string}
 */
export function getBigCoinIndex(object) {
    return String(Math.max(1, Math.min(BIG_COIN_COUNT_PER_LEVEL, Number(parsePayload(object.payload).index) || 1)));
}

/**
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isEditableTarget(target) {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

/**
 * @param {string | null | undefined} payload
 * @returns {Record<string, unknown>}
 */
export function parsePayload(payload) {
    if (!payload) {
        return {};
    }

    try {
        return JSON.parse(payload);
    } catch (error) {
        reportIgnoredError('util.parse', error);
        return {};
    }
}

/**
 * @template T
 * @param {string | null | undefined} payload
 * @param {string} key
 * @param {T} fallback
 * @returns {number | T}
 */
export function readPayloadNumber(payload, key, fallback) {
    const parsed = parsePayload(payload);
    const value = Number(parsed[key]);
    return Number.isFinite(value) ? value : fallback;
}

/**
 * @param {{ x: number, y: number, width: number, height: number, type?: string }} object
 * @returns {Bounds}
 */
export function computeBounds(object) {
    const bounds = {
        left: object.x,
        right: object.x + object.width,
        bottom: object.y,
        top: object.y + object.height
    };
    if (object.type === 'Spike') {
        const inset = object.width * 0.18;
        bounds.left += inset;
        bounds.right -= inset;
        bounds.top -= object.height * 0.08;
    } else if (object.type === 'Saw') {
        const inset = object.width * 0.1;
        bounds.left += inset;
        bounds.right -= inset;
        bounds.bottom += inset;
        bounds.top -= inset;
    }
    return bounds;
}

/**
 * @param {number} phrase
 * @returns {number[]}
 */
export function getChordProgression(phrase) {
    return phrase % 2 === 0 ? [0, -5, -8, -3] : [0, -3, -7, -5];
}

/**
 * @param {number} root
 * @param {number} semitone
 * @returns {number}
 */
export function noteFrequency(root, semitone) {
    return root * Math.pow(2, semitone / 12);
}

/**
 * @param {string} scope
 * @param {unknown} error
 * @returns {void}
 */
export function reportIgnoredError(scope, error) {
    console.debug(`[immersive] ${scope} ignoré :`, error);
}
