// Stockage en mémoire partagé par les tests des réglages (journey-settings-*.test.ts).

export function memoryStorage(entries: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(entries));
    return {
        map,
        writes: 0,
        getItem(key: string) {
            return map.get(key) ?? null;
        },
        setItem(key: string, value: string) {
            this.writes++;
            map.set(key, String(value));
        },
    };
}
