// The pages already seen open without a network, and the site can be installed (Scripts/site/worker.ts).
const WORKER = '/sw.js';

export function startServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // The content pages refuse a script address that does not come from a named policy (Trusted Types).
    const policy = window.trustedTypes?.createPolicy('service-worker', { createScriptURL: () => WORKER });
    addEventListener('load', () => {
        navigator.serviceWorker
            .register(policy?.createScriptURL(WORKER) ?? WORKER)
            .then(() => tellFiles())
            .catch(() => {
                /* Optional: without it, the site only needs the network. */
            });
    });
    // A game loads its models and its sounds little by little: all are known when the visitor leaves it.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void tellFiles(filesOfNextVisit());
    });
}

async function tellFiles(others: readonly string[] = []) {
    const { active } = await navigator.serviceWorker.ready;
    active?.postMessage([...performance.getEntriesByType('resource').map(({ name }) => name), ...others]);
}

/** What an island needs to start without the server (Components/App.razor), unless the visitor pays for each megabyte. */
function filesOfNextVisit() {
    const files = document.body.dataset['nextVisit'];
    return files && !navigator.connection?.saveData ? files.split(' ') : [];
}

/** On the offline page: the links to the pages that this device holds. */
export async function showKeptPages() {
    const part = document.querySelector('[data-kept]');
    if (!part || !('caches' in window)) return;
    for (const link of part.querySelectorAll('a')) {
        link.hidden = !(await caches.match(link.href));
        if (!link.hidden) part.removeAttribute('hidden');
    }
}
