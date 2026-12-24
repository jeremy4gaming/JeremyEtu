import { find } from './find.ts';

/**
 * On the first visit, the server runs the island through a connection that can end; the next visits run in WebAssembly.
 * The page starts again when nothing in it would answer any more.
 */
export function keepIslandAlive() {
    const notice = document.getElementById('components-reconnect-modal');
    if (!notice) return;

    // While the server may still know the page, Blazor tries by itself: it does not after a restart or a long absence.
    notice.addEventListener('components-reconnect-state-changed', ({ detail }) => {
        if (detail.state === 'rejected') location.reload();
    });
    // It says nothing when its script, or the very first connection, does not arrive: the page would wait for good. Started
    // again, it may even do without the server, if .NET has arrived in the meantime.
    const giveUp = () => notice.classList.add('components-reconnect-failed');
    if (!('Blazor' in window)) giveUp();
    addEventListener('unhandledrejection', () => {
        if (!inBrowser()) giveUp();
    });
    find(notice, 'button').addEventListener('click', () => location.reload());
    // It may wait for 30 seconds between two tries, but makes one at once for a page that is shown again.
    addEventListener('online', () => document.dispatchEvent(new Event('visibilitychange')));

    // The « back » button gives the page back as it was left, at once, but Blazor had ended its connection.
    addEventListener('pageshow', ({ persisted }) => {
        if (persisted && !inBrowser()) location.reload();
    });
}

/** .NET runs here: the page no longer needs its server. */
const inBrowser = () => Boolean(window.getDotnetRuntime?.(0));
