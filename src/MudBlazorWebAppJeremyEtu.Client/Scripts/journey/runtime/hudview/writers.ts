// Écrivains texte / attribut / jauge : le DOM n'est touché que si la valeur en cache diffère.
import type { Hud } from './types.ts';

export function text(hud: Hud, key: string, value: string) {
    if (hud.values[key] === value) return;
    hud.values[key] = value;
    hud.refs[key].textContent = value;
}

export function number(hud: Hud, key: string, value: number) {
    if (hud.values[key] === value) return;
    hud.values[key] = value;
    hud.refs[key].textContent = hud.format.format(value);
}

export function shown(hud: Hud, key: string, visible: boolean) {
    const cacheKey = `${key}:shown`;
    if (hud.values[cacheKey] === visible) return;
    hud.values[cacheKey] = visible;
    hud.refs[key].hidden = !visible;
}

export function data(hud: Hud, key: string, name: string, value: string) {
    const cacheKey = `${key}:${name}`;
    if (hud.values[cacheKey] === value) return;
    hud.values[cacheKey] = value;
    hud.refs[key].dataset[name] = value;
}

export function scaleX(hud: Hud, key: string, value: number) {
    const rounded = Math.round(value * 1000) / 1000;
    const previous = hud.values[key] as number | undefined;
    if (previous === rounded) return;
    hud.values[key] = rounded;
    const node = hud.refs[key];
    // Refills jump; drains glide over the ~210 ms HUD cadence.
    node.classList.toggle('snap', previous === undefined || rounded > previous);
    node.style.transform = `scaleX(${rounded})`;
}

// Custom property writer (gauges: the CSS turns --hz-v into scaleX / scaleY per
// layout, so one value serves the vertical and the horizontal storm meter).
export function gauge(hud: Hud, key: string, value: number) {
    const rounded = Math.round(value * 1000) / 1000;
    const previous = hud.values[key] as number | undefined;
    if (previous === rounded) return;
    hud.values[key] = rounded;
    const node = hud.refs[key];
    // Refills jump; drains glide over the ~210 ms HUD cadence.
    node.classList.toggle('snap', previous === undefined || rounded > previous);
    node.style.setProperty('--hz-v', String(rounded));
}

export function flag(hud: Hud, key: string, name: string, on: boolean) {
    data(hud, key, name, on ? 'on' : 'off');
}
