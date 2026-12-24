/** What can only be missing through a mistake in the program: an index out of an array, a scene asked for before it is built. */
export function required<T>(value: T | null | undefined, label: string): T {
    if (value === undefined || value === null) throw new Error(`Valeur absente : ${label}`);
    return value;
}
