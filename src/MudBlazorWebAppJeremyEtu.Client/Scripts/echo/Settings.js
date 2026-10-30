// @ts-check
export const SETTINGS_KEY = 'journey-next:prototype-settings:v1';

/**
 * @typedef {'left' | 'right' | 'up' | 'down' | 'jump' | 'attack' | 'run'} BindingAction
 * @typedef {Record<BindingAction, string>} Bindings
 * @typedef {'master' | 'music' | 'effects' | 'ambient'} VolumeChannel
 * @typedef {'reducedMotion' | 'highContrast' | 'guides' | 'mouseAttack'} FlagName
 * @typedef {{ master: number, music: number, effects: number, ambient: number, reducedMotion: boolean, highContrast: boolean, guides: boolean, mouseAttack: boolean, bindings: Bindings }} Settings
 */

/** @type {Readonly<Bindings>} */
export const DEFAULT_BINDINGS = Object.freeze({ left: 'KeyQ', right: 'KeyD', up: 'KeyZ', down: 'KeyS', jump: 'Space', attack: 'KeyF', run: 'ShiftLeft' });
export const BINDING_LABELS = Object.freeze({ left: 'Aller à gauche', right: 'Aller à droite', up: 'Monter / saut', down: 'Bas / attaque plongeante', jump: 'Sauter / maintenir pour planer', attack: 'Frapper', run: 'Courir' });
export const CONTROL_PRESETS = Object.freeze({
    zqsd: DEFAULT_BINDINGS,
    wasd: Object.freeze({ ...DEFAULT_BINDINGS, left: 'KeyA', up: 'KeyW' }),
    arrows: Object.freeze({ ...DEFAULT_BINDINGS, left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' })
});

/** @param {unknown} code @returns {code is string} */
export function isBindingKey(code) {
    return typeof code === 'string' && /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Space|ShiftLeft|ControlLeft|AltLeft|Enter|Numpad[0-9])$/.test(code);
}

/** @param {string} code */
export function keyLabel(code) {
    /** @type {Record<string, string>} */
    const labels = { Space: 'Espace', ShiftLeft: 'Maj', ControlLeft: 'Ctrl', AltLeft: 'Alt', Enter: 'Entrée', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
    return labels[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Pavé ');
}

/** @param {unknown} value @returns {Bindings} */
export function normalizeBindings(value) {
    /** @type {Bindings} */
    const candidate = { ...DEFAULT_BINDINGS };
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const saved = /** @type {Record<string, unknown>} */ (value);
        for (const action of /** @type {BindingAction[]} */ (Object.keys(candidate))) {
            const code = saved[action];
            if (isBindingKey(code)) candidate[action] = code;
        }
    }
    // Reject corrupt/conflicting saved bindings as a set; never silently leave
    // an action unreachable. Interactive edits report the conflict beforehand.
    return new Set(Object.values(candidate)).size === Object.keys(candidate).length ? candidate : { ...DEFAULT_BINDINGS };
}

/**
 * @param {Bindings} bindings
 * @param {string} action
 * @param {string} code
 */
export function bindingConflict(bindings, action, code) {
    return /** @type {BindingAction[]} */ (Object.keys(DEFAULT_BINDINGS)).find(name => name !== action && bindings[name] === code) ?? null;
}

/** @type {Readonly<Settings>} */
export const DEFAULT_SETTINGS = Object.freeze({
    master: 70, music: 65, effects: 40, ambient: 20,
    reducedMotion: false, highContrast: false, guides: false,
    mouseAttack: true, bindings: DEFAULT_BINDINGS
});

/**
 * @param {unknown} value
 * @param {boolean} [preferReducedMotion]
 * @returns {Settings}
 */
export function normalizeSettings(value, preferReducedMotion = false) {
    /** @type {Record<string, unknown>} */
    const source = value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {};
    const result = { ...DEFAULT_SETTINGS, reducedMotion: preferReducedMotion, bindings: normalizeBindings(source.bindings) };
    for (const channel of /** @type {VolumeChannel[]} */ (['master', 'music', 'effects', 'ambient'])) {
        if (typeof source[channel] === 'number' && Number.isFinite(source[channel])) {
            result[channel] = Math.round(Math.min(100, Math.max(0, source[channel])));
        }
    }
    for (const name of /** @type {FlagName[]} */ (['reducedMotion', 'highContrast', 'guides', 'mouseAttack'])) {
        if (typeof source[name] === 'boolean') result[name] = source[name];
    }
    return result;
}

/**
 * @param {Pick<Storage, 'getItem'> | null | undefined} storage
 * @param {boolean} [preferReducedMotion]
 */
export function loadSettings(storage, preferReducedMotion = false) {
    try {
        return normalizeSettings(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'), preferReducedMotion);
    } catch {
        return normalizeSettings(null, preferReducedMotion);
    }
}

/**
 * @param {unknown} value
 * @param {Pick<Storage, 'setItem'> | null | undefined} storage
 */
export function saveSettings(value, storage) {
    const normalized = normalizeSettings(value);
    try { storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized)); }
    catch { /* Private browsing: a usable in-memory atelier is sufficient. */ }
    return normalized;
}
