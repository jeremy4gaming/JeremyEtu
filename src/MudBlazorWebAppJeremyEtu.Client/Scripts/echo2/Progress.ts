// Sauvegarde de la progression d'un monde ouvert (pur : instantané ↔ état ; Salle.ts l'écrit dans le navigateur).
// Gardés : objets ramassés (sauf la rosée des défis), éclats, souvenirs, Gouttes de Source, objets portés, lanternes,
// drapeaux, quêtes, records, gardiens vaincus, interrupteurs enfoncés pour de bon, dernier jalon. Les cachettes et le
// reste du monde se remettent en place à chaque partie.

import type { Room } from './Room.ts';
import type { State } from './Types.ts';

export const PROGRESS_VERSION = 1;

export interface Progress {
    v: number;
    /** Numéros des objets ramassés. */
    taken: number[];
    shards: number;
    memories: number;
    drops: number;
    carry: Record<string, number>;
    lit: number[];
    flags: string[];
    /** Étape de la quête de chaque habitant (par `id`). */
    quests: Record<string, number>;
    records: number[];
    /** Interrupteurs restés enfoncés pour de bon. */
    switches: number[];
    checkpoint: number;
}

/** Instantané de la progression. */
export function snapshot(s: State, room: Room): Progress {
    const pickups = room.pickups ?? [];
    const r = s.realm;
    const quests: Record<string, number> = {};
    (room.dwellers ?? []).forEach((d, k) => {
        const stage = r.dwellers[k]!.stage;
        // Une escorte interrompue reprend du début (l'habitant revient chez lui).
        if (stage > 0) quests[d.id] = d.quest?.kind === 'escort' && stage < 3 ? 0 : stage;
    });
    return {
        v: PROGRESS_VERSION,
        taken: s.taken.flatMap((t, i) => (t && pickups[i]?.kind !== 'dew' ? [i] : [])),
        shards: s.shards,
        memories: s.memories,
        drops: r.drops,
        carry: { ...r.carry },
        lit: r.lit.flatMap((on, i) => (on ? [i] : [])),
        flags: [...r.flags],
        quests,
        records: [...r.records],
        switches: r.switches.flatMap((t, i) => (t === Infinity ? [i] : [])),
        checkpoint: s.checkpoint,
    };
}

const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0);
const index = (list: unknown, max: number) =>
    Array.isArray(list) ? list.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < max) : [];

/** Rend à l'état une progression relue (ignorée si elle ne correspond pas : autre version, données abîmées). */
export function restore(s: State, room: Room, p: Partial<Progress> | null | undefined): boolean {
    if (!p || p.v !== PROGRESS_VERSION) return false;
    const r = s.realm;
    for (const i of index(p.taken, s.taken.length)) s.taken[i] = true;
    s.shards = count(p.shards);
    s.memories = count(p.memories);
    r.drops = count(p.drops);
    for (const [k, v] of Object.entries(p.carry ?? {})) r.carry[k] = count(v);
    restoreQuests(s, room, p.quests);
    for (const i of index(p.lit, r.lit.length)) r.lit[i] = true;
    r.flags = Array.isArray(p.flags) ? p.flags.filter((f): f is string => typeof f === 'string') : [];
    for (let k = 0; k < r.records.length; k += 1) r.records[k] = count(p.records?.[k]);
    for (const i of index(p.switches, r.switches.length)) r.switches[i] = Infinity;
    settle(s, room);
    const cp = typeof p.checkpoint === 'number' ? p.checkpoint : -1;
    if (cp >= 0 && room.checkpoints?.[cp]) s.checkpoint = cp;
    return true;
}

function restoreQuests(s: State, room: Room, quests: Record<string, number> | undefined): void {
    (room.dwellers ?? []).forEach((d, k) => {
        const stage = quests?.[d.id];
        if (typeof stage === 'number' && stage >= 0 && stage <= 3) s.realm.dwellers[k]!.stage = stage;
    });
}

/** Ce qui découle des drapeaux : portes déjà ouvertes, gardiens déjà vaincus. */
function settle(s: State, room: Room): void {
    const r = s.realm;
    (room.doors ?? []).forEach((d, k) => {
        if (r.flags.includes(`group:${d.group}`) && d.stay !== false) r.doors[k] = 0.999;
    });
    (room.guardians ?? []).forEach((g, k) => {
        if (r.flags.includes(`guardian:${g.id}`)) Object.assign(r.guardians[k]!, { phase: 'down', hp: 0 });
    });
}

/** Clé de la sauvegarde d'un niveau dans le navigateur (null : niveau sans identifiant, rien n'est gardé). */
export const progressKey = (room: Room) => (room.id ? `echo2.progress.${room.id}` : null);
