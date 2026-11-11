import { createPhases, slowHint } from '../Loading.ts';
import type { Phases } from '../Loading.ts';
import { required } from '../../../shared/required.ts';
import type { GameContext } from './context.ts';

const LOAD_LABELS: Record<string, string> = {
    code: 'Lancement du moteur…',
    models: 'Réveil des personnages…',
    art: 'Peinture du décor…',
    warm: 'Allumage des lumières…',
};

export function paintLoader(g: GameContext, fraction: number, _phase: string, label?: string) {
    const percent = Math.round(fraction * 100);
    for (const bar of g.all('.jg-load-bar')) {
        (bar.firstElementChild as HTMLElement).style.width = `${percent}%`;
        bar.setAttribute('aria-valuenow', String(percent));
    }
    const hint = slowHint((performance.now() - g.loaderSince) / 1000);
    for (const element of g.all('[data-field="load-detail"]'))
        element.textContent = hint || (label ? `${label} ${percent} %` : '');
    g.root.dataset['load'] = String(percent);
}

// overlay 'loading' covers the whole game (start, restart, back to the gallery) and appears only after `delay` ms,
// so a quick load never flashes a screen; 'transition' reuses the painting fade, whose bar fades in on its own.
export function beginLoader(
    g: GameContext,
    {
        weights,
        overlay = 'loading',
        delay = 0,
        title = null,
    }: {
        weights: Record<string, number>;
        overlay?: string;
        delay?: number;
        title?: string | null;
    }
): Phases {
    clearTimeout(g.loaderTimer);
    clearInterval(g.slowTimer);
    g.loaderSince = performance.now();
    const current = (g.phases = createPhases(
        weights,
        (fraction, phase, label) => paintLoader(g, fraction, phase, label),
        LOAD_LABELS
    ));
    const firstPhase = required(Object.keys(weights)[0], 'first load phase');
    paintLoader(g, 0, firstPhase, LOAD_LABELS[firstPhase]);
    const screen = g.$('.jg-loading');
    if (title) g.$('strong', screen).textContent = title;
    if (overlay === 'loading') {
        if (delay)
            g.loaderTimer = setTimeout(() => {
                screen.hidden = false;
            }, delay);
        else screen.hidden = false;
    } else g.root.dataset['loading'] = 'true';
    g.slowTimer = setInterval(() => paintLoader(g, current.fraction, current.phase, LOAD_LABELS[current.phase]), 1000);
    return current;
}

export function endLoader(g: GameContext) {
    clearTimeout(g.loaderTimer);
    clearInterval(g.slowTimer);
    g.$('.jg-loading').hidden = true;
    g.root.dataset['loading'] = 'false';
}
