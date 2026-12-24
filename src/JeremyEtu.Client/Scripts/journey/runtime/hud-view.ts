// The HUD of a run, written by the script: Razor renders one empty `.journey-hud-root`, and nothing crosses to .NET while
// the rider moves. The DOM is only touched when a value changes, and the bars move through `transform`.
// The parts are in ./hud-view/.
import { createStory } from './hud-view/story.ts';
import { TEMPLATE, setJumpHint } from './hud-view/template.ts';
import type { Hud } from './hud-view/types.ts';
import type { Settings } from './settings/stored.ts';

export type { Hud } from './hud-view/types.ts';
export type { Story, StoryItem } from './hud-view/story.ts';
export { renderHud } from './hud-view/render.ts';
export {
    STAY,
    clearStory,
    createStory,
    renderStory,
    storyBeat,
    storyChapterEnd,
    storyEnterChapter,
    storyMemory,
    storyTick,
} from './hud-view/story.ts';

const JUMP_LABELS = {
    hold: 'Sauter : maintenir pour plonger dans les descentes, relâcher au sommet pour s’envoler, maintenir en l’air pour tourner',
    toggle: 'Sauter : toucher pour plonger dans les descentes, toucher encore pour sauter au sommet ; en l’air, toucher pour tourner, toucher encore pour arrêter',
};

/** Where the button that jumps is, and how it works. */
export function showControls({ root, refs }: Pick<Hud, 'root' | 'refs'>, { touchButton, jumpMode }: Settings) {
    root.dataset['touch'] = touchButton;
    refs['touch']?.setAttribute('aria-label', JUMP_LABELS[jumpMode]);
    setJumpHint(refs['controls'], jumpMode);
}

export function mountHudView(root: HTMLElement, settings: Settings): Hud {
    root.innerHTML = TEMPLATE;
    const refs: Record<string, HTMLElement> = {};
    for (const node of root.querySelectorAll<HTMLElement>('[data-ref]')) refs[node.dataset['ref'] as string] = node;
    root.dataset['phase'] = 'idle';
    root.dataset['callout'] = 'off';
    showControls({ root, refs }, settings);
    return {
        root,
        refs,
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        phase: '',
        layout: '',
        mode: '',
        noticeUntil: 0,
        pulse: { notice: false, combo: false, badge: false, trick: false },
        live: { pending: null, priority: 0, last: 0, route: null, combo: false, flow: false, storm: false },
        story: createStory(),
        storyShown: undefined,
        off: [keepFocusInDialog(root.parentElement)],
    };
}

export function unmountHudView(hud: Hud) {
    for (const off of hud.off) off();
    hud.root.replaceChildren();
    for (const name of ['phase', 'mode', 'story', 'beat', 'callout', 'flow', 'slot', 'storm'])
        delete hud.root.dataset[name];
}

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tab does not leave the dialog that is open, if there is one. */
function keepFocusInDialog(scope: HTMLElement | null) {
    const trap = (event: KeyboardEvent) => {
        if (event.key !== 'Tab') return;
        const dialog = scope?.querySelector('[aria-modal="true"]');
        if (!dialog) return;
        const stops = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((stop) => stop.offsetParent !== null);
        const inside = dialog.contains(document.activeElement);
        const edge = event.shiftKey ? stops[0] : stops.at(-1);
        if (inside && edge && document.activeElement !== edge) return;
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
    };
    scope?.addEventListener('keydown', trap);
    return () => scope?.removeEventListener('keydown', trap);
}

export function setPhase(hud: Hud, phase: string) {
    if (hud.phase === phase) return;
    hud.phase = phase;
    hud.root.dataset['phase'] = phase;
    if (phase === 'playing') return;
    hud.live.pending = null;
    hud.live.combo = false;
    hud.live.route = null;
}

/** Zen hides every number, but not the name of the biome nor the line of the way (journey.css). */
export function setMode(hud: Hud, mode: string) {
    if (hud.mode === mode) return;
    hud.mode = mode;
    hud.root.dataset['mode'] = mode;
}

export function setLayout(hud: Hud, layout: string) {
    if (hud.layout === layout) return;
    hud.layout = layout;
    hud.root.dataset['layout'] = layout;
}
