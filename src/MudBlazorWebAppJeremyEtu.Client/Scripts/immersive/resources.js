// @ts-check
// Ressources navigateur d'une session Immersive : écouteurs, minuteurs et image animée.
// Tout ce qui passe par ce registre est retiré en un seul appel à release().

/**
 * @param {Window & typeof globalThis} host
 */
export function createResources(host) {
    /** @type {Array<() => void>} */
    const cleanups = [];
    /** @type {Set<number>} */
    const timers = new Set();
    let frameId = 0;

    return {
        /**
         * @param {EventTarget} target
         * @param {string} type
         * @param {EventListenerOrEventListenerObject} handler
         * @param {boolean | AddEventListenerOptions} [options]
         */
        listen(target, type, handler, options) {
            target.addEventListener(type, handler, options);
            cleanups.push(() => target.removeEventListener(type, handler, options));
        },
        /** @param {() => void} callback @param {number} delay */
        timeout(callback, delay) {
            const id = host.setTimeout(() => {
                timers.delete(id);
                callback();
            }, delay);
            timers.add(id);
            return id;
        },
        /** @param {() => void} callback @param {number} delay */
        interval(callback, delay) {
            const id = host.setInterval(callback, delay);
            timers.add(id);
            return id;
        },
        /** @param {number} id */
        clearTimer(id) {
            host.clearTimeout(id);
            host.clearInterval(id);
            timers.delete(id);
        },
        /** @param {FrameRequestCallback} callback */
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
