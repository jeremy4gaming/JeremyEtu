// Garde explicite pour un accès indexé (tableau, enregistrement) dont l'absence serait une erreur de programme.
export function required<T>(value: T | undefined, label: string): T {
    if (value === undefined) throw new Error(`Valeur absente : ${label}`);
    return value;
}
