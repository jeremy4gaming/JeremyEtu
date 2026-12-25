/** For what the game does without: a storage or a sound that the browser refuses. */
export const reportIgnoredError = (scope: string, error: unknown) =>
    console.debug(`[immersive] ${scope} ignored:`, error);
