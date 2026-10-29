// Blazor receives an instance reference; there is no module-scoped scene/state.
export async function mount(element) {
    const url = new URL(location.href);
    if (url.pathname.replace(/\/$/, '').endsWith('/maquettes') || url.searchParams.has('maquette')) {
        const { createPrototype } = await import('../js/journey-next/Prototype.js');
        return createPrototype(element);
    }
    const { createGame } = await import('../js/journey-next/game/Game.js');
    return createGame(element);
}
