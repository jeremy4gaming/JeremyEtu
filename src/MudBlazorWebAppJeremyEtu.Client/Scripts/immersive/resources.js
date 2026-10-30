// @ts-check
// Ressources navigateur d'une session Immersive : écouteurs, minuteurs et image animée.
// Tout ce qui passe par ce registre est retiré en un seul appel à release().

export function createResources(host) {
    const cleanups = [];
    const timers = new Set();
    let frameId = 0;

    return {
        listen(target, type, handler, options) {
            target.addEventListener(type, handler, options);
            cleanups.push(() => target.removeEventListener(type, handler, options));
        },
        timeout(callback, delay) {
            const id = host.setTimeout(() => {
                timers.delete(id);
                callback();
            }, delay);
            timers.add(id);
            return id;
        },
        interval(callback, delay) {
            const id = host.setInterval(callback, delay);
            timers.add(id);
            return id;
        },
        clearTimer(id) {
            host.clearTimeout(id);
            host.clearInterval(id);
            timers.delete(id);
        },
        frame(callback) {
            frameId = host.requestAnimationFrame(callback);
            return frameId;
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
            if (frameId) {
                host.cancelAnimationFrame(frameId);
                frameId = 0;
            }
        }
    };
}
