/** The storage of a browser, in memory. */
export function memoryStorage(entries: Record<string, string> = {}) {
    const map = new Map(Object.entries(entries));
    return {
        map,
        writes: 0,
        getItem: (key: string) => map.get(key) ?? null,
        setItem(key: string, value: string) {
            this.writes++;
            map.set(key, value);
        },
    };
}
