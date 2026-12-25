// In the menus and in the pause, a key presses the button that declares it (`aria-keyshortcuts`): the page listens to no
// key of its own, and what a screen reader says is what works.

const nameOf = ({ code, key }: KeyboardEvent) => (code === 'Space' ? code : key.length === 1 ? key.toUpperCase() : key);

/**
 * Returns whether there was a button for this key. One that is not in sight yet does not count: a key still held from the
 * run presses nothing in the results, whose buttons come a little later.
 */
export function pressShortcut(page: HTMLElement, event: KeyboardEvent) {
    const name = nameOf(event);
    const button = [...page.querySelectorAll<HTMLButtonElement>('button[aria-keyshortcuts]')].find(
        (candidate) =>
            candidate.ariaKeyShortcuts?.split(' ').includes(name) &&
            !candidate.disabled &&
            candidate.checkVisibility({ visibilityProperty: true })
    );
    button?.click();
    return button !== undefined;
}
