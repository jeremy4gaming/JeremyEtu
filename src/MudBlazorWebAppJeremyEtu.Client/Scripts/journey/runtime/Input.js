// @ts-check
// Jump input ownership (one key or pointer at a time) and DOM listeners,
// including the on-screen SAUTER button (pointer events, no Blazor round trip).
// Leaf module: gameplay reactions (release-to-jump guard, pause) are supplied by
// the orchestrator through `actions`, so this file never imports the simulation.

/**
 * @typedef {number | string} InputOwner
 * @typedef {{ owner: InputOwner, x: number, y: number, done: boolean, timer: ReturnType<typeof setTimeout> | 0 }} TitleHold
 * @typedef {{ button: HTMLElement, down: (event: PointerEvent) => void, up: (event: PointerEvent) => void,
 *   cancel: (event: PointerEvent) => void, menu: (event: Event) => void }} TouchInput
 * @typedef {Omit<import('./State.js').JourneyState, 'inputOwner'> & { inputOwner: InputOwner | null,
 *   pointerMove?: ((event: PointerEvent) => void) | null, touchInput?: TouchInput | null, titleHold?: TitleHold | null }} InputState
 * @typedef {{ release: (owner: InputOwner) => void, togglePause: () => void, enterPhoto?: () => void }} InputActions
 */

// Jump keys: ignored on any control (Space would also activate a focused
// button); the touch button is exempted at the call sites.
/** @param {EventTarget | null | undefined} element */
export function isTyping(element) {
    return element instanceof HTMLElement && (element.isContentEditable
        || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(element.tagName)
        || element.closest('[role="button"]') !== null);
}

/** @param {EventTarget | null} target */
function isTouchButton(target) {
    return target instanceof Element && target.classList.contains('journey-touch');
}

const NON_TEXT_INPUTS = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'];

