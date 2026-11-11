// Player settings store (`journey-settings-v1`), read and written in JS only.
// Replaces the four `journey-volume-*` keys that Journey.razor used to read one
// interop call at a time (up to 8 round trips before the scene loaded). Legacy
// keys are migrated once and left in place, read-only, for one release (R11).
// The storage functions are pure apart from the injected `storage`, so they are
// unit-tested in Node (tests/journey-settings.test.mjs).
import { setSound, setVolume, type AudioState } from './Audio.ts';
import { GRAPHICS_MODES } from '../RenderQuality.ts';
import { setJumpHint } from './HudView.ts';
import type { InputState } from './Input.ts';

export type VolumeChannel = 'master' | 'music' | 'sfx' | 'ambient';
export type TouchButtonMode = 'right' | 'left' | 'hidden';
export type ReducedMotionMode = 'system' | 'on' | 'off';
export type RunMode = 'libre' | 'zen' | 'voyage';
export type HudContrast = 'standard' | 'high';
export type Palette = 'standard' | 'colorblind';
export type JumpMode = 'hold' | 'toggle';
export type SubtitleSize = 's' | 'm' | 'l';
export type GraphicsMode = 'auto' | 'full' | 'reduced';
export interface Settings {
    version: number;
    sound: boolean;
    volumes: Record<VolumeChannel, number>;
    touchButton: TouchButtonMode;
    reducedMotion: ReducedMotionMode;
    lastMode: RunMode;
    lastLevel: string | null;
    lastChapter: string | null;
    premiseSeen: boolean;
    textSize: 100 | 125 | 150;
    hudContrast: HudContrast;
    palette: Palette;
    jumpMode: JumpMode;
    subtitleSize: SubtitleSize;
    graphics: GraphicsMode;
}
// Runtime state touched by applySettings (audio gains, HUD, input).
export type SettingsRuntime = AudioState & Pick<InputState, 'touchInput'>;
export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const SETTINGS_KEY = 'journey-settings-v1';
const SETTINGS_VERSION = 1;
const VOLUME_CHANNELS: readonly VolumeChannel[] = Object.freeze(['master', 'music', 'sfx', 'ambient']);
const TOUCH_BUTTON_MODES: readonly TouchButtonMode[] = Object.freeze(['right', 'left', 'hidden']);
// « Réduire les animations » (presentation.md §3.3): 'system' follows
// prefers-reduced-motion; 'on'/'off' override it. Read by Camera.js (title drift,
// results lift) and by Journey.css through Razor's `data-motion` attribute.
const REDUCED_MOTION_MODES: readonly ReducedMotionMode[] = Object.freeze(['system', 'on', 'off']);
// Last menu choice, so the title's hold-to-start continues where the player left
// off (R2b: Voyage is selectable; `lastChapter` is the last chapter picked and
// `premiseSeen` hides the story premise once it has been read or skipped).
const RUN_MODES: readonly RunMode[] = Object.freeze(['libre', 'zen', 'voyage']);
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
export const TEXT_SIZES: readonly (100 | 125 | 150)[] = Object.freeze([100, 125, 150]);
const HUD_CONTRASTS: readonly HudContrast[] = Object.freeze(['standard', 'high']);
const PALETTES: readonly Palette[] = Object.freeze(['standard', 'colorblind']);
const JUMP_MODES: readonly JumpMode[] = Object.freeze(['hold', 'toggle']);
const SUBTITLE_SIZES: readonly SubtitleSize[] = Object.freeze(['s', 'm', 'l']);
// « Effets » (PerformanceAgent, RenderQuality.js): 'auto' | 'full' | 'reduced'.
// Render.js reads state.settings.graphics every frame (resolveEffectsTier).
export { GRAPHICS_MODES };
const LEGACY_VOLUME_KEY = (channel: VolumeChannel) => `journey-volume-${channel}`;

// Volumes are integers 0..100 (UI units); the audio graph receives value / 100.
export function defaultSettings(): Settings {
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
        graphics: 'auto',
    };
}

function clampVolume(value: unknown, fallback: number | null) {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number)
        ? Math.round(Math.max(0, Math.min(100, number)))
        : fallback;
}

