export const SETTINGS_KEY = 'journey-next:prototype-settings:v1';

export type BindingAction = 'left' | 'right' | 'up' | 'down' | 'jump' | 'attack' | 'run';
export type Bindings = Record<BindingAction, string>;
export type VolumeChannel = 'master' | 'music' | 'effects' | 'ambient';
export type FlagName = 'reducedMotion' | 'highContrast' | 'guides' | 'mouseAttack';
export interface Settings {
    master: number;
    music: number;
    effects: number;
    ambient: number;
    reducedMotion: boolean;
    highContrast: boolean;
    guides: boolean;
    mouseAttack: boolean;
    bindings: Bindings;
}

export const DEFAULT_BINDINGS: Readonly<Bindings> = Object.freeze({
    left: 'KeyQ',
    right: 'KeyD',
    up: 'KeyZ',
    down: 'KeyS',
    jump: 'Space',
    attack: 'KeyF',
    run: 'ShiftLeft',
});
export const BINDING_LABELS = Object.freeze({
    left: 'Aller à gauche',
    right: 'Aller à droite',
    up: 'Monter / saut',
    down: 'Bas / attaque plongeante',
    jump: 'Sauter / maintenir pour planer',
    attack: 'Frapper',
    run: 'Courir',
});
export const CONTROL_PRESETS = Object.freeze({
    zqsd: DEFAULT_BINDINGS,
    wasd: Object.freeze({ ...DEFAULT_BINDINGS, left: 'KeyA', up: 'KeyW' }),
    arrows: Object.freeze({
        ...DEFAULT_BINDINGS,
        left: 'ArrowLeft',
        right: 'ArrowRight',
        up: 'ArrowUp',
        down: 'ArrowDown',
    }),
});

export function isBindingKey(code: unknown): code is string {
    return (
        typeof code === 'string' &&
        /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Space|ShiftLeft|ControlLeft|AltLeft|Enter|Numpad[0-9])$/.test(
            code
        )
    );
}

export function keyLabel(code: string) {
    const labels: Record<string, string> = {
        Space: 'Espace',
        ShiftLeft: 'Maj',
        ControlLeft: 'Ctrl',
        AltLeft: 'Alt',
        Enter: 'Entrée',
        ArrowLeft: '←',
        ArrowRight: '→',
        ArrowUp: '↑',
        ArrowDown: '↓',
    };
    return labels[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Pavé ');
}

export function normalizeBindings(value: unknown): Bindings {
    const candidate: Bindings = { ...DEFAULT_BINDINGS };
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const saved = value as Record<string, unknown>;
        for (const action of Object.keys(candidate) as BindingAction[]) {
            const code = saved[action];
            if (isBindingKey(code)) candidate[action] = code;
        }
    }
    // Reject corrupt/conflicting saved bindings as a set; never silently leave
    // an action unreachable. Interactive edits report the conflict beforehand.
    return new Set(Object.values(candidate)).size === Object.keys(candidate).length
        ? candidate
        : { ...DEFAULT_BINDINGS };
}

export function bindingConflict(bindings: Bindings, action: string, code: string) {
    return (
        (Object.keys(DEFAULT_BINDINGS) as BindingAction[]).find((name) => name !== action && bindings[name] === code) ??
        null
    );
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
    master: 70,
    music: 65,
    effects: 40,
    ambient: 20,
    reducedMotion: false,
    highContrast: false,
    guides: false,
    mouseAttack: true,
    bindings: DEFAULT_BINDINGS,
});

export function normalizeSettings(value: unknown, preferReducedMotion: boolean = false): Settings {
    const source: Record<string, unknown> =
        value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const result: Settings = {
        ...DEFAULT_SETTINGS,
        reducedMotion: preferReducedMotion,
        bindings: normalizeBindings(source['bindings']),
    };
    for (const channel of ['master', 'music', 'effects', 'ambient'] as VolumeChannel[]) {
        const level = source[channel];
        if (typeof level === 'number' && Number.isFinite(level)) {
            result[channel] = Math.round(Math.min(100, Math.max(0, level)));
        }
    }
    for (const name of ['reducedMotion', 'highContrast', 'guides', 'mouseAttack'] as FlagName[]) {
        const flag = source[name];
        if (typeof flag === 'boolean') result[name] = flag;
    }
    return result;
}

export function loadSettings(
    storage: Pick<Storage, 'getItem'> | null | undefined,
    preferReducedMotion: boolean = false
) {
    try {
        return normalizeSettings(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'), preferReducedMotion);
    } catch {
        return normalizeSettings(null, preferReducedMotion);
    }
}

export function saveSettings(value: unknown, storage: Pick<Storage, 'setItem'> | null | undefined) {
    const normalized = normalizeSettings(value);
    try {
        storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized));
    } catch {
        /* Private browsing: a usable in-memory atelier is sufficient. */
    }
    return normalized;
}
