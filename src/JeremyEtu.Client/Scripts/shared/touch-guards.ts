// A finger held down on a game must not do what it does on a web page: no context menu, no text selection, no image drag,
// no pinch zoom. A field keeps its behaviour, so that a name can be typed and a slider dragged. The stylesheet of each game
// has the rest (user-select, touch-callout, tap-highlight, touch-action): this is what it cannot do on iOS.
const BLOCKED = ['contextmenu', 'selectstart', 'dragstart', 'gesturestart', 'gesturechange'];
const FIELDS = 'input, textarea, select, [contenteditable="true"]';

export const isField = (target: EventTarget | null) => target instanceof Element && target.closest(FIELDS) !== null;

export const isButton = (target: EventTarget | null) =>
    target instanceof Element && target.closest('button, a') !== null;

export function guardTouch(root: HTMLElement, signal: AbortSignal) {
    const block = (event: Event) => {
        if (!isField(event.target)) event.preventDefault();
    };
    for (const type of BLOCKED) root.addEventListener(type, block, { signal });
    root.addEventListener('mousedown', keepFocus, { signal });
}

/** A button clicked with the mouse does not keep the focus: Space stays the button of the game. */
function keepFocus(event: MouseEvent) {
    if (isButton(event.target)) event.preventDefault();
}
