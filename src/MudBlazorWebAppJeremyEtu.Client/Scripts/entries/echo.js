// @ts-check
// Blazor receives an instance reference; there is no module-scoped scene/state.
/** @param {HTMLElement} element */
export async function mount(element) {
    const url = new URL(location.href);
    if (url.pathname.replace(/\/$/, '').endsWith('/maquettes') || url.searchParams.has('maquette')) {
        const { createPrototype } = await import('../echo/Prototype.js');
        return createPrototype(element);
    }
    const { createGame } = await import('../echo/game/Game.js');
    return createGame(element);
}
