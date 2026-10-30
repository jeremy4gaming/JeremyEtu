// @ts-check
// Loading progress for Journey Next. Pure: no DOM, no Three.js, so it is unit-tested in Node.
// The game splits a load into weighted phases (code, models, art, warm-up); each loader
// reports a 0..1 fraction for its phase and the bar only ever moves forward.

/** @param {number} value */
const clamp = value => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

// weights: { phase: weight }. onChange(fraction, phaseName, label) is called when the overall value grows.
/**
 * @typedef {Object} Phases
 * @property {(name: string, fraction: number) => void} report
 * @property {(name: string) => void} done
 * @property {() => void} reset
 * @property {number} fraction
 * @property {string} phase
 */
/**
 * @param {Record<string, number>} weights
 * @param {(fraction: number, phase: string, label: string) => void} [onChange]
 * @param {Record<string, string>} [labels]
 * @returns {Phases}
 */
export function createPhases(weights, onChange = () => {}, labels = {}) {
    const names = Object.keys(weights);
    const total = names.reduce((sum, name) => sum + Math.max(0, weights[name]), 0) || 1;
    /** @type {Record<string, number>} */
    const values = Object.fromEntries(names.map(name => [name, 0]));
    let shown = 0;
    let current = names[0] ?? '';
    const compute = () => names.reduce((sum, name) => sum + Math.max(0, weights[name]) * values[name], 0) / total;
    /** @param {string} [name] */
    function update(name) {
        if (name) current = name;
        const next = Math.max(shown, compute());
        const changed = next > shown + 1e-9;
        shown = next;
        if (changed || name) onChange(shown, current, labels[current] ?? '');
    }
    return {
        report(name, fraction) { if (!(name in values)) return; values[name] = Math.max(values[name], clamp(fraction)); update(name); },
        done(name) { this.report(name, 1); },
        // Starts a new session: the bar may go back to zero (a new level), never during one.
        reset() { for (const name of names) values[name] = 0; shown = 0; current = names[0] ?? ''; onChange(0, current, labels[current] ?? ''); },
        get fraction() { return shown; },
        get phase() { return current; }
    };
}

// Resolves with the promises' values; reports the share that has settled. A rejected promise
// counts as settled so a missing optional file never stalls the bar (the caller sees the rejection).
/**
 * @template T
 * @param {ReadonlyArray<T | PromiseLike<T>>} promises
 * @param {(fraction: number) => void} [report]
 * @returns {Promise<Awaited<T>[]>}
 */
export async function trackAll(promises, report = () => {}) {
    const total = promises.length;
    let settled = 0;
    if (!total) { report(1); return []; }
    const tick = () => { settled++; report(settled / total); };
    return Promise.all(promises.map(promise => Promise.resolve(promise).then(value => { tick(); return value; }, error => { tick(); throw error; })));
}

// Resolves with `fallback` if the promise has not settled after `ms` (a stalled network must not hold the game).
/**
 * @template T
 * @template [F=null]
 * @param {T | PromiseLike<T>} promise
 * @param {number} ms
 * @param {F} [fallback]
 * @returns {Promise<Awaited<T> | F>}
 */
export function withTimeout(promise, ms, fallback = /** @type {F} */ (/** @type {unknown} */ (null))) {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const timeout = new Promise(/** @param {(value: F) => void} resolve */ resolve => { timer = setTimeout(() => resolve(fallback), ms); });
    return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

// One shared load: started once, any number of listeners, progress never goes backwards.
/**
 * @template T
 * @param {(report: (fraction: number) => void) => T | PromiseLike<T>} run
 */
export function createLoadTask(run) {
    let fraction = 0;
    /** @type {Promise<Awaited<T>> | null} */
    let promise = null;
    /** @type {Set<(fraction: number) => void>} */
    const listeners = new Set();
    const emit = () => { for (const listener of listeners) listener(fraction); };
    return {
        start() {
            if (!promise) {
                promise = Promise.resolve(run(value => { const next = Math.max(fraction, clamp(value)); if (next !== fraction) { fraction = next; emit(); } }))
                    .then(value => { fraction = 1; emit(); return value; }, error => { fraction = 1; emit(); throw error; });
            }
            return promise;
        },
        /** @param {(fraction: number) => void} listener */
        subscribe(listener) { listeners.add(listener); listener(fraction); return () => listeners.delete(listener); },
        get fraction() { return fraction; },
        get started() { return promise !== null; }
    };
}

/** @param {number} fraction */
export const formatPercent = fraction => `${Math.round(clamp(fraction) * 100)} %`;

// Reassuring text, escalating when a load drags on.
/** @param {number} seconds */
export function slowHint(seconds) {
    if (seconds > 25) return 'Le chargement est long. Vérifiez votre connexion : le jeu démarrera avec les décors de secours.';
    if (seconds > 8) return 'Les images du décor sont lourdes, encore un instant…';
    return '';
}
