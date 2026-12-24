/** The error reaches the console, but what is under way goes on: an effect or a sound that fails must not stop a run. */
export function rethrowLater(error: unknown) {
    queueMicrotask(() => {
        throw error;
    });
}
