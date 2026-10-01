// Player settings store (`journey-settings-v1`), read and written in JS only.
// Replaces the four `journey-volume-*` keys that Journey.razor used to read one
// interop call at a time (up to 8 round trips before the scene loaded). Legacy
// keys are migrated once and left in place, read-only, for one release (R11).
// The storage functions are pure apart from the injected `storage`, so they are
// unit-tested in Node (tests/journey-settings.test.mjs).
import { setSound, setVolume } from './Audio.js?v=60376ffa';
import { GRAPHICS_MODES } from '../RenderQuality.js?v=5f9b35e5';
import { setJumpHint } from './HudView.js?v=48f44910';

export const SETTINGS_KEY = 'journey-settings-v1';
export const SETTINGS_VERSION = 1;
export const VOLUME_CHANNELS = Object.freeze(['master', 'music', 'sfx', 'ambient']);
export const TOUCH_BUTTON_MODES = Object.freeze(['right', 'left', 'hidden']);
// « Réduire les animations » (presentation.md §3.3): 'system' follows
// prefers-reduced-motion; 'on'/'off' override it. Read by Camera.js (title drift,
// results lift) and by Journey.css through Razor's `data-motion` attribute.
export const REDUCED_MOTION_MODES = Object.freeze(['system', 'on', 'off']);
// Last menu choice, so the title's hold-to-start continues where the player left
// off (R2b: Voyage is selectable; `lastChapter` is the last chapter picked and
// `premiseSeen` hides the story premise once it has been read or skipped).
export const RUN_MODES = Object.freeze(['libre', 'zen', 'voyage']);
// Accessibility (presentation.md §4.9, R4). CSS-only keys are rendered by Razor
// as data attributes on `.journey` (data-text / data-contrast / data-palette /
// data-subs / data-jump); `jumpMode` is also read live by Input.js.
//  - textSize: UI + HUD text scale in % (--hz-ts);
//  - hudContrast: 'high' puts every HUD zone on a strong plate with a paper border;
//  - palette: 'colorblind' swaps the semantic accents (ok / risk / new) for
//    Okabe–Ito-derived colours; meaning is still paired with a shape or a word;
//  - jumpMode: 'toggle' = press to start the charge, press again to jump (and in
//    the air: press to turn, press again to stop); cancels never launch;
//  - subtitleSize: story captions, chapter cards and memory cues.
export const TEXT_SIZES = Object.freeze([100, 125, 150]);
export const HUD_CONTRASTS = Object.freeze(['standard', 'high']);
export const PALETTES = Object.freeze(['standard', 'colorblind']);
export const JUMP_MODES = Object.freeze(['hold', 'toggle']);
export const SUBTITLE_SIZES = Object.freeze(['s', 'm', 'l']);
// « Effets » (PerformanceAgent, RenderQuality.js): 'auto' | 'full' | 'reduced'.
// Render.js reads state.settings.graphics every frame (resolveEffectsTier).
export { GRAPHICS_MODES };
const LEGACY_VOLUME_KEY = channel => `journey-volume-${channel}`;

// Volumes are integers 0..100 (UI units); the audio graph receives value / 100.
export function defaultSettings() {
    return {
        version: SETTINGS_VERSION,
        sound: true,
        volumes: { master: 100, music: 100, sfx: 100, ambient: 35 },
        touchButton: 'right',
        reducedMotion: 'system',
        lastMode: 'libre',
        lastLevel: null,
        lastChapter: null,
        premiseSeen: false,
        textSize: 100,
        hudContrast: 'standard',
        palette: 'standard',
        jumpMode: 'hold',
        subtitleSize: 'm',
        graphics: 'auto'
    };
}

function clampVolume(value, fallback) {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return Number.isFinite(number) ? Math.round(Math.max(0, Math.min(100, number))) : fallback;
}

// Accepts anything (corrupt JSON, older shapes) and returns a complete, valid object.
export function normalizeSettings(raw) {
    const defaults = defaultSettings();
    const source = raw && typeof raw === 'object' ? raw : {};
    const volumes = source.volumes && typeof source.volumes === 'object' ? source.volumes : {};
    const settings = defaults;
    settings.sound = typeof source.sound === 'boolean' ? source.sound : defaults.sound;
    for (const channel of VOLUME_CHANNELS) {
        settings.volumes[channel] = clampVolume(volumes[channel], defaults.volumes[channel]);
    }
    settings.touchButton = TOUCH_BUTTON_MODES.includes(source.touchButton) ? source.touchButton : defaults.touchButton;
    settings.reducedMotion = REDUCED_MOTION_MODES.includes(source.reducedMotion) ? source.reducedMotion : defaults.reducedMotion;
    settings.lastMode = RUN_MODES.includes(source.lastMode) ? source.lastMode : defaults.lastMode;
    settings.lastLevel = typeof source.lastLevel === 'string' && /^[\w-]{1,64}$/.test(source.lastLevel) ? source.lastLevel : null;
    settings.lastChapter = typeof source.lastChapter === 'string' && /^[\w-]{1,32}$/.test(source.lastChapter) ? source.lastChapter : null;
    settings.premiseSeen = source.premiseSeen === true;
    const textSize = typeof source.textSize === 'string' ? Number(source.textSize) : source.textSize;
    settings.textSize = TEXT_SIZES.includes(textSize) ? textSize : defaults.textSize;
    settings.hudContrast = HUD_CONTRASTS.includes(source.hudContrast) ? source.hudContrast : defaults.hudContrast;
    settings.palette = PALETTES.includes(source.palette) ? source.palette : defaults.palette;
    settings.jumpMode = JUMP_MODES.includes(source.jumpMode) ? source.jumpMode : defaults.jumpMode;
    settings.subtitleSize = SUBTITLE_SIZES.includes(source.subtitleSize) ? source.subtitleSize : defaults.subtitleSize;
    settings.graphics = GRAPHICS_MODES.includes(source.graphics) ? source.graphics : defaults.graphics;
    return settings;
}

