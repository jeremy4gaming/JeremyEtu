// What the player has just earned, said one thing at a time while the run goes on.
import type { Effect } from '../../meta/progression.ts';
import type { RunMode } from '../../run-mode.ts';

export const NOTICE_INTERVAL = 4000;
const WAITING_MAX = 3;

/** Null for a memory and for a chapter: the story tells them itself. The Voyage shows no number. */
export function noticeFor(effect: Effect, mode: RunMode) {
    switch (effect.kind) {
        case 'mission': {
            const label = effect.echo ? 'ÉCHO ACCOMPLI' : 'MISSION ACCOMPLIE';
            return mode === 'voyage' ? label : `${label} · +${effect.xp} XP`;
        }
        case 'achievement':
            return `SUCCÈS · ${effect.name.toUpperCase()}`;
        case 'cosmetic':
            return `NOUVEL OBJET · ${effect.name.toUpperCase()}`;
        case 'biome':
            return `UN HORIZON S’OUVRE · ${effect.name.toUpperCase()}`;
        case 'epilogue':
            return 'TOUS LES SOUVENIRS · ÉPILOGUE';
        case 'memory':
        case 'chapter':
            return null;
    }
}

export function createNotices(show: (text: string) => void) {
    const waiting: string[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    function next() {
        const text = waiting.shift();
        timer = text === undefined ? undefined : setTimeout(next, NOTICE_INTERVAL);
        if (text !== undefined) show(text);
    }

    return {
        say(text: string) {
            waiting.push(text);
            if (waiting.length > WAITING_MAX) waiting.shift();
            if (timer === undefined) next();
        },
        /** The report of the run tells what was not said. */
        clear() {
            waiting.length = 0;
            clearTimeout(timer);
            timer = undefined;
        },
    };
}
