// Standalone boot of the playable gallery: the bundle (dist/echo-standalone.js) carries its own Three.js,
// so the static page needs neither Blazor nor a browser import map.
export async function boot(mount: HTMLElement) {
    try {
        const { createGame } = await import('./game/Game.ts');
        const instance = createGame(mount);
        globalThis.addEventListener(
            'pagehide',
            () => {
                void instance.dispose();
            },
            { once: true }
        );
        return instance;
    } catch {
        mount.innerHTML =
            '<section class="jn-loading"><span>Echo</span><h1>La galerie n’a pas pu s’ouvrir.</h1><p role="alert">Vérifiez la connexion et servez cette page depuis la racine wwwroot du Client.</p><button type="button">Réessayer</button><a href="/journey">Retrouver Horizons</a></section>';
        (mount.querySelector('button') as HTMLButtonElement).addEventListener(
            'click',
            () => globalThis.location.reload(),
            { once: true }
        );
        return null;
    }
}

const host = document.getElementById('echo-game');
if (host) void boot(host);
