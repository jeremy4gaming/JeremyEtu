import { keyLabel, saveSettings } from '../../Settings.ts';
import type { Settings, BindingAction } from '../../Settings.ts';
import type { GameContext, SettingKey, VolumeKey } from './context.ts';

export function applySettings(g: GameContext, next: Settings, persist = true) {
    g.settings = persist ? saveSettings(next, g.storage) : next;
    g.input.setBindings(g.settings.bindings);
    g.view?.setSettings(g.settings);
    g.music.setVolumes(g.settings);
    g.root.dataset['contrast'] = g.settings.highContrast ? 'high' : 'normal';
    g.root.dataset['motion'] = g.settings.reducedMotion ? 'reduced' : 'full';
    for (const element of g.root.querySelectorAll<HTMLInputElement>('[data-setting]')) {
        const value = g.settings[element.dataset['setting'] as SettingKey];
        if (element.type === 'checkbox') element.checked = Boolean(value);
        else element.value = String(value);
    }
    for (const element of g.all('[data-value]'))
        element.textContent = `${g.settings[element.dataset['value'] as VolumeKey]} %`;
    for (const button of g.all('[data-binding]')) {
        button.textContent =
            g.captured === button.dataset['binding']
                ? 'Nouvelle touche…'
                : keyLabel(g.settings.bindings[button.dataset['binding'] as BindingAction]);
        button.setAttribute('aria-pressed', String(g.captured === button.dataset['binding']));
    }
    for (const element of g.all('[data-key]'))
        element.textContent = keyLabel(g.settings.bindings[element.dataset['key'] as BindingAction]);
    g.root.dataset['capture'] = g.captured ?? 'none';
}
