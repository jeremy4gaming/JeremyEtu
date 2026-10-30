// @ts-check
// Player settings store (`journey-settings-v1`), read and written in JS only.
// Replaces the four `journey-volume-*` keys that Journey.razor used to read one
// interop call at a time (up to 8 round trips before the scene loaded). Legacy
// keys are migrated once and left in place, read-only, for one release (R11).
// The storage functions are pure apart from the injected `storage`, so they are
// unit-tested in Node (tests/journey-settings.test.mjs).
import { setSound, setVolume } from './Audio.js';
import { GRAPHICS_MODES } from '../RenderQuality.js';
import { setJumpHint } from './HudView.js';

/** @typedef {'master' | 'music' | 'sfx' | 'ambient'} VolumeChannel */
/** @typedef {'right' | 'left' | 'hidden'} TouchButtonMode */
/** @typedef {'system' | 'on' | 'off'} ReducedMotionMode */
/** @typedef {'libre' | 'zen' | 'voyage'} RunMode */
/** @typedef {'standard' | 'high'} HudContrast */
/** @typedef {'standard' | 'colorblind'} Palette */
/** @typedef {'hold' | 'toggle'} JumpMode */
/** @typedef {'s' | 'm' | 'l'} SubtitleSize */
/** @typedef {'auto' | 'full' | 'reduced'} GraphicsMode */
/**
 * @typedef {object} Settings
 * @property {number} version
 * @property {boolean} sound
 * @property {Record<VolumeChannel, number>} volumes
 * @property {TouchButtonMode} touchButton
 * @property {ReducedMotionMode} reducedMotion
 * @property {RunMode} lastMode
 * @property {string | null} lastLevel
 * @property {string | null} lastChapter
 * @property {boolean} premiseSeen
 * @property {100 | 125 | 150} textSize
 * @property {HudContrast} hudContrast
 * @property {Palette} palette
 * @property {JumpMode} jumpMode
 * @property {SubtitleSize} subtitleSize
 * @property {GraphicsMode} graphics
 */
/**
 * @typedef {object} SettingsRuntime Slice of the runtime state touched by applySettings.
 * @property {Settings | null} [settings]
 * @property {boolean} sound
 * @property {{ root?: HTMLElement | null, refs?: { touch?: Element | null, controls?: HTMLElement | null } | null } | null} [hud]
 * @property {string | null} inputOwner
 * @property {boolean} pressed
 * @property {number} charge
 * @property {{ button?: HTMLElement | null } | null} [touchInput]
 */
/** @typedef {Pick<Storage, 'getItem' | 'setItem'>} SettingsStorage */

export const SETTINGS_KEY = 'journey-settings-v1';
export const SETTINGS_VERSION = 1;
/** @type {readonly VolumeChannel[]} */
export const VOLUME_CHANNELS = Object.freeze(['master', 'music', 'sfx', 'ambient']);
/** @type {readonly TouchButtonMode[]} */
export const TOUCH_BUTTON_MODES = Object.freeze(['right', 'left', 'hidden']);
// « Réduire les animations » (presentation.md §3.3): 'system' follows
// prefers-reduced-motion; 'on'/'off' override it. Read by Camera.js (title drift,
// results lift) and by Journey.css through Razor's `data-motion` attribute.
/** @type {readonly ReducedMotionMode[]} */
export const REDUCED_MOTION_MODES = Object.freeze(['system', 'on', 'off']);
// Last menu choice, so the title's hold-to-start continues where the player left
// off (R2b: Voyage is selectable; `lastChapter` is the last chapter picked and
// `premiseSeen` hides the story premise once it has been read or skipped).
/** @type {readonly RunMode[]} */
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
/** @type {readonly (100 | 125 | 150)[]} */
export const TEXT_SIZES = Object.freeze([100, 125, 150]);
/** @type {readonly HudContrast[]} */
export const HUD_CONTRASTS = Object.freeze(['standard', 'high']);
/** @type {readonly Palette[]} */
export const PALETTES = Object.freeze(['standard', 'colorblind']);
/** @type {readonly JumpMode[]} */
export const JUMP_MODES = Object.freeze(['hold', 'toggle']);
/** @type {readonly SubtitleSize[]} */
export const SUBTITLE_SIZES = Object.freeze(['s', 'm', 'l']);
// « Effets » (PerformanceAgent, RenderQuality.js): 'auto' | 'full' | 'reduced'.
// Render.js reads state.settings.graphics every frame (resolveEffectsTier).
export { GRAPHICS_MODES };
/** @param {VolumeChannel} channel */
const LEGACY_VOLUME_KEY = channel => `journey-volume-${channel}`;

// Volumes are integers 0..100 (UI units); the audio graph receives value / 100.
/** @returns {Settings} */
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

