// Fonctions scalaires partagées par les modules d'environnement.
export const lerp = (a: number, b: number, w: number) => a + (b - a) * w;
export const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);
