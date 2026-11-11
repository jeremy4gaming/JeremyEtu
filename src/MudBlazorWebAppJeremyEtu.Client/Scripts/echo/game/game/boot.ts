import { endLoader, beginLoader } from './loader.ts';
import type { GameContext } from './context.ts';
import { transport } from './audio.ts';
import { load } from './level.ts';
import { startFrames } from './loop.ts';

// Démarre la galerie : le moteur, les modèles, les peintures et les shaders sont prêts avant la première image jouable.
export async function boot(g: GameContext) {
    try {
        const loading = beginLoader(g, { weights: { code: 0.12, models: 0.3, art: 0.28, warm: 0.3 } });
        loading.report('code', 0.15);
        const { createWorldView } = await import('../WorldView.ts');
        if (g.disposed) return;
        loading.report('code', 0.7);
        const view = await createWorldView(g.$('.jg-canvas'));
        g.view = view;
        if (g.disposed) {
            view.dispose();
            return;
        }
        loading.done('code');
        await view.models((fraction) => loading.report('models', fraction));
        loading.done('models');
        await view.prepare(g.state.level.theme, (fraction) => loading.report('art', fraction));
        loading.done('art');
        if (g.disposed) return;
        load(g, g.state);
        await view.warm((fraction) => loading.report('warm', fraction));
        loading.done('warm');
        if (g.disposed) return;
        g.busy = false;
        endLoader(g);
        g.root.dataset['ready'] = 'true';
        if (g.query.has('debug'))
            Object.assign(globalThis, {
                __echos: {
                    view,
                    get state() {
                        return g.state;
                    },
                },
            });
        transport(g);
        g.stage.focus({ preventScroll: true });
        startFrames(g);
    } catch {
        if (g.disposed) return;
        clearInterval(g.slowTimer);
        g.root.dataset['ready'] = 'error';
        g.$('.jg-loading').hidden = false;
        g.$('.jg-loading strong').textContent = 'La galerie n’a pas pu s’ouvrir.';
        g.$('.jg-loading span').textContent =
            'WebGL ou une dépendance réseau est indisponible. Réessayez ou consultez les maquettes.';
        g.$('.jg-load-bar').hidden = true;
        g.$('[data-field="load-detail"]').textContent = '';
        g.$('.jg-loading button').hidden = false;
        g.$('.jg-loading a').hidden = false;
    }
}
