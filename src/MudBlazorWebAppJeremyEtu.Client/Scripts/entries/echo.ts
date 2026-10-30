// Blazor receives an instance reference; there is no module-scoped scene/state.
export async function mount(element: HTMLElement) {
    const { createGame } = await import('../echo/game/Game.ts');
    return createGame(element);
}
