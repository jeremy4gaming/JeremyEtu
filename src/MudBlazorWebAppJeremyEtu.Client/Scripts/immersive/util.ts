import { BIG_COIN_COUNT_PER_LEVEL, COLOR_SHOP } from './config.ts';
import { required } from '../shared/required.ts';

export interface Bounds {
    left: number;
    right: number;
    bottom: number;
    top: number;
}

export function normalizePlayerName(name: unknown): string {
    const value = (typeof name === 'string' ? name : '').trim();
    return value.length > 0 ? value.slice(0, 32) : 'Invite';
}

export function trimLabel(value: unknown): string {
    const label = (typeof value === 'string' && value ? value : 'Invite').trim();
    return label.length <= 18 ? label : `${label.slice(0, 17)}...`;
}

export function clampUnit(value: unknown, fallback = 0): number {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback;
}

export function isShopColor(color: unknown): boolean {
    return COLOR_SHOP.some(
        (item) => item.color.toLowerCase() === (typeof color === 'string' ? color : '').toLowerCase()
    );
}

export function getShopItem(color: unknown) {
    return COLOR_SHOP.find(
        (item) => item.color.toLowerCase() === (typeof color === 'string' ? color : '').toLowerCase()
    );
}

export function getBigCoinY(index: number, difficulty: number, seed: number): number {
    if (difficulty <= 3) {
        return required([2.55, 3.45, 3.05][index], `bigCoinY[${index}]`);
    }

    if (difficulty <= 6) {
        return required([3.4, 4.35, 3.9][(index + seed) % 3], 'bigCoinY (mid)');
    }

    return required([4.2, 5.05, 3.7][(index + seed) % 3], 'bigCoinY (high)');
}

export function hashText(text: string): number {
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
        hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    }
    return hash;
}

export function overlapsPit(startX: number, endX: number, pits: { x: number; width: number }[]): boolean {
    return pits.some((pit) => startX < pit.x + pit.width + 4 && endX > pit.x - 4);
}

export function intersects(left: Bounds, right: Bounds): boolean {
    return left.left < right.right && left.right > right.left && left.bottom < right.top && left.top > right.bottom;
}

export function isBigCoin(object: { payload?: string | null }): boolean {
    return parsePayload(object.payload)['bigCoin'] === true;
}

export function getBigCoinIndex(object: { payload?: string | null }): string {
    return String(Math.max(1, Math.min(BIG_COIN_COUNT_PER_LEVEL, Number(parsePayload(object.payload)['index']) || 1)));
}

export function isEditableTarget(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))
    );
}

export function parsePayload(payload: string | null | undefined): Record<string, unknown> {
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

export function readPayloadNumber<T>(payload: string | null | undefined, key: string, fallback: T): number | T {
    const parsed = parsePayload(payload);
    const value = Number(parsed[key]);
    return Number.isFinite(value) ? value : fallback;
}

export function computeBounds(object: { x: number; y: number; width: number; height: number; type?: string }): Bounds {
    const bounds = {
        left: object.x,
        right: object.x + object.width,
        bottom: object.y,
        top: object.y + object.height,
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

export function getChordProgression(phrase: number): number[] {
    return phrase % 2 === 0 ? [0, -5, -8, -3] : [0, -3, -7, -5];
}

export function noteFrequency(root: number, semitone: number): number {
    return root * Math.pow(2, semitone / 12);
}

export function reportIgnoredError(scope: string, error: unknown): void {
    console.debug(`[immersive] ${scope} ignoré :`, error);
}
