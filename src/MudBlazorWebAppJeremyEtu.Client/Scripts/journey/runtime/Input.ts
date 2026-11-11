// Jump input ownership (one key or pointer at a time) and DOM listeners,
// including the on-screen SAUTER button (pointer events, no Blazor round trip).
// Leaf module: gameplay reactions (release-to-jump guard, pause) are supplied by
// the orchestrator through `actions`, so this file never imports the simulation.
import type { JourneyState } from './State.ts';

export type InputOwner = number | string;
export interface TitleHold {
    owner: InputOwner;
    x: number;
    y: number;
    done: boolean;
    timer: ReturnType<typeof setTimeout> | undefined;
}
export interface TouchInput {
    button: HTMLElement;
    down: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
    menu: (event: Event) => void;
}
export type InputState = Omit<JourneyState, 'inputOwner'> & {
    inputOwner: InputOwner | null;
    pointerMove?: ((event: PointerEvent) => void) | null;
    touchInput?: TouchInput | null;
    titleHold?: TitleHold | null;
};
export interface InputActions {
    release: (owner: InputOwner) => void;
    togglePause: () => void;
    enterPhoto?: () => void;
}

// Jump keys: ignored on any control (Space would also activate a focused
// button); the touch button is exempted at the call sites.
export function isTyping(element: EventTarget | null | undefined) {
    return (
        element instanceof HTMLElement &&
        (element.isContentEditable ||
            ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(element.tagName) ||
            element.closest('[role="button"]') !== null)
    );
}

function isTouchButton(target: EventTarget | null) {
    return target instanceof Element && target.classList.contains('journey-touch');
}

const NON_TEXT_INPUTS = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'];

