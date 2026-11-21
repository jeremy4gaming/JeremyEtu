// Cycle météo du Bois des Sources (logique pure, sans Three.js, testée sous Node) : beau temps → le ciel se couvre →
// averse → éclaircie → beau temps, avec des transitions douces. L'humidité des surfaces monte pendant l'averse et
// sèche lentement après (plus vite au soleil) ; les flaques se forment plus lentement encore et durent plus longtemps.
// Le mode se choisit dans les options : automatique, toujours beau, pluie. Au départ du niveau : beau temps.
// L'état courant est exposé dans `weather` (lu par le rendu, WeatherView.ts, et par le son : `weather.rain`,
// `weather.wetness`). La pluie est purement visuelle et sonore : la simulation du jeu n'en dépend pas.

export type WeatherMode = 'auto' | 'clear' | 'rain';

export interface WeatherState {
    /** Ciel couvert (0 : beau, 1 : gris), lumière du soleil et brume en dépendent. */
    overcast: number;
    /** Intensité de la pluie (0 à 1). */
    rain: number;
    /** Humidité des surfaces (0 : sec, 1 : trempé). */
    wetness: number;
    /** Étendue des flaques (0 à 1). */
    puddles: number;
}

/**
 * État partagé, mis à jour à chaque image par le rendu (WeatherView.ts) ; à lire, pas à écrire. `lightning` compte les
 * éclairs visibles (le son fait suivre chacun de son tonnerre, retardé selon `lightningDistance`, en mètres).
 */
export const weather: WeatherState & { mode: WeatherMode; lightning: number; lightningDistance: number } = {
    mode: 'auto',
    overcast: 0,
    rain: 0,
    wetness: 0,
    puddles: 0,
    lightning: 0,
    lightningDistance: 1500,
};

/** Prochain éclair (secondes) et sa distance (mètres) pendant une forte averse ; `random` dans [0, 1[. */
export function nextLightning(random: () => number): { wait: number; distance: number } {
    return { wait: 14 + random() * 30, distance: 500 + random() * 2500 };
}

/** Éclat d'un éclair `age` secondes après lui (0 à 1) : deux battements rapides puis l'extinction. */
export function flashAt(age: number): number {
    if (age < 0 || age > 0.6) return 0;
    const first = Math.exp(-age * 30);
    const second = age > 0.14 ? Math.exp(-(age - 0.14) * 14) * 0.8 : 0;
    return Math.min(1, first + second);
}

type Phase = 'clear' | 'gathering' | 'shower' | 'clearing';

/** Durées des phases du mode automatique (secondes) : [minimum, maximum]. */
export const PHASES: Record<Phase, readonly [number, number]> = {
    clear: [110, 170],
    gathering: [22, 28],
    shower: [70, 110],
    clearing: [28, 34],
};
/** Premier beau temps, plus court : l'averse arrive pendant une partie (3 à 5 minutes). */
export const FIRST_CLEAR = 75;

/** Cibles (ciel couvert, pluie) de chaque phase. */
const TARGET: Record<Phase, readonly [number, number]> = {
    clear: [0, 0],
    gathering: [1, 0],
    shower: [1, 1],
    clearing: [0, 0],
};

/** Vitesses des transitions (part de l'écart comblée par seconde). */
const RATE = { overcast: 0.09, rainUp: 0.16, rainDown: 0.22 };

export interface WeatherCycle {
    readonly state: WeatherState;
    readonly mode: WeatherMode;
    readonly phase: Phase;
    setMode(mode: WeatherMode): void;
    update(dt: number): WeatherState;
}

/** Générateur pseudo-aléatoire déterministe (durées des phases). */
function seeded(seed: number) {
    let k = seed >>> 0 || 1;
    return () => {
        k = (k * 1664525 + 1013904223) >>> 0;
        return k / 4294967296;
    };
}

const approach = (value: number, target: number, rate: number, dt: number) =>
    target + (value - target) * Math.exp(-rate * dt);

/** Crée le cycle : en mode automatique, il commence par du beau temps. */
export function createWeatherCycle(mode: WeatherMode = 'auto', seed = 7): WeatherCycle {
    const random = seeded(seed);
    const state: WeatherState = { overcast: 0, rain: 0, wetness: 0, puddles: 0 };
    let current: WeatherMode = mode;
    let phase: Phase = 'clear';
    let left = FIRST_CLEAR;
    const next: Record<Phase, Phase> = {
        clear: 'gathering',
        gathering: 'shower',
        shower: 'clearing',
        clearing: 'clear',
    };
    const duration = (p: Phase) => PHASES[p][0] + (PHASES[p][1] - PHASES[p][0]) * random();
    // Mode imposé dès le départ : l'état y est tout de suite (pas d'attente au lancement).
    if (mode === 'rain') Object.assign(state, { overcast: 1, rain: 1, wetness: 0.8, puddles: 0.7 });
    const targets = (): readonly [number, number] =>
        current === 'clear' ? [0, 0] : current === 'rain' ? [1, 1] : TARGET[phase];
    return {
        state,
        get mode() {
            return current;
        },
        get phase() {
            return phase;
        },
        setMode(m) {
            if (m === current) return;
            current = m;
            if (m === 'auto') {
                // Reprend le cycle là où le ciel en est.
                phase = state.rain > 0.3 ? 'shower' : state.overcast > 0.5 ? 'gathering' : 'clear';
                left = duration(phase);
            }
        },
        update(dt) {
            const step = Math.max(0, Math.min(dt, 1));
            if (current === 'auto') {
                left -= step;
                if (left <= 0) {
                    phase = next[phase];
                    left = duration(phase);
                }
            }
            const [overcast, rain] = targets();
            state.overcast = approach(state.overcast, overcast, RATE.overcast, step);
            // La pluie attend que le ciel soit déjà bien couvert ; elle cesse avant qu'il ne s'éclaircisse.
            const rainGoal = rain * Math.min(1, Math.max(0, (state.overcast - 0.55) / 0.35));
            state.rain = approach(state.rain, rainGoal, rainGoal > state.rain ? RATE.rainUp : RATE.rainDown, step);
            if (state.rain < 1e-3 && rainGoal === 0) state.rain = 0;
            // Humidité : monte avec la pluie (trempé en ~30 s d'averse), sèche en quelques minutes (plus vite au soleil).
            const dry = (1 - state.rain) * (0.006 + 0.012 * (1 - state.overcast));
            state.wetness = clamp01(
                state.wetness + (state.rain * (1 - state.wetness) * 0.08 - state.wetness * dry) * step
            );
            state.puddles = clamp01(
                state.puddles + (state.rain * (1 - state.puddles) * 0.03 - state.puddles * dry * 0.6) * step
            );
            return state;
        },
    };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
