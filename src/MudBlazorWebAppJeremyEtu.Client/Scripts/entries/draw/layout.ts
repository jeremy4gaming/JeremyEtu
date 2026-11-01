// Utilitaires sans état partagé : attente du layout, déplacement de vue, throttling.

export function waitForLayout(): Promise<void> {
    return new Promise<void>((resolve) => {
        let firstFrame = 0;
        let secondFrame = 0;
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            cancelAnimationFrame(firstFrame);
            cancelAnimationFrame(secondFrame);
            clearTimeout(timeout);
            resolve();
        };
        // Background tabs suspend animation frames. Still finish initialization
        // instead of exhausting Blazor's JS interop timeout while the tab is hidden.
        const timeout = setTimeout(finish, 100);
        firstFrame = requestAnimationFrame(() => {
            secondFrame = requestAnimationFrame(finish);
        });
    });
}

/**
 * Déplacement de la caméra (unités monde) pour un glissement de la souris en pixels :
 * le dessin suit le curseur, donc la caméra va dans le sens opposé.
 */
export function panDelta(
    dxPixels: number,
    dyPixels: number,
    viewWidth: number,
    viewHeight: number,
    canvasWidth: number,
    canvasHeight: number
) {
    if (!(canvasWidth > 0) || !(canvasHeight > 0)) return { x: 0, y: 0 };
    return { x: -dxPixels * (viewWidth / canvasWidth), y: dyPixels * (viewHeight / canvasHeight) };
}

/**
 * Fonction de throttling pour limiter la fréquence d'exécution des événements coûteux
 * @param func - Fonction à throttler
 * @param delay - Délai en millisecondes
 */
export function throttle<A extends unknown[]>(func: (...args: A) => void, delay: number) {
    let lastCall = 0;
    return function (this: unknown, ...args: A) {
        const now = Date.now();
        if (now - lastCall >= delay) {
            lastCall = now;
            func.apply(this, args);
        }
    };
}
