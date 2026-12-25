// The jump has one owner at a time: a key, a finger on the landscape or on the button of the screen, or, for a player who
// toggles the charge, whatever pressed first. What a release does to the run is given by the page, through `actions`.
import { beginTitleHold, endTitleHold, moveTitleHold } from './input/title-hold.ts';
import type { JourneyState } from './state.ts';

/** The code of a key, the number of a pointer, or TOGGLE_OWNER. */
export type InputOwner = number | string;

interface InputActions {
    release: (owner: InputOwner) => void;
    togglePause: () => void;
    /** Returns whether the photo mode has opened. */
    enterPhoto: () => boolean;
}

/** « Appui pour basculer » : the first press arms, the next one releases, from any source. Letting go does nothing. */
export const TOGGLE_OWNER = 'toggle';
const JUMP_KEYS = ['Space', 'ArrowUp', 'KeyW'];

/** On a control, the keys are for that control: Space would press the button too. */
export function isTyping(element: EventTarget | null) {
    return (
        element instanceof HTMLElement &&
        (element.isContentEditable ||
            ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(element.tagName) ||
            element.closest('[role="button"]') !== null)
    );
}

const NON_TEXT_INPUTS = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'];

/** Where letters are typed, and where Escape has a meaning of its own. */
export function isTextEntry(element: EventTarget | null) {
    if (element instanceof HTMLInputElement) return !NON_TEXT_INPUTS.includes(element.type);
    return (
        element instanceof HTMLElement &&
        (element.isContentEditable || ['TEXTAREA', 'SELECT'].includes(element.tagName))
    );
}

/** The button that jumps is no reason to refuse a key that jumps. */
const isBusyElsewhere = (state: JourneyState, { target }: KeyboardEvent) =>
    isTyping(target) && target !== touchButton(state);

const touchButton = (state: JourneyState) => state.hud?.refs['touch'];

/** Refused after a fall, for what is still held not to jump once back up. */
export function press(state: JourneyState, owner: InputOwner) {
    if (!state.playing || state.paused || state.inputOwner !== null || state.wipeout > 0) return false;
    state.inputOwner = owner;
    state.pressed = true;
    return true;
}

export const jumpToggles = (state: JourneyState) => state.settings.jumpMode === 'toggle';

/** Returns what the press has done: null when it was refused. */
export function togglePress(state: JourneyState, release: InputActions['release']) {
    if (state.inputOwner === TOGGLE_OWNER) {
        release(TOGGLE_OWNER);
        return 'release';
    }
    return press(state, TOGGLE_OWNER) ? 'press' : null;
}

/** Drops the charge without a jump: another window, a pause, a fall, a gesture of the phone. */
export function resetInput(state: JourneyState) {
    const { inputOwner: owner, stage } = state,
        button = touchButton(state);
    state.inputOwner = null;
    state.pressed = false;
    state.charge = 0;
    for (const element of [stage, button])
        if (typeof owner === 'number' && element?.hasPointerCapture(owner)) element.releasePointerCapture(owner);
    delete button?.dataset['pressed'];
}

const isPhotoKey = (event: KeyboardEvent) =>
    event.code === 'KeyP' &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !isTextEntry(event.target);

function onKeyDown(state: JourneyState, actions: InputActions, event: KeyboardEvent) {
    if (isPhotoKey(event) && actions.enterPhoto()) {
        event.preventDefault();
        return;
    }
    if (event.code === 'Escape' && !isTextEntry(event.target)) {
        endTitleHold(state);
        // In the menus, it is the page that goes back.
        if (!state.playing) return;
        event.preventDefault();
        if (!event.repeat) actions.togglePause();
        return;
    }
    if (JUMP_KEYS.includes(event.code) && !isBusyElsewhere(state, event)) onJumpKeyDown(state, actions, event);
}

function onJumpKeyDown(state: JourneyState, actions: InputActions, event: KeyboardEvent) {
    event.preventDefault();
    if (event.repeat) return;
    if (!state.playing) beginTitleHold(state, event.code);
    else if (jumpToggles(state)) togglePress(state, actions.release);
    else press(state, event.code);
}

function onKeyUp(state: JourneyState, actions: InputActions, event: KeyboardEvent) {
    if (!JUMP_KEYS.includes(event.code)) return;
    endTitleHold(state, event.code);
    if (isBusyElsewhere(state, event) && state.inputOwner !== event.code) return;
    // On the button of the jump, letting go of Space would press it.
    event.preventDefault();
    actions.release(event.code);
}

/** `pad`: the landscape, or the button of the screen. It keeps the finger that has drifted off it. */
function onPointerDown(state: JourneyState, actions: InputActions, pad: HTMLElement, event: PointerEvent) {
    if (event.button !== 0) return;
    if (!state.playing) {
        if (!event.isPrimary || !beginTitleHold(state, event.pointerId, event.clientX, event.clientY)) return;
        event.preventDefault();
        pad.setPointerCapture(event.pointerId);
        return;
    }
    // Neither focus, nor selection, nor the menu of a long press.
    event.preventDefault();
    const pressed = jumpToggles(state)
        ? togglePress(state, actions.release) === 'press'
        : press(state, event.pointerId);
    if (!pressed) return;
    if (!jumpToggles(state)) pad.setPointerCapture(event.pointerId);
    if (pad === touchButton(state)) pad.dataset['pressed'] = 'true';
}

function onPointerUp(state: JourneyState, actions: InputActions, event: PointerEvent) {
    endTitleHold(state, event.pointerId);
    if (state.inputOwner !== event.pointerId) return;
    event.preventDefault();
    actions.release(event.pointerId);
}

/** A finger also loses its capture as it lifts: this does not disarm a charge that toggles. */
function onPointerLost(state: JourneyState, { pointerId, type }: PointerEvent) {
    endTitleHold(state, pointerId);
    const cancelled = type === 'pointercancel' && state.inputOwner === TOGGLE_OWNER;
    if (cancelled || state.inputOwner === pointerId) resetInput(state);
}

/** Until the page is left. The photo mode has its own (photo-mode/controls.ts): these stand aside in the meantime. */
export function attachInput(state: JourneyState, stage: HTMLElement, actions: InputActions) {
    const { signal } = state.leaving;
    const listen = <K extends keyof HTMLElementEventMap>(
        target: HTMLElement | Window,
        type: K,
        react: (event: HTMLElementEventMap[K]) => void
    ) => {
        const unlessPhoto = (event: Event) => {
            if (!state.photo) react(event as HTMLElementEventMap[K]);
        };
        target.addEventListener(type, unlessPhoto, { signal });
    };
    listen(window, 'keydown', (event) => onKeyDown(state, actions, event));
    listen(window, 'keyup', (event) => onKeyUp(state, actions, event));
    listen(window, 'blur', () => {
        endTitleHold(state);
        resetInput(state);
    });
    listen(stage, 'pointermove', ({ pointerId, clientX, clientY }) =>
        moveTitleHold(state, pointerId, clientX, clientY)
    );
    for (const pad of [stage, touchButton(state)]) {
        if (!pad) continue;
        listen(pad, 'pointerdown', (event) => onPointerDown(state, actions, pad, event));
        listen(pad, 'pointerup', (event) => onPointerUp(state, actions, event));
        listen(pad, 'pointercancel', (event) => onPointerLost(state, event));
        listen(pad, 'lostpointercapture', (event) => onPointerLost(state, event));
    }
}
