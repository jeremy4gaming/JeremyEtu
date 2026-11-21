// Écran de chargement d'Echo v2 : le balisage est dans wwwroot/echo2/index.html (il s'affiche avant tout script) ;
// ce module fait avancer l'anneau et le pourcentage (progression réelle : moteur, fichiers, matières, premières
// images), change la ligne d'état, puis dévoile la scène en ouvrant un cercle depuis le centre. Il gère aussi le petit
// badge « Préparation de l'image… » pendant une précompilation en cours de partie (changement de préréglage).
// Anneau, statut par phase et dévoilement circulaire repris du « createLoaderOverlay » de « threejs-conference »
// d'Anderson Mancini (MIT, voir docs/echo/credits.md), sans bibliothèque d'animation (transitions CSS).

export interface Loader {
    /** Avance (0 à 1, jamais en arrière) et, si donnée, la ligne d'état. */
    progress(fraction: number, status?: string): void;
    /** 100 %, puis dévoile la scène ; la promesse se résout quand l'écran a disparu. */
    finish(): Promise<void>;
    /** Badge discret pendant une préparation en cours de partie. */
    busy(on: boolean): void;
}

const RING = 2 * Math.PI * 66;

export function createLoader(doc: Document | undefined = globalThis.document): Loader {
    const root = doc?.getElementById('e2-loader') ?? null;
    const fill = root?.querySelector<SVGCircleElement>('.e2-loader-fill') ?? null;
    const percent = root?.querySelector<HTMLElement>('.e2-loader-percent') ?? null;
    const line = root?.querySelector<HTMLElement>('.e2-loader-status') ?? null;
    let shown = 0;
    let done: Promise<void> | null = null;
    let badge: HTMLElement | null = null;
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    return {
        progress(fraction, status) {
            if (!root || done) return;
            shown = Math.max(shown, Math.min(1, Math.max(0, fraction)));
            if (fill) fill.style.strokeDashoffset = String(RING * (1 - shown));
            if (percent) percent.textContent = String(Math.round(shown * 100));
            if (status !== undefined && line) line.textContent = status;
            root.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
        },
        finish() {
            if (done) return done;
            if (!root) return (done = Promise.resolve());
            this.progress(1, 'Bonne promenade !');
            root.setAttribute('aria-busy', 'false');
            done = new Promise<void>((resolve) => {
                const end = () => {
                    root.remove();
                    resolve();
                };
                if (reduced) return end();
                // Laisse l'anneau plein une image, puis ouvre le cercle (transition CSS sur --e2-reveal).
                requestAnimationFrame(() => {
                    root.classList.add('e2-loader-out');
                    root.addEventListener('transitionend', end, { once: true });
                    setTimeout(end, 1400); // au cas où la transition ne se termine pas (onglet caché)
                });
            });
            return done;
        },
        busy(on) {
            if (!doc) return;
            if (on && !badge) {
                badge = doc.createElement('p');
                badge.className = 'e2-busy';
                badge.setAttribute('role', 'status');
                badge.textContent = 'Préparation de l’image…';
                doc.body.append(badge);
            } else if (!on && badge) {
                badge.remove();
                badge = null;
            }
        },
    };
}
