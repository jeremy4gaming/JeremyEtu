// JS-owned DOM HUD for Horizons (H2-007). Razor renders one empty, unconditional
// `.journey-hud-root`; everything inside it is created and updated here, so the
// in-run readout never crosses the Blazor circuit. Writes happen only when a
// value changes; bars animate through `transform` only (compositor).
// Leaf module: no gameplay imports. `state.hud` holds every node and cache.
// Les morceaux sont dans ./hudview/ (types, gabarit, écrivains, live, récit, rendu).
import type { SettingsRuntime } from './Settings.ts';
import type { Hud } from './hudview/types.ts';
import { TEMPLATE, setJumpHint } from './hudview/template.ts';
import { createStory, storyPause, storyResume } from './hudview/story.ts';
import { required } from '../../shared/required.ts';

export type * from './hudview/types.ts';
export { setJumpHint } from './hudview/template.ts';
export { renderHud } from './hudview/render.ts';
export {
    STORY_MS,
    createStory,
    resetStory,
    beatText,
    storyEnterChapter,
    storyEvent,
    storyTick,
    storyPause,
    storyResume,
    renderStory,
    clearStory,
} from './hudview/story.ts';

export function mountHudView(
    state: Pick<SettingsRuntime, 'settings'>,
    root: HTMLElement | null | undefined
): Hud | null {
    if (!root) return null;
    root.innerHTML = TEMPLATE;
    const refs: Record<string, HTMLElement> = {};
    for (const node of root.querySelectorAll<HTMLElement>('[data-ref]')) refs[node.dataset['ref'] as string] = node;
    const hud: Hud = {
        root,
        refs,
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        phase: '',
        layout: '',
        mode: '',
        bestCombo: 0,
        summaryMeta: null,
        noticeUntil: 0,
        pulse: false,
        comboPulse: false,
        live: { pending: null, priority: 0, last: 0, lastRoute: null, comboOpen: false },
        story: createStory(),
        storyShown: null,
        storyBeats: 0,
        memoryShown: '',
        trap: null,
    };
    root.dataset['phase'] = 'idle';
    root.dataset['callout'] = 'off';
    root.dataset['touch'] = state.settings?.touchButton ?? 'right';
    // Toggle charge (R4): Settings.applySettings rewrites the label and hint on change.
    setJumpHint(refs['controls'], state.settings?.jumpMode);
    if (state.settings?.jumpMode === 'toggle') {
        refs['touch']?.setAttribute(
            'aria-label',
            "Sauter : toucher pour charger, toucher encore pour sauter ; en l'air, toucher pour tourner, toucher encore pour arrêter"
        );
    }
    // Tab stays inside an open modal dialog (pause card); rare event, one listener.
    const scope = root.parentElement;
    hud.trap = (event) => {
        if (event.key !== 'Tab') return;
        const dialog = scope?.querySelector('[aria-modal="true"]');
        if (!dialog) return;
        const focusable = [
            ...dialog.querySelectorAll<HTMLElement>(
                'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
            ),
        ].filter((element) => element.offsetParent !== null);
        if (focusable.length === 0) {
            event.preventDefault();
            return;
        }
        const first = required(focusable[0], 'focusable[0]'),
            last = required(focusable[focusable.length - 1], 'focusable[last]');
        const inside = dialog.contains(document.activeElement);
        if (event.shiftKey && (document.activeElement === first || !inside)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
            event.preventDefault();
            first.focus();
        }
    };
    scope?.addEventListener('keydown', hud.trap);
    return hud;
}

export function unmountHudView(hud: Hud | null | undefined) {
    if (!hud) return;
    if (hud.trap) hud.root.parentElement?.removeEventListener('keydown', hud.trap);
    hud.root.replaceChildren();
    delete hud.root.dataset['phase'];
    delete hud.root.dataset['mode'];
    delete hud.root.dataset['story'];
    delete hud.root.dataset['beat'];
    delete hud.root.dataset['callout'];
    delete hud.root.dataset['flow'];
    delete hud.root.dataset['slot'];
    delete hud.root.dataset['storm'];
}

export function setPhase(hud: Hud, phase: string, now = 0) {
    if (hud.phase === phase) return;
    const previous = hud.phase;
    hud.phase = phase;
    hud.root.dataset['phase'] = phase;
    // Story timers stop while paused (a caption is never "missed" behind the pause card).
    if (phase === 'paused' && previous === 'playing') storyPause(hud.story, now);
    else if (phase === 'playing' && previous === 'paused') storyResume(hud.story, now);
    if (phase !== 'playing') {
        hud.live.pending = null;
        hud.live.comboOpen = false;
        hud.live.lastRoute = null;
    }
}

// 'libre' | 'zen' | 'voyage'. Zen hides every number (distance, shards,
// score, speed, combo, challenges) through CSS; the biome name and the horizon
// progress line stay (vision.md: Zen = no score, no objectives).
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
