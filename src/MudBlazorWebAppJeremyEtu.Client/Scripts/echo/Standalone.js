// @ts-check
// Standalone mockup boot: the bundle (dist/echo-standalone.js) carries its own Three.js,
// so the static pages need neither Blazor nor a browser import map.
/** @param {HTMLElement} mount */
export async function boot(mount) {
    try {
        const game = mount.id === 'echo-game';
        const module = await import(game ? './game/Game.js' : './Prototype.js');
        const instance = game ? module.createGame(mount) : module.createPrototype(mount);
        globalThis.addEventListener('pagehide', () => { void instance.dispose(); }, { once: true });
        return instance;
    } catch {
        mount.innerHTML = '<section class="jn-loading"><span>Journey Next · maquettes</span><h1>Le carnet n’a pas pu s’ouvrir.</h1><p role="alert">Vérifiez la connexion et servez cet atelier depuis la racine wwwroot du Client.</p><button type="button">Réessayer</button><a href="/journey">Retrouver Horizons</a></section>';
        /** @type {HTMLButtonElement} */ (mount.querySelector('button')).addEventListener('click', () => globalThis.location.reload(), { once: true });
        return null;
    }
}

const host = document.getElementById('echo-prototype') ?? document.getElementById('echo-game');
if (host) void boot(host);
