// What a session borrows from the browser: listeners and timers. A single call to release() gives everything back.

export function createResources(host: Window & typeof globalThis) {
    const cleanups: Array<() => void> = [];
    const timers = new Set<number>();

    return {
        listen(
            target: EventTarget,
            type: string,
            handler: EventListenerOrEventListenerObject,
            options?: boolean | AddEventListenerOptions
        ) {
            target.addEventListener(type, handler, options);
            cleanups.push(() => target.removeEventListener(type, handler, options));
        },
        timeout(callback: () => void, delay: number) {
            const id = host.setTimeout(() => {
                timers.delete(id);
                callback();
            }, delay);
            timers.add(id);
            return id;
        },
        interval(callback: () => void, delay: number) {
            const id = host.setInterval(callback, delay);
            timers.add(id);
            return id;
        },
        clearTimer(id: number) {
            host.clearTimeout(id);
            host.clearInterval(id);
            timers.delete(id);
        },
        release() {
            for (const cleanup of cleanups.splice(0)) {
                cleanup();
            }
            for (const id of timers) {
                host.clearTimeout(id);
                host.clearInterval(id);
            }
            timers.clear();
        },
    };
}
