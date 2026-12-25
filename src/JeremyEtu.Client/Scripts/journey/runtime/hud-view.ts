// The HUD of a run, written by the script: Razor renders one empty `.journey-hud-root`, and nothing crosses to .NET while
// the rider moves. The DOM is only touched when a value changes, and the lines move through `transform`.
// The parts are in ./hud-view/.
import { createStory } from './hud/story.ts';
import { TEMPLATE } from './hud-view/template.ts';
import type { Hud } from './hud-view/types.ts';
import type { Settings } from './settings/stored.ts';

export type { Hud } from './hud-view/types.ts';
export { renderHud } from './hud-view/render.ts';

const JUMP_LABELS = {
    hold: 'Sauter : maintenir pour plonger dans les descentes, relâcher au sommet pour s’envoler, maintenir en l’air pour tourner',
    toggle: 'Sauter : toucher pour plonger dans les descentes, toucher encore pour sauter au sommet ; en l’air, toucher pour tourner, toucher encore pour arrêter',
};

/** Where the button that jumps is, and how it works. */
export function showControls({ root, refs }: Pick<Hud, 'root' | 'refs'>, { touchButton, jumpMode }: Settings) {
    root.dataset['touch'] = touchButton;
    refs['touch']?.setAttribute('aria-label', JUMP_LABELS[jumpMode]);
}

export function mountHudView(root: HTMLElement, settings: Settings): Hud {
    root.innerHTML = TEMPLATE;
    const refs: Record<string, HTMLElement> = {};
    for (const node of root.querySelectorAll<HTMLElement>('[data-ref]')) refs[node.dataset['ref'] as string] = node;
    showControls({ root, refs }, settings);
    return {
        root,
        refs,
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        phase: '',
        live: { pending: null, priority: 0, last: 0 },
        story: createStory(),
        off: [],
    };
}

export function unmountHudView(hud: Hud) {
    for (const off of hud.off) off();
    hud.root.replaceChildren();
    delete hud.root.dataset['phase'];
}

export function setPhase(hud: Hud, phase: string) {
    if (hud.phase === phase) return;
    hud.phase = phase;
    hud.root.dataset['phase'] = phase;
    if (phase !== 'playing') hud.live.pending = null;
}
