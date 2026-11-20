// Compteur d'images, comme dans les options des jeux récents : images par seconde (moyenne sur une demi-seconde),
// ou détaillé : temps d'image moyen et le plus lent récent (« 1 % low »), qui trahit les saccades. Couleur jugée par
// rapport à la cible (la limite choisie, sinon 60) : vert à 92 % de la cible, jaune dès la moitié, rouge en dessous.
// Les images de plus d'un quart de seconde (chargement, onglet en arrière-plan) ne comptent pas.

export interface FpsCounter {
    /** `ms` : durée de la dernière image, en millisecondes. */
    frame(ms: number): void;
    /** `target` : images/s visées (la limite choisie, 0 = sans limite). */
    setMode(mode: 'off' | 'fps' | 'detail', target?: number): void;
    dispose(): void;
}

/** Résumé d'une série de durées d'image (ms) : images/s moyennes, temps moyen, et images/s du 1 % le plus lent. */
export function summarize(frames: readonly number[]): { fps: number; ms: number; low: number } {
    if (!frames.length) return { fps: 0, ms: 0, low: 0 };
    const total = frames.reduce((a, b) => a + b, 0);
    const ms = total / frames.length;
    const sorted = [...frames].sort((a, b) => b - a);
    const slow = sorted.slice(0, Math.max(1, Math.ceil(frames.length / 100)));
    const slowMs = slow.reduce((a, b) => a + b, 0) / slow.length;
    return { fps: 1000 / ms, ms, low: 1000 / slowMs };
}

export function createFps(host: HTMLElement): FpsCounter {
    const box = document.createElement('output');
    box.className = 'e2-fps';
    box.hidden = true;
    box.setAttribute('aria-label', 'Compteur d’images par seconde');
    host.append(box);
    let mode: 'off' | 'fps' | 'detail' = 'off';
    let window: number[] = []; // demi-seconde en cours
    let recent: number[] = []; // dernières secondes, pour le « 1 % low »
    let elapsed = 0;
    let target = 60;

    return {
        frame(ms) {
            if (mode === 'off' || !(ms > 0) || ms > 250) return;
            window.push(ms);
            recent.push(ms);
            if (recent.length > 600) recent = recent.slice(-600);
            elapsed += ms;
            if (elapsed < 500) return;
            const now = summarize(window);
            const low = summarize(recent).low;
            box.dataset['level'] = now.fps >= target * 0.92 ? 'good' : now.fps >= target * 0.5 ? 'fair' : 'poor';
            box.textContent =
                mode === 'fps'
                    ? `${Math.round(now.fps)} i/s`
                    : `${Math.round(now.fps)} i/s · ${now.ms.toFixed(1).replace('.', ',')} ms · 1 % low ${Math.round(low)}`;
            window = [];
            elapsed = 0;
        },
        setMode(next, cap = 0) {
            mode = next;
            target = cap > 0 ? cap : 60;
            box.hidden = next === 'off';
            window = [];
            recent = [];
            elapsed = 0;
            box.textContent = next === 'off' ? '' : '…';
        },
        dispose() {
            box.remove();
        },
    };
}
