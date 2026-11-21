// L'enveloppe du monde ouvert autour de la partie (Salle.ts) : HUD du monde (RealmHud.ts), carte et journal du menu
// pause (Journal.ts), voyage rapide, sauvegarde de la progression (Saving.ts). Une salle sans rien de tout cela n'en
// montre rien.

import { createBook, type Book } from './Journal.ts';
import { travelTo } from './Realm.ts';
import { createRealmHud } from './RealmHud.ts';
import type { Room } from './Room.ts';
import { createSaver } from './Saving.ts';
import type { SimEvent, State } from './Types.ts';
import { relocate } from './World.ts';

export interface RealmShell {
    /** La salle a-t-elle une carte et un journal ? */
    readonly hasBook: boolean;
    readonly book: Book;
    update(s: State, events: readonly SimEvent[], dt: number, paused: boolean, talkKeys: string): void;
    setHudMode(mode: 'auto' | 'always' | 'hidden'): void;
    /** À la pause : écrire la progression tout de suite. */
    flush(): void;
    dispose(): void;
}

/**
 * `moved` : Brin vient d'être déplacé d'un coup (voyage, reprise) : recaler l'image et la caméra. `closed` : le livre
 * vient de se fermer (rendre la main au menu pause). `sound` : sons de l'interface.
 */
export function createRealmShell(
    host: HTMLElement,
    room: Room,
    state: State,
    o: { moved(): void; closed(traveled: boolean): void; sound(kind: 'move' | 'open' | 'close' | 'confirm'): void }
): RealmShell {
    const saver = createSaver(room, state);
    // Reprise : on repart de la dernière lanterne.
    if (saver.load() && state.checkpoint >= 0) relocate(state, room);
    const hud = createRealmHud(host, room);
    let traveled = false;
    const book = createBook(host, room, state, {
        travel(i) {
            if (!travelTo(state, room, i)) return;
            traveled = true;
            saver.flush();
            o.moved();
        },
        close() {
            o.sound('close');
            o.closed(traveled);
            traveled = false;
        },
        sound: (kind) => o.sound(kind),
    });
    const hasBook = !!(room.objectives?.length || room.districts?.length || room.terrain?.length);
    return {
        hasBook,
        book,
        update(s, events, dt, paused, talkKeys) {
            hud.update(s, events, dt, paused, talkKeys);
            saver.track(events, dt);
        },
        setHudMode: (mode) => hud.setMode(mode),
        flush: () => saver.flush(),
        dispose() {
            saver.dispose();
            hud.dispose();
            book.dispose();
        },
    };
}