function pick<T>(list: readonly T[], value: unknown, fallback: T): T {
    return (list as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

function asRecord(value: unknown) {
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

// Accepts anything (corrupt JSON, older shapes) and returns a complete, valid object.
export function normalizeSettings(raw: unknown): Settings {
    const defaults = defaultSettings();
    const source = asRecord(raw);
    const volumes = asRecord(source['volumes']);
    const settings = defaults;
    settings.sound = typeof source['sound'] === 'boolean' ? source['sound'] : defaults.sound;
    for (const channel of VOLUME_CHANNELS) {
        settings.volumes[channel] = clampVolume(volumes[channel], defaults.volumes[channel]) as number;
    }
    settings.touchButton = pick(TOUCH_BUTTON_MODES, source['touchButton'], defaults.touchButton);
    settings.reducedMotion = pick(REDUCED_MOTION_MODES, source['reducedMotion'], defaults.reducedMotion);
    settings.lastMode = pick(RUN_MODES, source['lastMode'], defaults.lastMode);
    settings.lastLevel =
        typeof source['lastLevel'] === 'string' && /^[\w-]{1,64}$/.test(source['lastLevel'])
            ? source['lastLevel']
            : null;
    settings.lastChapter =
        typeof source['lastChapter'] === 'string' && /^[\w-]{1,32}$/.test(source['lastChapter'])
            ? source['lastChapter']
            : null;
    settings.premiseSeen = source['premiseSeen'] === true;
    const textSize = typeof source['textSize'] === 'string' ? Number(source['textSize']) : source['textSize'];
    settings.textSize = pick(TEXT_SIZES, textSize, defaults.textSize);
    settings.hudContrast = pick(HUD_CONTRASTS, source['hudContrast'], defaults.hudContrast);
    settings.palette = pick(PALETTES, source['palette'], defaults.palette);
    settings.jumpMode = pick(JUMP_MODES, source['jumpMode'], defaults.jumpMode);
    settings.subtitleSize = pick(SUBTITLE_SIZES, source['subtitleSize'], defaults.subtitleSize);
    settings.graphics = pick(GRAPHICS_MODES as readonly GraphicsMode[], source['graphics'], defaults.graphics);
    return settings;
}

// Shallow merge with a one-level merge of `volumes`; the result is normalized.
export function mergeSettings(current: unknown, partial?: Record<string, unknown> | null): Settings {
    const base = normalizeSettings(current);
    if (!partial || typeof partial !== 'object') return base;
    return normalizeSettings({
        ...base,
        ...partial,
        volumes: {
            ...base.volumes,
            ...(partial['volumes'] && typeof partial['volumes'] === 'object' ? partial['volumes'] : {}),
        },
    });
}

function defaultStorage() {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

// Reads the v1 key; if absent, migrates the legacy per-channel keys once.
// Never throws: disabled or full storage yields defaults.
export function loadSettings(storage: SettingsStorage | null = defaultStorage()): Settings {
    if (!storage) return defaultSettings();
    let stored: string | null;
    try {
        stored = storage.getItem(SETTINGS_KEY);
    } catch {
        return defaultSettings();
    }
    if (stored !== null) {
        try {
            return normalizeSettings(JSON.parse(stored));
        } catch {
            return defaultSettings();
        }
    }
    const migrated = defaultSettings();
    let found = false;
    for (const channel of VOLUME_CHANNELS) {
        let legacy = null;
        try {
            legacy = storage.getItem(LEGACY_VOLUME_KEY(channel));
        } catch {
            /* ignored */
        }
        if (legacy === null) continue;
        const value = clampVolume(legacy, null);
        if (value === null) continue;
        migrated.volumes[channel] = value;
        found = true;
    }
    if (found) saveSettings(migrated, storage);
    return migrated;
}

export function saveSettings(settings: unknown, storage: SettingsStorage | null = defaultStorage()): Settings {
    const normalized = normalizeSettings(settings);
    try {
        storage?.setItem(SETTINGS_KEY, JSON.stringify(normalized));
    } catch {
        /* Storage can be disabled. */
    }
    return normalized;
}

// Merge + persist; returns the stored settings (what Razor renders).
export function updateSettings(
    partial: Record<string, unknown> | null | undefined,
    storage: SettingsStorage | null = defaultStorage()
): Settings {
    return saveSettings(mergeSettings(loadSettings(storage), partial), storage);
}

// Effective reduced-motion flag: explicit setting, else the OS preference. The
// MediaQueryList is created once (Camera.js reads this every rendered frame).
let motionQuery: MediaQueryList | null | undefined;
export function prefersReducedMotion(
    settings: { reducedMotion?: string } | null | undefined,
    query?: { matches?: boolean } | null
) {
    const mode = settings?.reducedMotion ?? 'system';
    if (mode === 'on') return true;
    if (mode === 'off') return false;
    if (query !== undefined) return query?.matches === true;
    if (motionQuery === undefined) {
        try {
            motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
        } catch {
            motionQuery = null;
        }
    }
    return motionQuery?.matches === true;
}

// Applies settings to the runtime: audio gains through Audio.js (works before
// the AudioContext exists: initAudio reads state.volumes/state.sound) and
// presentation keys through the HUD root dataset (CSS only, no Razor render).
export function applySettings(state: SettingsRuntime, settings: unknown): Settings {
    const normalized = normalizeSettings(settings);
    const previousJump = state.settings?.jumpMode;
    state.settings = normalized;
    setSound(state, normalized.sound);
    for (const channel of VOLUME_CHANNELS) setVolume(state, channel, normalized.volumes[channel] / 100);
    const root = state.hud?.root;
    if (root) root.dataset['touch'] = normalized.touchButton;
    // Switching hold ↔ toggle mid-charge drops the charge (never launches).
    if (previousJump !== normalized.jumpMode && state.inputOwner === 'toggle') {
        state.inputOwner = null;
        state.pressed = false;
        state.charge = 0;
        if (state.touchInput?.button?.dataset['pressed']) delete state.touchInput.button.dataset['pressed'];
    }
    const touch = state.hud?.refs?.['touch'];
    if (touch) touch.setAttribute('aria-label', jumpButtonLabel(normalized.jumpMode));
    setJumpHint(state.hud?.refs?.['controls'], normalized.jumpMode);
    return normalized;
}

// Accessible name of the on-screen jump button for the chosen charge mode.
export function jumpButtonLabel(mode: JumpMode) {
    return mode === 'toggle'
        ? "Sauter : toucher pour plonger dans les descentes, toucher encore pour sauter au sommet ; en l'air, toucher pour tourner, toucher encore pour arrêter"
        : "Sauter : maintenir pour plonger dans les descentes, relâcher au sommet pour s'envoler, maintenir en l'air pour tourner";
}
