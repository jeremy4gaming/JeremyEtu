import type { Settings, BindingAction } from '../../Settings.ts';
import type { createMusicPreview } from '../../MusicPreview.ts';
import type { createPreviewInput } from '../../PreviewInput.ts';
import type { createFramePacer } from '../../../shared/FramePacer.ts';
import type { createInterpolation } from '../../../shared/Interpolation.ts';
import type { Portal, SimState } from '../Simulation.ts';
import type { Progress } from '../Progress.ts';
import type { Phases } from '../Loading.ts';
import type { createWorldView } from '../WorldView.ts';

export type HubPortal = Portal & { theme?: string; title?: string; label?: string; tier?: number; difficulty?: string };
export type SettingKey = Exclude<keyof Settings, 'bindings'>;
export type VolumeKey = 'master' | 'music' | 'effects' | 'ambient';
type WorldViewHandle = Awaited<ReturnType<typeof createWorldView>>;
export type PendingKey = 'jumpPressed' | 'attackPressed' | 'downPressed';
export type PadKey = 'jump' | 'attack' | 'pause';

// État d'une instance de jeu, partagé par les sous-systèmes. Les poignées DOM sont fixes ; les champs mutables
// sont relus à chaque usage, comme les anciennes variables de fermeture.
export interface GameContext {
    readonly root: HTMLElement;
    readonly stage: HTMLElement;
    readonly $: (selector: string, parent?: ParentNode) => HTMLElement;
    readonly all: (selector: string) => NodeListOf<HTMLElement>;
    readonly dialogs: (selector: string) => NodeListOf<HTMLDialogElement>;
    readonly dialogOf: (selector: string) => HTMLDialogElement;
    readonly field: (name: string) => HTMLElement;
    readonly signal: AbortSignal;
    readonly storage: Storage | null;
    readonly query: URLSearchParams;
    readonly input: ReturnType<typeof createPreviewInput>;
    readonly interpolation: ReturnType<typeof createInterpolation>;
    readonly pacer: ReturnType<typeof createFramePacer>;
    readonly music: ReturnType<typeof createMusicPreview>;
    readonly heldPointers: Map<number, HTMLElement>;
    readonly pending: Record<PendingKey, boolean>;
    readonly padPrevious: Record<PadKey, boolean>;
    settings: Settings;
    state: SimState;
    progress: Progress;
    view: WorldViewHandle | null;
    disposed: boolean;
    frame: number | null;
    previousTime: number;
    accumulator: number;
    transition: { id: string; elapsed: number } | null;
    loaderTimer: ReturnType<typeof setTimeout> | undefined;
    slowTimer: ReturnType<typeof setInterval> | undefined;
    phases: Phases | null;
    busy: boolean;
    loadTicket: number;
    loaderSince: number;
    captured: BindingAction | null;
    paused: boolean;
    sound: boolean;
    soundVersion: number;
    lastHud: number;
    lastRevision: number;
    timingTimer: ReturnType<typeof setTimeout> | null;
    lastBeat: number;
    stickPointer: number | null;
    stickBounds: DOMRect | null;
    noticeTimer: ReturnType<typeof setTimeout> | null;
    mouseAttack: number | null;
    downWasHeld: boolean;
}

export const closestOf = (event: Event, selector: string) =>
    event.target instanceof Element ? (event.target.closest(selector) as HTMLElement | null) : null;

export function notice(g: GameContext, text: string) {
    if (g.disposed) return;
    const element = g.$('.jg-notice');
    element.textContent = text;
    element.classList.add('is-visible');
    if (g.noticeTimer !== null) clearTimeout(g.noticeTimer);
    g.noticeTimer = setTimeout(() => {
        element.classList.remove('is-visible');
        g.noticeTimer = null;
    }, 2400);
}

export function blocked(g: GameContext) {
    return g.busy || g.paused || document.hidden || !!g.root.querySelector('dialog[open]') || !g.view;
}

export function clearInput(g: GameContext) {
    g.input.reset();
    g.accumulator = 0;
    g.downWasHeld = false;
    g.mouseAttack = null;
    for (const key of Object.keys(g.pending) as PendingKey[]) g.pending[key] = false;
    for (const [id, button] of g.heldPointers) {
        button.classList.remove('is-pressed');
        if (button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
    }
    g.heldPointers.clear();
    const stick = g.$('.jg-stick');
    const id = g.stickPointer;
    g.stickPointer = null;
    g.stickBounds = null;
    if (id !== null && stick.hasPointerCapture?.(id)) stick.releasePointerCapture(id);
    stick.classList.remove('is-pressed');
    g.$('.jg-stick-knob').style.transform = 'translate(0,0)';
    g.root.dataset['stick'] = '0,0';
    for (const key of Object.keys(g.padPrevious) as PadKey[]) g.padPrevious[key] = false;
}
