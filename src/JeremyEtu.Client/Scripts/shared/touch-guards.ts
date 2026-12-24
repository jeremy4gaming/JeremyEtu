// A finger held down on a game must not do what it does on a web page: no context menu, no text selection,
// no image drag, no pinch zoom (the blue flash over the whole screen on a long press). Form fields keep their
// normal behaviour, so a name can still be typed and a slider dragged. The CSS side (user-select, touch-callout,
// tap-highlight, touch-action) lives in each game's stylesheet; these listeners cover what CSS cannot on iOS.
const BLOCKED = ['contextmenu', 'selectstart', 'dragstart', 'gesturestart', 'gesturechange'] as const;
const FIELDS = 'input, textarea, select, [contenteditable="true"]';

const isField = (target: EventTarget | null) => target instanceof Element && target.closest(FIELDS) !== null;

// Returns the function that removes the guards (call it when the game is disposed).
export function guardTouch(root: HTMLElement): () => void {
    const controller = new AbortController();
    for (const type of BLOCKED)
        root.addEventListener(
            type,
            (event) => {
                if (!isField(event.target)) event.preventDefault();
            },
            { signal: controller.signal }
        );
    return () => controller.abort();
}
