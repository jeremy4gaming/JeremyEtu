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

/** Writes how full a gauge is, from 0 to 1, when it has changed by a thousandth. */
function fill(hud: Hud, key: string, value: number, write: (style: CSSStyleDeclaration, share: number) => void) {
    const share = Math.round(value * 1000) / 1000;
    const previous = hud.values[key] as number | undefined;
    if (previous === share) return;
    hud.values[key] = share;
    const node = refOf(hud, key);
    // It fills at once, and empties slowly, for the 210 ms between two writings of the HUD.
    node.classList.toggle('snap', previous === undefined || share > previous);
    write(node.style, share);
}

export const scaleX = (hud: Hud, key: string, value: number) =>
    fill(hud, key, value, (style, share) => (style.transform = `scaleX(${share})`));

/** The stylesheet turns --hz-v into a width or a height: the gauge of the storm stands or lies with the layout. */
export const gauge = (hud: Hud, key: string, value: number) =>
    fill(hud, key, value, (style, share) => style.setProperty('--hz-v', String(share)));

export function flag(hud: Hud, key: string, name: string, on: boolean) {
    data(hud, key, name, on ? 'on' : 'off');
}
