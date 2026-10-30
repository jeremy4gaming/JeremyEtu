// Blazor receives an instance reference; there is no module-scoped scene/state.
export async function mount(element: HTMLElement) {
    const url = new URL(location.href);
    if (url.pathname.replace(/\/$/, '').endsWith('/maquettes') || url.searchParams.has('maquette')) {
        const { createPrototype } = await import('../echo/Prototype.ts');
        return createPrototype(element);
    }
    const { createGame } = await import('../echo/game/Game.ts');
    return createGame(element);
}
