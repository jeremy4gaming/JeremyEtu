// Sauvegarde de la progression dans le navigateur (localStorage), pour les niveaux qui ont un identifiant : relue au
// lancement, écrite après chaque progrès (au plus toutes les 2 s), à la pause et en quittant la page. Le contenu :
// Progress.ts (pur, testé).

import { progressKey, restore, snapshot } from './Progress.ts';
import type { Room } from './Room.ts';
import type { SimEvent, State } from './Types.ts';

/** Événements qui valent une écriture. */
const PROGRESS: ReadonlySet<SimEvent> = new Set<SimEvent>([
    'shard',
    'memory',
    'drop',
    'item',
    'lantern',
    'checkpoint',
    'questGiven',
    'questDone',
    'found',
    'raceWon',
    'solved',
    'bossDown',
    'trialWon',
]);

export interface Saver {
    /** Rend la progression enregistrée à l'état (vrai s'il y en avait une). */
    load(): boolean;
    /** À chaque image : note un progrès, écrit au plus toutes les 2 s. */
    track(events: readonly SimEvent[], dt: number): void;
    flush(): void;
    /** Efface la sauvegarde de ce niveau. */
    clear(): void;
    dispose(): void;
}

export function createSaver(room: Room, state: State): Saver {
    const key = progressKey(room);
    let dirty = false;
    let wait = 0;
    const flush = () => {
        if (!key || !dirty) return;
        dirty = false;
        try {
            localStorage.setItem(key, JSON.stringify(snapshot(state, room)));
        } catch (e) {
            console.warn('Echo v2 : progression non enregistrée', e);
        }
    };
    const onHide = () => flush();
    globalThis.addEventListener('pagehide', onHide);
    return {
        load() {
            if (!key) return false;
            try {
                return restore(state, room, JSON.parse(localStorage.getItem(key) ?? 'null') as never);
            } catch {
                return false;
            }
        },
        track(events, dt) {
            if (!key) return;
            for (const e of events) if (PROGRESS.has(e)) dirty = true;
            wait = Math.max(0, wait - dt);
            if (dirty && wait <= 0) {
                flush();
                wait = 2;
            }
        },
        flush() {
            flush();
        },
        clear() {
            if (key) localStorage.removeItem(key);
        },
        dispose() {
            flush();
            globalThis.removeEventListener('pagehide', onHide);
        },
    };
}