// Shallow merge with a one-level merge of `volumes`; the result is normalized.
export function mergeSettings(current, partial) {
    const base = normalizeSettings(current);
    if (!partial || typeof partial !== 'object') return base;
    return normalizeSettings({
        ...base,
        ...partial,
        volumes: { ...base.volumes, ...(partial.volumes && typeof partial.volumes === 'object' ? partial.volumes : {}) }
    });
}

function defaultStorage() {
    try { return globalThis.localStorage ?? null; } catch { return null; }
}

// Reads the v1 key; if absent, migrates the legacy per-channel keys once.
// Never throws: disabled or full storage yields defaults.
export function loadSettings(storage = defaultStorage()) {
    if (!storage) return defaultSettings();
    let stored = null;
    try { stored = storage.getItem(SETTINGS_KEY); } catch { return defaultSettings(); }
    if (stored !== null) {
        try { return normalizeSettings(JSON.parse(stored)); } catch { return defaultSettings(); }
    }
    const migrated = defaultSettings();
    let found = false;
    for (const channel of VOLUME_CHANNELS) {
        let legacy = null;
        try { legacy = storage.getItem(LEGACY_VOLUME_KEY(channel)); } catch { /* ignored */ }
        if (legacy === null) continue;
        const value = clampVolume(legacy, null);
        if (value === null) continue;
        migrated.volumes[channel] = value;
        found = true;
    }
    if (found) saveSettings(migrated, storage);
    return migrated;
}

export function saveSettings(settings, storage = defaultStorage()) {
    const normalized = normalizeSettings(settings);
    try { storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized)); } catch { /* Storage can be disabled. */ }
    return normalized;
}

// Merge + persist; returns the stored settings (what Razor renders).
export function updateSettings(partial, storage = defaultStorage()) {
    return saveSettings(mergeSettings(loadSettings(storage), partial), storage);
}

// Effective reduced-motion flag: explicit setting, else the OS preference. The
// MediaQueryList is created once (Camera.js reads this every rendered frame).
let motionQuery;
export function prefersReducedMotion(settings, query) {
    const mode = settings?.reducedMotion ?? 'system';
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    if (query !== undefined) return query?.matches === true;
    if (motionQuery === undefined) {
        try { motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null; } catch { motionQuery = null; }
    }
    return motionQuery?.matches === true;
}

// Applies settings to the runtime: audio gains through Audio.js (works before
// the AudioContext exists: initAudio reads state.volumes/state.sound) and
// presentation keys through the HUD root dataset (CSS only, no Razor render).
export function applySettings(state, settings) {
    const normalized = normalizeSettings(settings);
    const previousJump = state.settings?.jumpMode;
    state.settings = normalized;
    setSound(state, normalized.sound);
    for (const channel of VOLUME_CHANNELS) setVolume(state, channel, normalized.volumes[channel] / 100);
    const root = state.hud?.root;
    if (root) root.dataset.touch = normalized.touchButton;
    // Switching hold ↔ toggle mid-charge drops the charge (never launches).
    if (previousJump !== normalized.jumpMode && state.inputOwner === 'toggle') {
        state.inputOwner = null;
        state.pressed = false;
        state.charge = 0;
        if (state.touchInput?.button?.dataset.pressed) delete state.touchInput.button.dataset.pressed;
    }
    const touch = state.hud?.refs?.touch;
    if (touch) touch.setAttribute('aria-label', jumpButtonLabel(normalized.jumpMode));
    setJumpHint(state.hud?.refs?.controls, normalized.jumpMode);
    return normalized;
}

// Accessible name of the on-screen jump button for the chosen charge mode.
export function jumpButtonLabel(mode) {
    return mode === 'toggle'
        ? 'Sauter : toucher pour plonger dans les descentes, toucher encore pour sauter au sommet ; en l\'air, toucher pour tourner, toucher encore pour arrêter'
        : 'Sauter : maintenir pour plonger dans les descentes, relâcher au sommet pour s\'envoler, maintenir en l\'air pour tourner';
}