// Escape / Backquote: ignored only where the key can be typed or consumed by the control.
export function isTextEntry(element: EventTarget | null | undefined) {
    if (!(element instanceof HTMLElement)) return false;
    if (element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return true;
    return element.tagName === 'INPUT' && !NON_TEXT_INPUTS.includes((element as HTMLInputElement).type);
}

export function press(state: InputState, owner: InputOwner) {
    if (!state.playing || state.finished || state.paused || state.disposed || state.inputOwner !== null) return false;
    // During a wipeout recovery the press is refused outright, so a held key or
    // finger cannot charge or launch afterwards; a fresh press is required.
    if (state.wipeout > 0) return false;
    state.inputOwner = owner;
    state.pressed = true;
    return true;
}

// « Charge du saut : appui pour basculer » (presentation.md §4.9, R4). In toggle
// mode every jump source (keys, stage pointer, SAUTER button) shares one owner:
// the first press starts the charge (in the air: starts the turn), the next
// press from any source is the release. Nothing is captured and key-up /
// pointer-up are ignored, so blur, pause, visibility, wipeout and pointer
// cancel still only reset (resetInput): a cancel never launches (ISS-002).
export const TOGGLE_OWNER = 'toggle';

export function jumpToggles(state: InputState) {
    return state.settings?.jumpMode === 'toggle';
}

// Toggle-mode press: arms, or releases what is armed. Returns 'press' |
// 'release' | null (refused: not playing, paused, wipeout…).
export function togglePress(state: InputState, release: (owner: InputOwner) => void): 'press' | 'release' | null {
    if (state.inputOwner === TOGGLE_OWNER) {
        release(TOGGLE_OWNER);
        return 'release';
    }
    return press(state, TOGGLE_OWNER) ? 'press' : null;
}

export function cancelInput(state: InputState) {
    if (state.inputOwner === 'touch') resetInput(state);
}

export function resetInput(state: InputState) {
    const pointerId = state.inputOwner;
    state.inputOwner = null;
    state.pressed = false;
    state.charge = 0;
    if (typeof pointerId === 'number' && state.stage?.hasPointerCapture(pointerId)) {
        state.stage.releasePointerCapture(pointerId);
    }
    const button = state.touchInput?.button;
    if (button) {
        if (typeof pointerId === 'number' && button.hasPointerCapture(pointerId))
            button.releasePointerCapture(pointerId);
        if (button.dataset['pressed']) delete button.dataset['pressed'];
    }
}

// ---------------------------------------------------------------- title hold
// « Maintenir pour commencer » (presentation.md §4.3, R2): on the title screen a
// 0.6 s hold of a jump key (focus not on a control) or of a pointer on the scene
// (not on the menu sheet, R8) starts the run: the same gesture as the first
// jump, so the title is the first input. JS owns the whole gesture (no circuit
// round trip for feedback): `data-hold` on `.journey` drives the CSS fill of
// the horizon line, and completion invokes Razor's `OnTitleHold` once. The
// screen comes from Razor's `data-screen` attribute (DOM contract, no interop).
// Nothing jumps: `press` refuses while not playing, and the held key/pointer
// never owns the jump input after the run starts (a fresh press is required).
export const TITLE_HOLD_MS = 600;
const TITLE_HOLD_SLOP = 12; // px of pointer travel that cancels (scrolling, R8)

function titleHost(state: InputState) {
    return state.stage?.parentElement ?? null;
}

export function titleHoldAvailable(state: InputState) {
    const host = titleHost(state);
    return (
        !!host &&
        host.dataset['screen'] === 'title' &&
        host.dataset['busy'] !== 'true' &&
        !state.playing &&
        state.levelReady &&
        !state.disposed &&
        !!state.dotnet
    );
}

export function beginTitleHold(state: InputState, owner: InputOwner, x: number = 0, y: number = 0) {
    const host = titleHost(state);
    if (state.titleHold || !host || !titleHoldAvailable(state)) return false;
    const hold: TitleHold = { owner, x, y, done: false, timer: undefined };
    hold.timer = setTimeout(() => {
        if (state.titleHold !== hold) return;
        hold.done = true;
        if (!titleHoldAvailable(state)) {
            cancelTitleHold(state);
            return;
        }
        host.dataset['hold'] = 'done';
        state.dotnet?.invokeMethodAsync('OnTitleHold').catch(() => {});
    }, TITLE_HOLD_MS);
    state.titleHold = hold;
    host.dataset['hold'] = 'on';
    return true;
}

// Release before completion, pointer travel, blur, Escape or teardown.
export function cancelTitleHold(state: InputState, owner?: InputOwner) {
    const hold = state.titleHold;
    if (!hold || (owner !== undefined && hold.owner !== owner)) return false;
    clearTimeout(hold.timer);
    state.titleHold = null;
    const host = titleHost(state);
    if (host && host.dataset['hold']) delete host.dataset['hold'];
    return !hold.done;
}

// On-screen SAUTER button (created by HudView inside `.journey-hud-root`).
// Handled entirely in JS (H2-007): no Blazor round trip on press or release.
// The pointer is captured, so a finger drifting off the button keeps charging;
// only pointercancel / lost capture (OS gesture, blur) cancel without launching.
function attachTouchButton(state: InputState, button: HTMLElement, actions: InputActions) {
    const down = (event: PointerEvent) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        // No focus move, text selection, long-press callout or emulated mouse events.
        event.preventDefault();
        if (jumpToggles(state)) {
            // The pressed look stays on while the charge / turn is armed.
            if (togglePress(state, actions.release) === 'press') button.dataset['pressed'] = 'true';
            return;
        }
        if (!press(state, event.pointerId)) return;
        try {
            button.setPointerCapture(event.pointerId);
        } catch {
            /* Pointer already gone. */
        }
        button.dataset['pressed'] = 'true';
    };
    const up = (event: PointerEvent) => {
        if (state.inputOwner !== event.pointerId) return;
        event.preventDefault();
        actions.release(event.pointerId);
        delete button.dataset['pressed'];
    };
    const cancel = (event: PointerEvent) => {
        if (state.inputOwner === TOGGLE_OWNER) {
            if (event.type === 'pointercancel') resetInput(state); // OS gesture: drop the charge
            return;
        }
        if (state.inputOwner === event.pointerId) resetInput(state);
        delete button.dataset['pressed'];
    };
    const menu = (event: Event) => event.preventDefault();
    const touch: TouchInput = { button, down, up, cancel, menu };
    button.addEventListener('pointerdown', touch.down);
    button.addEventListener('pointerup', touch.up);
    button.addEventListener('pointercancel', touch.cancel);
    button.addEventListener('lostpointercapture', touch.cancel);
    button.addEventListener('contextmenu', touch.menu);
    state.touchInput = touch;
}

function detachTouchButton(state: InputState) {
    const touch = state.touchInput;
    if (!touch) return;
    touch.button.removeEventListener('pointerdown', touch.down);
    touch.button.removeEventListener('pointerup', touch.up);
    touch.button.removeEventListener('pointercancel', touch.cancel);
    touch.button.removeEventListener('lostpointercapture', touch.cancel);
    touch.button.removeEventListener('contextmenu', touch.menu);
    delete touch.button.dataset['pressed'];
    state.touchInput = null;
}

// P while paused opens photo mode (presentation.md §4.11); no modifier, not in text entry.
function isPhotoKey(state: InputState, event: KeyboardEvent) {
    return (
        event.code === 'KeyP' &&
        !event.repeat &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isTextEntry(event.target) &&
        state.playing &&
        state.userPaused &&
        !state.finished &&
        !state.photo?.active
    );
}

const JUMP_CODES = ['Space', 'ArrowUp', 'KeyW'];

