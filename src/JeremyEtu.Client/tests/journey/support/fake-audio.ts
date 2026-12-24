/** Until the end of the scope, `new AudioContext()` gives this one and no sound file can be loaded. */
export function fakeAudioContext(context: object): Disposable {
    const { AudioContext, fetch } = globalThis;
    Object.assign(globalThis, {
        AudioContext: function () {
            return context;
        },
        fetch: () => Promise.reject(Error('offline')),
    });
    return {
        [Symbol.dispose]() {
            Object.assign(globalThis, { AudioContext, fetch });
        },
    };
}
