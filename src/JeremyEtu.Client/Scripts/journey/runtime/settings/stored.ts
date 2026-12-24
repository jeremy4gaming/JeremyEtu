// The settings of the player, as the browser keeps them. Each field is read on its own: one that is missing, or that is
// not among its choices, takes the first of them.
import { fields } from '../../../shared/fields.ts';
import { browserStorage } from '../../meta/save.ts';
import { GRAPHICS_MODES } from '../../render-quality.ts';
import { RUN_MODES } from '../../run-mode.ts';

export const SETTINGS_KEY = 'journey-settings-v1';

export type Settings = ReturnType<typeof readSettings>;
/** Only what changes: two tabs do not undo the settings of each other. */
export type SettingsPatch = Partial<Omit<Settings, 'volumes'>> & { volumes?: Partial<Settings['volumes']> };

const oneOf = <const T>(choices: readonly [T, ...T[]], value: unknown) =>
    choices.find((choice) => choice === value) ?? choices[0];
const percent = (value: unknown, first: number) =>
    typeof value === 'number' ? Math.round(Math.max(0, Math.min(100, value))) : first;
const text = (value: unknown) => (typeof value === 'string' ? value : null);

export function readSettings(stored: unknown) {
    const raw = fields(stored),
        volumes = fields(raw['volumes']);
    return {
        sound: raw['sound'] !== false,
        volumes: {
            master: percent(volumes['master'], 100),
            music: percent(volumes['music'], 100),
            sfx: percent(volumes['sfx'], 100),
            ambient: percent(volumes['ambient'], 35),
        },
        /** The button that jumps, on a touch screen. */
        touchButton: oneOf(['right', 'left', 'hidden'], raw['touchButton']),
        /** « Animations »: as the system has it, or against it. */
        reducedMotion: oneOf(['system', 'on', 'off'], raw['reducedMotion']),
        // Where the menus open at the next visit.
        lastMode: oneOf(RUN_MODES, raw['lastMode']),
        lastLevel: text(raw['lastLevel']),
        lastChapter: text(raw['lastChapter']),
        /** The prologue has been read, or skipped. */
        premiseSeen: raw['premiseSeen'] === true,
        // These four are attributes of the page, for the stylesheet.
        textSize: oneOf([100, 125, 150], raw['textSize']),
        hudContrast: oneOf(['standard', 'high'], raw['hudContrast']),
        palette: oneOf(['standard', 'colorblind'], raw['palette']),
        subtitleSize: oneOf(['m', 's', 'l'], raw['subtitleSize']),
        /** With « toggle », one press starts the charge and the next one jumps. */
        jumpMode: oneOf(['hold', 'toggle'], raw['jumpMode']),
        graphics: oneOf(GRAPHICS_MODES, raw['graphics']),
    };
}

export function loadSettings(storage = browserStorage()): Settings {
    try {
        return readSettings(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null'));
    } catch {
        return readSettings(null);
    }
}

export function storeSettings(settings: Settings, storage = browserStorage()) {
    try {
        storage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
        // No room left, or a private window: they last as long as the visit.
    }
}