// actions: { release(owner), togglePause(), enterPhoto?() } — the public page-module exports.
// While photo mode is active, PhotoMode.js owns the keyboard and the stage
// pointers (its own listeners): every handler here stands aside.
function onKeyDown(state: InputState, actions: InputActions, event: KeyboardEvent) {
    if (state.photo?.active) return;
    if (isPhotoKey(state, event)) {
        if (typeof actions.enterPhoto !== 'function') return;
        event.preventDefault();
        actions.enterPhoto();
        return;
    }
    // Pause and debug stay available while a button (e.g. the touch jump
    // button) has focus; only real text entry swallows them.
    if (event.code === 'Escape' && !isTextEntry(event.target)) {
        cancelTitleHold(state);
        // Menus (not playing): Escape belongs to Razor (close settings, back).
        if (!state.playing) return;
        event.preventDefault();
        if (!event.repeat) actions.togglePause();
        return;
    }
    if (event.code === 'Backquote' && !isTextEntry(event.target)) {
        state.debugVisible = !state.debugVisible;
        const panel = document.getElementById('journey-art-panel');
        if (panel) panel.hidden = !state.debugVisible;
        return;
    }
    onJumpKeyDown(state, actions, event);
}

function onJumpKeyDown(state: InputState, actions: InputActions, event: KeyboardEvent) {
    if (!JUMP_CODES.includes(event.code) || (isTyping(event.target) && !isTouchButton(event.target))) return;
    event.preventDefault();
    if (event.repeat) return;
    if (!state.playing) {
        beginTitleHold(state, event.code);
        return;
    }
    if (jumpToggles(state)) {
        togglePress(state, actions.release);
        return;
    }
    press(state, event.code);
}

function onKeyUp(state: InputState, actions: InputActions, event: KeyboardEvent) {
    if (state.photo?.active || !JUMP_CODES.includes(event.code)) return;
    cancelTitleHold(state, event.code);
    if (state.inputOwner === TOGGLE_OWNER) {
        event.preventDefault();
        return;
    }
    if (isTyping(event.target) && !isTouchButton(event.target) && state.inputOwner !== event.code) return;
    event.preventDefault();
    actions.release(event.code);
}

export function attachInput(state: InputState, stage: HTMLElement, actions: InputActions) {
    state.keyDown = (event) => onKeyDown(state, actions, event);
    state.keyUp = (event) => onKeyUp(state, actions, event);
    state.blur = () => {
        cancelTitleHold(state);
        resetInput(state);
    };
    window.addEventListener('keydown', state.keyDown);
    window.addEventListener('keyup', state.keyUp);
    window.addEventListener('blur', state.blur);
    state.pointerDown = (event) => {
        if (event.button !== 0 || state.photo?.active) return;
        if (!state.playing) {
            if (!event.isPrimary || !beginTitleHold(state, event.pointerId, event.clientX, event.clientY)) return;
            event.preventDefault();
            try {
                stage.setPointerCapture(event.pointerId);
            } catch {
                /* Pointer already gone. */
            }
            return;
        }
        if (jumpToggles(state)) {
            if (togglePress(state, actions.release)) event.preventDefault();
            return;
        }
        if (!press(state, event.pointerId)) return;
        event.preventDefault();
        stage.setPointerCapture(event.pointerId);
    };
    state.pointerMove = (event) => {
        const hold = state.titleHold;
        if (!hold || hold.owner !== event.pointerId) return;
        if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > TITLE_HOLD_SLOP) cancelTitleHold(state);
    };
    state.pointerUp = (event) => {
        cancelTitleHold(state, event.pointerId);
        if (state.inputOwner !== event.pointerId) return;
        event.preventDefault();
        actions.release(event.pointerId);
    };
    state.pointerCancel = (event) => {
        cancelTitleHold(state, event.pointerId);
        if (state.inputOwner === event.pointerId) resetInput(state);
    };
    stage.addEventListener('pointerdown', state.pointerDown);
    stage.addEventListener('pointermove', state.pointerMove);
    stage.addEventListener('pointerup', state.pointerUp);
    stage.addEventListener('pointercancel', state.pointerCancel);
    stage.addEventListener('lostpointercapture', state.pointerCancel);
    const button = state.hud?.refs?.['touch'];
    if (button) attachTouchButton(state, button, actions);
}

export function detachInput(state: InputState) {
    cancelTitleHold(state);
    if (state.stage && state.pointerMove) state.stage.removeEventListener('pointermove', state.pointerMove);
    if (state.keyDown) window.removeEventListener('keydown', state.keyDown);
    if (state.keyUp) window.removeEventListener('keyup', state.keyUp);
    if (state.blur) window.removeEventListener('blur', state.blur);
    if (state.stage && state.pointerDown) state.stage.removeEventListener('pointerdown', state.pointerDown);
    if (state.stage && state.pointerUp) {
        state.stage.removeEventListener('pointerup', state.pointerUp);
        if (state.pointerCancel) {
            state.stage.removeEventListener('pointercancel', state.pointerCancel);
            state.stage.removeEventListener('lostpointercapture', state.pointerCancel);
        }
    }
    detachTouchButton(state);
}
