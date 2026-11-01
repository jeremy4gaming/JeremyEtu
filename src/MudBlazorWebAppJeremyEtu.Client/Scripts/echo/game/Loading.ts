// Loading progress for Journey Next. Pure: no DOM, no Three.js, so it is unit-tested in Node.
// The game splits a load into weighted phases (code, models, art, warm-up); each loader
// reports a 0..1 fraction for its phase and the bar only ever moves forward.

const clamp = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

// weights: { phase: weight }. onChange(fraction, phaseName, label) is called when the overall value grows.
export interface Phases {
    report: (name: string, fraction: number) => void;
    done: (name: string) => void;
    reset: () => void;
    fraction: number;
    phase: string;
}
interface PhaseState {
    weight: number;
    value: number;
}
export function createPhases(
    weights: Record<string, number>,
    onChange: (fraction: number, phase: string, label: string) => void = () => {},
    labels: Record<string, string> = {}
): Phases {
    const phases = new Map(
        Object.entries(weights).map(([name, weight]): [string, PhaseState] => [
            name,
            { weight: Math.max(0, weight), value: 0 },
        ])
    );
    const names = Object.keys(weights);
    const total = [...phases.values()].reduce((sum, phase) => sum + phase.weight, 0) || 1;
    let shown = 0;
    let current = names[0] ?? '';
    const compute = () => [...phases.values()].reduce((sum, phase) => sum + phase.weight * phase.value, 0) / total;
    function update(name?: string) {
        if (name) current = name;
        const next = Math.max(shown, compute());
        const changed = next > shown + 1e-9;
        shown = next;
        if (changed || name) onChange(shown, current, labels[current] ?? '');
    }
    return {
        report(name, fraction) {
            const phase = phases.get(name);
            if (!phase) return;
            phase.value = Math.max(phase.value, clamp(fraction));
            update(name);
        },
        done(name) {
            this.report(name, 1);
        },
        // Starts a new session: the bar may go back to zero (a new level), never during one.
        reset() {
            for (const phase of phases.values()) phase.value = 0;
            shown = 0;
            current = names[0] ?? '';
            onChange(0, current, labels[current] ?? '');
        },
        get fraction() {
            return shown;
        },
        get phase() {
            return current;
        },
    };
}

// Resolves with the promises' values; reports the share that has settled. A rejected promise
// counts as settled so a missing optional file never stalls the bar (the caller sees the rejection).
export async function trackAll<T>(
    promises: ReadonlyArray<T | PromiseLike<T>>,
    report: (fraction: number) => void = () => {}
): Promise<Awaited<T>[]> {
    const total = promises.length;
    let settled = 0;
    if (!total) {
        report(1);
        return [];
    }
    const tick = () => {
        settled++;
        report(settled / total);
    };
    return Promise.all(
        promises.map((promise) =>
            Promise.resolve(promise).then(
                (value) => {
                    tick();
                    return value;
                },
                (error) => {
                    tick();
                    throw error;
                }
            )
        )
    );
}

// Resolves with `fallback` if the promise has not settled after `ms` (a stalled network must not hold the game).
export function withTimeout<T, F = null>(
    promise: T | PromiseLike<T>,
    ms: number,
    fallback: F = null as F
): Promise<Awaited<T> | F> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<F>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
    });
    return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

// One shared load: started once, any number of listeners, progress never goes backwards.
export function createLoadTask<T>(run: (report: (fraction: number) => void) => T | PromiseLike<T>) {
    let fraction = 0;
    let promise: Promise<Awaited<T>> | null = null;
    const listeners = new Set<(fraction: number) => void>();
    const emit = () => {
        for (const listener of listeners) listener(fraction);
    };
    return {
        start() {
            if (!promise) {
                promise = Promise.resolve(
                    run((value) => {
                        const next = Math.max(fraction, clamp(value));
                        if (next !== fraction) {
                            fraction = next;
                            emit();
                        }
                    })
                ).then(
                    (value) => {
                        fraction = 1;
                        emit();
                        return value;
                    },
                    (error) => {
                        fraction = 1;
                        emit();
                        throw error;
                    }
                );
            }
            return promise;
        },
        subscribe(listener: (fraction: number) => void) {
            listeners.add(listener);
            listener(fraction);
            return () => listeners.delete(listener);
        },
        get fraction() {
            return fraction;
        },
        get started() {
            return promise !== null;
        },
    };
}

export const formatPercent = (fraction: number) => `${Math.round(clamp(fraction) * 100)} %`;

// Reassuring text, escalating when a load drags on.
export function slowHint(seconds: number) {
    if (seconds > 25)
        return 'Le chargement est long. Vérifiez votre connexion : le jeu démarrera avec les décors de secours.';
    if (seconds > 8) return 'Les images du décor sont lourdes, encore un instant…';
    return '';
}
