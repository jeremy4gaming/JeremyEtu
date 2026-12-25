// The panels of the games are dialogs that a button opens by itself (`commandfor`): the browser traps the focus, closes on
// Escape and gives the focus back.

/** While one is open, the keys are for it. */
export const isPanelOpen = () => document.querySelector('dialog[open]') !== null;

/** Safari only knows these buttons since its version 26.2: this does the same before. */
export function openPanels(root: HTMLElement, signal: AbortSignal) {
    if ('command' in HTMLButtonElement.prototype) return;
    const onClick = ({ target }: Event) => {
        const button = target instanceof Element ? target.closest('button[commandfor]') : null;
        const panel = document.getElementById(button?.getAttribute('commandfor') ?? '');
        if (!(panel instanceof HTMLDialogElement)) return;
        if (button?.getAttribute('command') === 'show-modal') panel.showModal();
        else panel.close();
    };
    root.addEventListener('click', onClick, { signal });
}