// Escape / Backquote: ignored only where the key can be typed or consumed by the control.
/** @param {EventTarget | null | undefined} element */
export function isTextEntry(element) {
    if (!(element instanceof HTMLElement)) return false;
    if (element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return true;
    return element.tagName === 'INPUT' && !NON_TEXT_INPUTS.includes(/** @type {HTMLInputElement} */ (element).type);
}

/**
 * @param {InputState} state
 * @param {InputOwner} owner
 */
export function press(state, owner) {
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

/** @param {InputState} state */
export function jumpToggles(state) {
    return state.settings?.jumpMode === 'toggle';
}

// Toggle-mode press: arms, or releases what is armed. Returns 'press' |
// 'release' | null (refused: not playing, paused, wipeout…).
/**
 * @param {InputState} state
 * @param {(owner: InputOwner) => void} release
 * @returns {'press' | 'release' | null}
 */
export function togglePress(state, release) {
    if (state.inputOwner === TOGGLE_OWNER) {
        release(TOGGLE_OWNER);
        return 'release';
    }
    return press(state, TOGGLE_OWNER) ? 'press' : null;
}

/** @param {InputState} state */
export function cancelInput(state) {
    if (state.inputOwner === 'touch') resetInput(state);
}

/** @param {InputState} state */
export function resetInput(state) {
    const pointerId = state.inputOwner;
    state.inputOwner = null;
    state.pressed = false;
    state.charge = 0;
    if (typeof pointerId === 'number' && state.stage?.hasPointerCapture(pointerId)) {
        state.stage.releasePointerCapture(pointerId);
    }
    const button = state.touchInput?.button;
    if (button) {
        if (typeof pointerId === 'number' && button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
        if (button.dataset.pressed) delete button.dataset.pressed;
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
export const TITLE_HOLD_SLOP = 12; // px of pointer travel that cancels (scrolling, R8)

/** @param {InputState} state */
function titleHost(state) {
    return state.stage?.parentElement ?? null;
}

/** @param {InputState} state */
export function titleHoldAvailable(state) {
    const host = titleHost(state);
    return !!host && host.dataset.screen === 'title' && host.dataset.busy !== 'true'
        && !state.playing && state.levelReady && !state.disposed && !!state.dotnet;
}

/**
 * @param {InputState} state
 * @param {InputOwner} owner
 */
export function beginTitleHold(state, owner, x = 0, y = 0) {
    const host = titleHost(state);
    if (state.titleHold || !host || !titleHoldAvailable(state)) return false;
    /** @type {TitleHold} */
    const hold = { owner, x, y, done: false, timer: 0 };
    hold.timer = setTimeout(() => {
        if (state.titleHold !== hold) return;
        hold.done = true;
        if (!titleHoldAvailable(state)) { cancelTitleHold(state); return; }
        host.dataset.hold = 'done';
        state.dotnet?.invokeMethodAsync('OnTitleHold').catch(() => {});
    }, TITLE_HOLD_MS);
    state.titleHold = hold;
    host.dataset.hold = 'on';
    return true;
}

// Release before completion, pointer travel, blur, Escape or teardown.
/**
 * @param {InputState} state
 * @param {InputOwner} [owner]
 */
export function cancelTitleHold(state, owner) {
    const hold = state.titleHold;
    if (!hold || (owner !== undefined && hold.owner !== owner)) return false;
    clearTimeout(hold.timer);
    state.titleHold = null;
    const host = titleHost(state);
    if (host && host.dataset.hold) delete host.dataset.hold;
    return !hold.done;
}

// On-screen SAUTER button (created by HudView inside `.journey-hud-root`).
// Handled entirely in JS (H2-007): no Blazor round trip on press or release.
// The pointer is captured, so a finger drifting off the button keeps charging;
// only pointercancel / lost capture (OS gesture, blur) cancel without launching.
/**
 * @param {InputState} state
 * @param {HTMLElement} button
 * @param {InputActions} actions
 */
function attachTouchButton(state, button, actions) {
    const down = /** @param {PointerEvent} event */ event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        // No focus move, text selection, long-press callout or emulated mouse events.
        event.preventDefault();
        if (jumpToggles(state)) {
            // The pressed look stays on while the charge / turn is armed.
            if (togglePress(state, actions.release) === 'press') button.dataset.pressed = 'true';
            return;
        }
        if (!press(state, event.pointerId)) return;
        try { button.setPointerCapture(event.pointerId); } catch { /* Pointer already gone. */ }
        button.dataset.pressed = 'true';
    };
    const up = /** @param {PointerEvent} event */ event => {
        if (state.inputOwner !== event.pointerId) return;
        event.preventDefault();
        actions.release(event.pointerId);
        delete button.dataset.pressed;
    };
    const cancel = /** @param {PointerEvent} event */ event => {
        if (state.inputOwner === TOGGLE_OWNER) {
            if (event.type === 'pointercancel') resetInput(state);   // OS gesture: drop the charge
            return;
        }
        if (state.inputOwner === event.pointerId) resetInput(state);
        delete button.dataset.pressed;
    };
    const menu = /** @param {Event} event */ event => event.preventDefault();
    /** @type {TouchInput} */
    const touch = { button, down, up, cancel, menu };
    button.addEventListener('pointerdown', touch.down);
    button.addEventListener('pointerup', touch.up);
    button.addEventListener('pointercancel', touch.cancel);
    button.addEventListener('lostpointercapture', touch.cancel);
    button.addEventListener('contextmenu', touch.menu);
    state.touchInput = touch;
}

/** @param {InputState} state */
function detachTouchButton(state) {
    const touch = state.touchInput;
    if (!touch) return;
    touch.button.removeEventListener('pointerdown', touch.down);
    touch.button.removeEventListener('pointerup', touch.up);
    touch.button.removeEventListener('pointercancel', touch.cancel);
    touch.button.removeEventListener('lostpointercapture', touch.cancel);
    touch.button.removeEventListener('contextmenu', touch.menu);
    delete touch.button.dataset.pressed;
    state.touchInput = null;
}

// P while paused opens photo mode (presentation.md §4.11); no modifier, not in text entry.
/**
 * @param {InputState} state
 * @param {KeyboardEvent} event
 */
export function isPhotoKey(state, event) {
    return event.code === 'KeyP' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey
        && !isTextEntry(event.target) && state.playing && state.userPaused && !state.finished && !state.photo?.active;
}

// actions: { release(owner), togglePause(), enterPhoto?() } — the public page-module exports.
// While photo mode is active, PhotoMode.js owns the keyboard and the stage
// pointers (its own listeners): every handler here stands aside.
/**
 * @param {InputState} state
 * @param {HTMLElement} stage
 * @param {InputActions} actions
 */
export function attachInput(state, stage, actions) {
    state.keyDown = event => {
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
        if (!['Space', 'ArrowUp', 'KeyW'].includes(event.code)
            || (isTyping(event.target) && !isTouchButton(event.target))) return;
        event.preventDefault();
        if (event.repeat) return;
        if (!state.playing) { beginTitleHold(state, event.code); return; }
        if (jumpToggles(state)) { togglePress(state, actions.release); return; }
        press(state, event.code);
    };
    state.keyUp = event => {
        if (state.photo?.active || !['Space', 'ArrowUp', 'KeyW'].includes(event.code)) return;
        cancelTitleHold(state, event.code);
        if (state.inputOwner === TOGGLE_OWNER) { event.preventDefault(); return; }
        if (isTyping(event.target) && !isTouchButton(event.target)
            && state.inputOwner !== event.code) return;
        event.preventDefault();
        actions.release(event.code);
    };
    state.blur = () => { cancelTitleHold(state); resetInput(state); };
    window.addEventListener('keydown', state.keyDown);
    window.addEventListener('keyup', state.keyUp);
    window.addEventListener('blur', state.blur);
    state.pointerDown = event => {
        if (event.button !== 0 || state.photo?.active) return;
        if (!state.playing) {
            if (!event.isPrimary || !beginTitleHold(state, event.pointerId, event.clientX, event.clientY)) return;
            event.preventDefault();
            try { stage.setPointerCapture(event.pointerId); } catch { /* Pointer already gone. */ }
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
    state.pointerMove = event => {
        const hold = state.titleHold;
        if (!hold || hold.owner !== event.pointerId) return;
        if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > TITLE_HOLD_SLOP) cancelTitleHold(state);
    };
    state.pointerUp = event => {
        cancelTitleHold(state, event.pointerId);
        if (state.inputOwner !== event.pointerId) return;
        event.preventDefault();
        actions.release(event.pointerId);
    };
    state.pointerCancel = event => {
        cancelTitleHold(state, event.pointerId);
        if (state.inputOwner === event.pointerId) resetInput(state);
    };
    stage.addEventListener('pointerdown', state.pointerDown);
    stage.addEventListener('pointermove', state.pointerMove);
    stage.addEventListener('pointerup', state.pointerUp);
    stage.addEventListener('pointercancel', state.pointerCancel);
    stage.addEventListener('lostpointercapture', state.pointerCancel);
    const button = state.hud?.refs?.touch;
    if (button) attachTouchButton(state, button, actions);
}

/** @param {InputState} state */
export function detachInput(state) {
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
