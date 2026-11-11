// The header is prerendered and visible before Blazor is interactive: the app
// starts after `load` so the intro animation plays once. During that window the
// drawer can only be driven with CSS, so open it here and remember the intent.
// Blazor replaces the prerendered DOM when it starts, and MainLayout reads this
// one-shot intent to reopen the drawer instead of letting it close itself.
let pendingOpen = false;

window.jlNav = {
    consumeOpenIntent: () => {
        // Called by MainLayout after its first interactive render: from now on
        // Blazor owns the drawer and this fallback must not touch it anymore.
        document.documentElement.dataset['appReady'] = 'true';
        const value = pendingOpen;
        pendingOpen = false;
        return value;
    },
};

function blazorReady(): boolean {
    return document.documentElement.dataset['appReady'] === 'true';
}

document.addEventListener(
    'click',
    (event) => {
        if (blazorReady()) {
            return;
        }

        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest('.app-menu-button');
        if (!button) {
            return;
        }

        const drawer = document.querySelector('.app-drawer');
        if (!drawer) {
            return;
        }

        const opening = drawer.classList.contains('mud-drawer--closed');
        drawer.classList.toggle('mud-drawer--open', opening);
        drawer.classList.toggle('mud-drawer--closed', !opening);
        drawer.classList.remove('mud-drawer--initial');
        button.setAttribute('aria-expanded', String(opening));
        pendingOpen = opening;
    },
    { capture: true }
);

// PWA : cache des fichiers statiques et repli hors ligne. Sans service worker, le site
// reste utilisable, mais il n'est pas disponible hors ligne et Chrome n'affiche pas
// son invitation d'installation automatique.
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {
            /* optionnel : le site fonctionne normalement sans cache */
        });
    });
}
