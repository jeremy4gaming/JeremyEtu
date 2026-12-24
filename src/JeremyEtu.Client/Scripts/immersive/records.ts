// Best percentage of each level, kept in the browser.
export type Records = Record<string, number>;

export function parseRecords(raw: string | null | undefined): Records {
    const saved: unknown = JSON.parse(raw || '{}');
    if (!saved || typeof saved !== 'object') {
        return {};
    }
    return Object.fromEntries(
        Object.entries(saved).filter(
            (entry): entry is [string, number] => Number.isInteger(entry[1]) && entry[1] > 0 && entry[1] <= 100
        )
    );
}

/** Keeps the best result; false when it does not beat the previous one. */
export function improveRecord(records: Records, levelId: string | null, percent: number) {
    if (!levelId || percent <= (records[levelId] ?? 0)) {
        return false;
    }
    records[levelId] = Math.min(100, Math.floor(percent));
    return true;
}
