// In-run progression notices: French text per effect, and a throttled queue
// (≤ 1 per NOTICE_INTERVAL, the freshest NOTICE_QUEUE kept).
import { biomeById } from '../../meta/Catalog.ts';
import { cosmeticById } from '../../meta/Progression.ts';
import type { Effect as MetaEffect } from '../../meta/Progression.ts';
import type { TimerHandle } from './types.ts';

export const NOTICE_INTERVAL = 4000;
export const NOTICE_QUEUE = 3;

type NoticeFlags = { quiet: boolean; words: boolean };
type NoticeText = (effect: MetaEffect, flags: NoticeFlags) => string | null;

const NOTICE_TEXT = new Map<string, NoticeText>([
    [
        'missionComplete',
        (effect, { words }) => {
            const label = effect['echo'] ? 'ÉCHO ACCOMPLI' : 'MISSION ACCOMPLIE';
            return words || !(typeof effect['xp'] === 'number' && effect['xp'] > 0)
                ? label
                : `${label} · +${effect['xp']} XP`;
        },
    ],
    ['achievement', (effect, { quiet }) => (quiet ? null : `SUCCÈS · ${String(effect['name']).toUpperCase()}`)],
    [
        'unlock',
        (effect, { quiet }) => {
            if (quiet) return null;
            const item = typeof effect['id'] === 'string' ? cosmeticById(effect['id']) : null;
            return item ? `NOUVEL OBJET · ${item.name.toUpperCase()}` : null;
        },
    ],
    ['epilogue', () => 'TOUS LES SOUVENIRS · ÉPILOGUE'],
    [
        'biome',
        (effect, { quiet }) => {
            if (quiet) return null;
            const biome = typeof effect['levelId'] === 'string' ? biomeById(effect['levelId']) : null;
            return biome ? `UN HORIZON S'OUVRE · ${biome.name.toUpperCase()}` : "UN HORIZON S'OUVRE";
        },
    ],
]);

// French in-run notice for one effect, or null (progress ticks go to the tracker).
// `quiet`: the player's « notices discrètes » option. `words`: Voyage / Zen show
// words only, never numbers (ISS-030). Memories and chapter ends are voiced by
// Simulation / the HUD story layer in Voyage, so the bridge stays silent on them.
export function noticeFor(
    effect: MetaEffect,
    { quiet = false, words = false }: { quiet?: boolean; words?: boolean } = {}
): string | null {
    return NOTICE_TEXT.get(effect.kind)?.(effect, { quiet, words }) ?? null;
}

export interface NoticeQueueOptions {
    onNotice: ((message: string) => void) | null;
    now: () => number;
    setTimer: ((handler: () => void, ms: number) => TimerHandle) | undefined;
    clearTimer: ((handle: TimerHandle) => void) | undefined;
    isDisposed: () => boolean;
}

export function createNoticeQueue({ onNotice, now, setTimer, clearTimer, isDisposed }: NoticeQueueOptions) {
    const notices: string[] = [];
    let timer: TimerHandle | null = null;
    let lastNotice = -Infinity;

    function showNext() {
        timer = null;
        if (isDisposed() || !notices.length) return;
        const message = notices.shift() as string;
        lastNotice = now();
        try {
            onNotice?.(message);
        } catch (error) {
            console.error('[meta] onNotice failed', error);
        }
        if (notices.length && setTimer) timer = setTimer(showNext, NOTICE_INTERVAL);
    }

    function queue(message: string | null) {
        if (!message || typeof onNotice !== 'function') return;
        if (notices.length >= NOTICE_QUEUE) notices.shift(); // keep the freshest
        notices.push(message);
        if (timer !== null) return;
        const wait = Math.max(0, lastNotice + NOTICE_INTERVAL - now());
        if (wait === 0 || !setTimer) showNext();
        else timer = setTimer(showNext, wait);
    }

    function clear() {
        notices.length = 0;
        if (timer !== null) {
            clearTimer?.(timer);
            timer = null;
        }
    }

    return { queue, clear };
}
