// @ts-check
export const SETTINGS_KEY = 'journey-next:prototype-settings:v1';

export const DEFAULT_BINDINGS = Object.freeze({ left: 'KeyQ', right: 'KeyD', up: 'KeyZ', down: 'KeyS', jump: 'Space', attack: 'KeyF', run: 'ShiftLeft' });
export const BINDING_LABELS = Object.freeze({ left: 'Aller à gauche', right: 'Aller à droite', up: 'Monter / saut', down: 'Bas / attaque plongeante', jump: 'Sauter / maintenir pour planer', attack: 'Frapper', run: 'Courir' });
export const CONTROL_PRESETS = Object.freeze({
    zqsd: DEFAULT_BINDINGS,
    wasd: Object.freeze({ ...DEFAULT_BINDINGS, left: 'KeyA', up: 'KeyW' }),
    arrows: Object.freeze({ ...DEFAULT_BINDINGS, left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' })
});

export function isBindingKey(code) {
    return typeof code === 'string' && /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Space|ShiftLeft|ControlLeft|AltLeft|Enter|Numpad[0-9])$/.test(code);
}

export function keyLabel(code) {
    const labels = { Space: 'Espace', ShiftLeft: 'Maj', ControlLeft: 'Ctrl', AltLeft: 'Alt', Enter: 'Entrée', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
    return labels[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Pavé ');
}

export function normalizeBindings(value) {
    const candidate = { ...DEFAULT_BINDINGS };
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const action of Object.keys(candidate)) if (isBindingKey(value[action])) candidate[action] = value[action];
    }
    // Reject corrupt/conflicting saved bindings as a set; never silently leave
    // an action unreachable. Interactive edits report the conflict beforehand.
    return new Set(Object.values(candidate)).size === Object.keys(candidate).length ? candidate : { ...DEFAULT_BINDINGS };
}

export function bindingConflict(bindings, action, code) {
    return Object.keys(DEFAULT_BINDINGS).find(name => name !== action && bindings[name] === code) ?? null;
}

export const DEFAULT_SETTINGS = Object.freeze({
    master: 70, music: 65, effects: 40, ambient: 20,
    reducedMotion: false, highContrast: false, guides: false,
    mouseAttack: true, bindings: DEFAULT_BINDINGS
});

export function normalizeSettings(value, preferReducedMotion = false) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const result = { ...DEFAULT_SETTINGS, reducedMotion: preferReducedMotion, bindings: normalizeBindings(source.bindings) };
    for (const channel of ['master', 'music', 'effects', 'ambient']) {
        if (typeof source[channel] === 'number' && Number.isFinite(source[channel])) {
            result[channel] = Math.round(Math.min(100, Math.max(0, source[channel])));
        }
    }
    for (const name of ['reducedMotion', 'highContrast', 'guides', 'mouseAttack']) {
        if (typeof source[name] === 'boolean') result[name] = source[name];
    }
    return result;
}

export function loadSettings(storage, preferReducedMotion = false) {
    try {
        return normalizeSettings(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'), preferReducedMotion);
    } catch {
        return normalizeSettings(null, preferReducedMotion);
    }
}

export function saveSettings(value, storage) {
    const normalized = normalizeSettings(value);
    try { storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized)); }
    catch { /* Private browsing: a usable in-memory atelier is sufficient. */ }
    return normalized;
}
