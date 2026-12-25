// The recordings of the orchestra: a file for each desk, with all its takes one after the other. bank.json says where they
// are; both are written by tools/bank/.
import { required } from '../../shared/required.ts';
import sheets from './bank/bank.json' with { type: 'json' };
import { DESKS, type Desk } from './desks.ts';

export interface Take {
    /** The one that was recorded, as a MIDI number. A drum has none. */
    readonly note?: number;
    /** In seconds, in the file of its desk. */
    readonly at: number;
    readonly seconds: number;
    /** From its start to the moment that is heard as its beat. */
    readonly lead: number;
}
interface Sheet {
    /** What brings the desk back to the loudness of the others. */
    readonly boost: number;
    readonly takes: readonly Take[];
}

export const SHEETS: Readonly<Record<Desk, Sheet>> = sheets;
export const DESK_NAMES = Object.keys(DESKS) as readonly Desk[];

/** Enough for what an ear hears of these instruments, in two thirds of the memory. */
const RATE = 32000;

export type Bank = ReadonlyMap<Desk, AudioBuffer>;
export interface BankLoading {
    /** Fills up at once, when all of it has come. */
    bank: Bank | null;
    readonly cancel: () => void;
}

/** Needs no gesture: a page can call it before its first run. A desk whose file is lost twice stays silent. */
export function loadBank(): BankLoading {
    const controller = new AbortController();
    const { signal } = controller;
    const decoder = new OfflineAudioContext(1, 1, RATE);
    const load = async (desk: Desk) => {
        const response = await fetch(new URL(`./bank/${desk}.ogg`, import.meta.url), { signal });
        if (!response.ok) throw new Error(`${desk}: ${response.status}`);
        return [desk, await decoder.decodeAudioData(await response.arrayBuffer())] as const;
    };
    const loading: BankLoading = { bank: null, cancel: () => controller.abort() };
    const settle = async () => {
        const results = await Promise.allSettled(DESK_NAMES.map((desk) => load(desk).catch(() => load(desk))));
        if (signal.aborted) return;
        loading.bank = new Map(results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])));
    };
    void settle();
    return loading;
}

// In semitones: further from its recording, a note would lose its timbre.
const REACH = 7;
/** Two neighbours are close enough to answer each other: the same stroke is never heard twice in a row. */
const NEIGHBOUR = 2.2;

/** Whether a desk can play this note with its own timbre. */
export const reaches = (desk: Desk, note: number) =>
    SHEETS[desk].takes.some((take) => take.note !== undefined && Math.abs(take.note - note) <= REACH);

/** What can play a note, in turn. `player` counts those who play it together: each of them has a take of its own. */
export function takesFor(desk: Desk, note: number | null, player: number): readonly Take[] {
    const { takes } = SHEETS[desk];
    if (note === null) return takes;
    const far = (take: Take) => Math.abs((take.note ?? note) - note);
    const nearest = Math.min(...takes.map(far));
    if (player === 0) {
        const spread = DESKS[desk].manner === 'short' ? NEIGHBOUR : 0.6;
        return takes.filter((take) => far(take) <= nearest + spread);
    }
    const others = takes.filter((take) => far(take) > nearest + 0.6 && far(take) <= REACH);
    const next = Math.min(...others.map(far));
    return others.length > 0 ? others.filter((take) => far(take) <= next + 0.6) : takesFor(desk, note, 0);
}

export const strengthOf = (desk: Desk) => required(SHEETS[desk], desk).boost;
