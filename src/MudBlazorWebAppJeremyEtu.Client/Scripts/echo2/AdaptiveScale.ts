// Netteté adaptative : si les images par seconde restent sous la cible deux secondes de suite, la finesse du rendu
// baisse d'un cran (× 0,85), jusqu'à 60 % au plus bas ; elle ne remonte jamais seule (un changement d'option la remet
// à 100 %). Idée reprise du contrôleur « adaptive DPR » d'Anderson Mancini (MIT, voir docs/echo/credits.md), ici par
// paliers. Elle se multiplie à l'« Échelle de rendu » choisie dans les options, sans la changer.
// Logique pure (aucun Three.js) : testée sous Node.

export interface AdaptiveScale {
    /** Facteur de netteté actuel (1 : pas de baisse). */
    readonly factor: number;
    /** Une image de `ms` millisecondes ; vrai quand le facteur vient de baisser. */
    frame(ms: number): boolean;
    /** Images par seconde visées (sous elles, on baisse). */
    setTarget(fps: number): void;
    setEnabled(on: boolean): void;
    /** Retour à 100 % (changement d'option, de préréglage). */
    reset(): void;
}

const STEP = 0.85;
const FLOOR = 0.6;
/** Secondes lentes d'affilée avant de baisser. */
const SLOW_WINDOWS = 2;
/** Secondes ignorées après un changement (compilation, chargement). */
const GRACE_MS = 3000;

export function createAdaptiveScale(target = 50): AdaptiveScale {
    let factor = 1;
    let enabled = true;
    let goal = target;
    let windowMs = 0;
    let windowFrames = 0;
    let slow = 0;
    let grace = GRACE_MS;
    const restart = () => {
        windowMs = 0;
        windowFrames = 0;
        slow = 0;
        grace = GRACE_MS;
    };
    return {
        get factor() {
            return factor;
        },
        frame(ms) {
            if (!enabled || factor <= FLOOR || !(ms > 0) || ms > 250) return false;
            if (grace > 0) {
                grace -= ms;
                return false;
            }
            windowMs += ms;
            windowFrames += 1;
            if (windowMs < 1000) return false;
            const fps = (windowFrames * 1000) / windowMs;
            windowMs = 0;
            windowFrames = 0;
            slow = fps < goal ? slow + 1 : 0;
            if (slow < SLOW_WINDOWS) return false;
            factor = Math.max(FLOOR, factor * STEP);
            restart();
            return true;
        },
        setTarget(fps) {
            goal = fps;
        },
        setEnabled(on) {
            enabled = on;
            if (!on) factor = 1;
            restart();
        },
        reset() {
            factor = 1;
            restart();
        },
    };
}
