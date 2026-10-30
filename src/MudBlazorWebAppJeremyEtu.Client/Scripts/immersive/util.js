// @ts-check
import { BIG_COIN_COUNT_PER_LEVEL, COLOR_SHOP } from './config.js';

export function normalizePlayerName(name) {
    const value = `${name || ''}`.trim();
    return value.length > 0 ? value.slice(0, 32) : 'Invite';
}

export function trimLabel(value) {
    const label = String(value || 'Invite').trim();
    return label.length <= 18 ? label : `${label.slice(0, 17)}...`;
}

export function clampUnit(value, fallback = 0) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback;
}

export function isShopColor(color) {
    return COLOR_SHOP.some(item => item.color.toLowerCase() === String(color || '').toLowerCase());
}

export function getShopItem(color) {
    return COLOR_SHOP.find(item => item.color.toLowerCase() === String(color || '').toLowerCase());
}

export function getBigCoinY(index, difficulty, seed) {
    if (difficulty <= 3) {
        return [2.55, 3.45, 3.05][index];
    }

    if (difficulty <= 6) {
        return [3.4, 4.35, 3.9][(index + seed) % 3];
    }

    return [4.2, 5.05, 3.7][(index + seed) % 3];
}

export function hashText(text) {
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
        hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    }
    return hash;
}

export function overlapsPit(startX, endX, pits) {
    return pits.some(pit => startX < pit.x + pit.width + 4 && endX > pit.x - 4);
}

export function intersects(left, right) {
    return left.left < right.right && left.right > right.left && left.bottom < right.top && left.top > right.bottom;
}

export function isBigCoin(object) {
    return parsePayload(object.payload).bigCoin === true;
}

export function getBigCoinIndex(object) {
    return String(Math.max(1, Math.min(BIG_COIN_COUNT_PER_LEVEL, Number(parsePayload(object.payload).index) || 1)));
}

export function isEditableTarget(target) {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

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

export function readPayloadNumber(payload, key, fallback) {
    const parsed = parsePayload(payload);
    const value = Number(parsed[key]);
    return Number.isFinite(value) ? value : fallback;
}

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

export function getChordProgression(phrase) {
    return phrase % 2 === 0 ? [0, -5, -8, -3] : [0, -3, -7, -5];
}

export function noteFrequency(root, semitone) {
    return root * Math.pow(2, semitone / 12);
}

export function reportIgnoredError(scope, error) {
    console.debug(`[immersive] ${scope} ignoré :`, error);
}
