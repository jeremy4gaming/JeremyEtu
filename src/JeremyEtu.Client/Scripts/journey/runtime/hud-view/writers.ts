// Writers of texts, attributes and gauges: they only touch the DOM when the value differs from the last one.
import { required } from '../../../shared/required.ts';
import type { Hud } from './types.ts';

// The HUD node for `key`; every key the writers touch is created by the HUD setup.
export function refOf(hud: Hud, key: string) {
    return required(hud.refs[key], key);
}

export function text(hud: Hud, key: string, value: string) {
    if (hud.values[key] === value) return;
    hud.values[key] = value;
    refOf(hud, key).textContent = value;
}

export function number(hud: Hud, key: string, value: number) {
    if (hud.values[key] === value) return;
    hud.values[key] = value;
    refOf(hud, key).textContent = hud.format.format(value);
}

export function shown(hud: Hud, key: string, visible: boolean) {
    const cacheKey = `${key}:shown`;
    if (hud.values[cacheKey] === visible) return;
    hud.values[cacheKey] = visible;
    refOf(hud, key).hidden = !visible;
}

export function data(hud: Hud, key: string, name: string, value: string) {
    const cacheKey = `${key}:${name}`;
    if (hud.values[cacheKey] === value) return;
    hud.values[cacheKey] = value;
    refOf(hud, key).dataset[name] = value;
}

export function scaleX(hud: Hud, key: string, value: number) {
    const rounded = Math.round(value * 1000) / 1000;
    const previous = hud.values[key] as number | undefined;
    if (previous === rounded) return;
    hud.values[key] = rounded;
    const node = refOf(hud, key);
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
    const node = refOf(hud, key);
    // Refills jump; drains glide over the ~210 ms HUD cadence.
    node.classList.toggle('snap', previous === undefined || rounded > previous);
    node.style.setProperty('--hz-v', String(rounded));
}

export function flag(hud: Hud, key: string, name: string, on: boolean) {
    data(hud, key, name, on ? 'on' : 'off');
}
