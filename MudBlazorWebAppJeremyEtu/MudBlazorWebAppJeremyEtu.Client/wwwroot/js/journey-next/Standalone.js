// Standalone mockup boot: reuse the generated dependency map instead of copying
// or hard-coding a second Three.js version. No Blazor / Journey bootstrap.
export async function boot(mount) {
    try {
        const response = await fetch(new URL('../../importmap.json', import.meta.url));
        if (!response.ok) throw new Error('The shared browser dependency map could not be loaded.');
        const definition = await response.json();
        const importMap = document.createElement('script');
        importMap.type = 'importmap';
        importMap.textContent = JSON.stringify(definition);
        document.head.appendChild(importMap);
        const game = mount.id === 'journey-next-game';
        const module = await import(game ? './game/Game.js' : './Prototype.js');
        const instance = game ? module.createGame(mount) : module.createPrototype(mount);
        globalThis.addEventListener('pagehide', () => { void instance.dispose(); }, { once: true });
        return instance;
    } catch {
        mount.innerHTML = '<section class="jn-loading"><span>Journey Next · maquettes</span><h1>Le carnet n’a pas pu s’ouvrir.</h1><p role="alert">Vérifiez la connexion et servez cet atelier depuis la racine wwwroot du Client.</p><button type="button">Réessayer</button><a href="/journey">Retrouver Horizons</a></section>';
        mount.querySelector('button').addEventListener('click', () => globalThis.location.reload(), { once: true });
        return null;
    }
}

const host = document.getElementById('journey-next-prototype') ?? document.getElementById('journey-next-game');
if (host) void boot(host);
