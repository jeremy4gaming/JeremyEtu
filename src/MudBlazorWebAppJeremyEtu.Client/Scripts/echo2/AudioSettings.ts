// Réglages du son d'Echo v2 (onglet « Audio » des options) : volumes général, effets, ambiance, musique et interface,
// sortie mono, son coupé, et son quand la fenêtre n'est pas au premier plan. Logique pure (aucun accès au DOM ni à Web Audio) : valeurs par défaut, relecture d'un réglage
// sauvegardé, et courbe des curseurs. Gardés avec les commandes (`echo2.commandes`, Bindings.ts).

export interface AudioOptions {
    /** Volumes de 0 à 1 (curseurs) : général, effets (bruitages), ambiance, musique, interface (menus, HUD). */
    master: number;
    effects: number;
    ambience: number;
    music: number;
    ui: number;
    /** Tout en mono (un seul haut-parleur, appareil auditif) : la position des sons reste audible par leur volume. */
    mono: boolean;
    /** Tout couper d'un geste (les volumes sont gardés). */
    mute: boolean;
    /** Le son continue quand la fenêtre du jeu n'a plus la main (onglet visible) ; un onglet caché se tait toujours. */
    background: boolean;
}

export function defaultAudio(): AudioOptions {
    return {
        master: 0.8,
        effects: 0.9,
        ambience: 0.8,
        music: 0.7,
        ui: 0.7,
        mono: false,
        mute: false,
        background: true,
    };
}

const level = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;

/** Relit un réglage sauvegardé : ce qui manque ou est invalide reprend sa valeur par défaut. */
export function readAudio(raw: unknown): AudioOptions {
    const d = defaultAudio();
    if (!raw || typeof raw !== 'object') return d;
    const v = raw as Record<string, unknown>;
    return {
        master: level(v['master'], d.master),
        effects: level(v['effects'], d.effects),
        ambience: level(v['ambience'], d.ambience),
        music: level(v['music'], d.music),
        ui: level(v['ui'], d.ui),
        mono: v['mono'] === true,
        mute: v['mute'] === true,
        background: v['background'] !== false,
    };
}

/**
 * Gain d'un curseur (0 à 1) : courbe perceptive, environ 40 dB de course (la moitié du curseur sonne « à moitié
 * fort », comme dans les jeux), et 0 coupe vraiment.
 */
export function sliderGain(v: number): number {
    if (v <= 0) return 0;
    const x = Math.min(1, v);
    return x * x * x * 0.7 + x * 0.3 * x;
}