/**
 * @param {unknown} value
 * @param {number | null} fallback
 */
function clampVolume(value, fallback) {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? Math.round(Math.max(0, Math.min(100, number))) : fallback;
}

/**
 * @template T
 * @param {readonly T[]} list
 * @param {unknown} value
 * @param {T} fallback
 * @returns {T}
 */
function pick(list, value, fallback) {
    return /** @type {readonly unknown[]} */ (list).includes(value) ? /** @type {T} */ (value) : fallback;
}

/** @param {unknown} value */
function asRecord(value) {
    return value && typeof value === 'object' ? /** @type {Record<string, unknown>} */ (value) : {};
}

// Accepts anything (corrupt JSON, older shapes) and returns a complete, valid object.
/**
 * @param {unknown} raw
 * @returns {Settings}
 */
export function normalizeSettings(raw) {
    const defaults = defaultSettings();
    const source = asRecord(raw);
    const volumes = asRecord(source.volumes);
    const settings = defaults;
    settings.sound = typeof source.sound === 'boolean' ? source.sound : defaults.sound;
    for (const channel of VOLUME_CHANNELS) {
        settings.volumes[channel] = /** @type {number} */ (clampVolume(volumes[channel], defaults.volumes[channel]));
    }
    settings.touchButton = pick(TOUCH_BUTTON_MODES, source.touchButton, defaults.touchButton);
    settings.reducedMotion = pick(REDUCED_MOTION_MODES, source.reducedMotion, defaults.reducedMotion);
    settings.lastMode = pick(RUN_MODES, source.lastMode, defaults.lastMode);
    settings.lastLevel = typeof source.lastLevel === 'string' && /^[\w-]{1,64}$/.test(source.lastLevel) ? source.lastLevel : null;
    settings.lastChapter = typeof source.lastChapter === 'string' && /^[\w-]{1,32}$/.test(source.lastChapter) ? source.lastChapter : null;
    settings.premiseSeen = source.premiseSeen === true;
    const textSize = typeof source.textSize === 'string' ? Number(source.textSize) : source.textSize;
    settings.textSize = pick(TEXT_SIZES, textSize, defaults.textSize);
    settings.hudContrast = pick(HUD_CONTRASTS, source.hudContrast, defaults.hudContrast);
    settings.palette = pick(PALETTES, source.palette, defaults.palette);
    settings.jumpMode = pick(JUMP_MODES, source.jumpMode, defaults.jumpMode);
    settings.subtitleSize = pick(SUBTITLE_SIZES, source.subtitleSize, defaults.subtitleSize);
    settings.graphics = pick(/** @type {readonly GraphicsMode[]} */ (GRAPHICS_MODES), source.graphics, defaults.graphics);
    return settings;
}

// Shallow merge with a one-level merge of `volumes`; the result is normalized.
/**
 * @param {unknown} current
 * @param {Record<string, unknown> | null | undefined} [partial]
 * @returns {Settings}
 */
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
/**
 * @param {SettingsStorage | null} [storage]
 * @returns {Settings}
 */
export function loadSettings(storage = defaultStorage()) {
    if (!storage) return defaultSettings();
    /** @type {string | null} */
    let stored;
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

/**
 * @param {unknown} settings
 * @param {SettingsStorage | null} [storage]
 * @returns {Settings}
 */
export function saveSettings(settings, storage = defaultStorage()) {
    const normalized = normalizeSettings(settings);
    try { storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized)); } catch { /* Storage can be disabled. */ }
    return normalized;
}

// Merge + persist; returns the stored settings (what Razor renders).
/**
 * @param {Record<string, unknown> | null | undefined} partial
 * @param {SettingsStorage | null} [storage]
 * @returns {Settings}
 */
export function updateSettings(partial, storage = defaultStorage()) {
    return saveSettings(mergeSettings(loadSettings(storage), partial), storage);
}

// Effective reduced-motion flag: explicit setting, else the OS preference. The
// MediaQueryList is created once (Camera.js reads this every rendered frame).
/** @type {MediaQueryList | null | undefined} */
let motionQuery;
/**
 * @param {{ reducedMotion?: string } | null | undefined} settings
 * @param {{ matches?: boolean } | null} [query]
 */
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
/**
 * @param {SettingsRuntime} state
 * @param {unknown} settings
 * @returns {Settings}
 */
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
/** @param {JumpMode} mode */
export function jumpButtonLabel(mode) {
    return mode === 'toggle'
        ? 'Sauter : toucher pour plonger dans les descentes, toucher encore pour sauter au sommet ; en l\'air, toucher pour tourner, toucher encore pour arrêter'
        : 'Sauter : maintenir pour plonger dans les descentes, relâcher au sommet pour s\'envoler, maintenir en l\'air pour tourner';
}
