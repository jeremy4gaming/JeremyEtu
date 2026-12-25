// Writers of texts, attributes and gauges: they only touch the DOM when the value differs from the last one.
import { required } from '../../../shared/required.ts';
import type { Hud } from './types.ts';

/** The template has them all. */
export const refOf = (hud: Hud, key: string) => required(hud.refs[key], key);

/** Whether it differs from the last one, which it takes the place of. */
export function changed(hud: Hud, name: string, value: unknown) {
    if (hud.values[name] === value) return false;
    hud.values[name] = value;
    return true;
}

export function text(hud: Hud, key: string, value: string) {
    if (changed(hud, key, value)) refOf(hud, key).textContent = value;
}

export function shown(hud: Hud, key: string, visible: boolean) {
    if (changed(hud, `${key}:shown`, visible)) refOf(hud, key).hidden = !visible;
}

export function data(hud: Hud, key: string, name: string, value: string) {
    if (changed(hud, `${key}:${name}`, value)) refOf(hud, key).dataset[name] = value;
}

export const flag = (hud: Hud, key: string, name: string, on: boolean) => data(hud, key, name, on ? 'on' : 'off');

/** Plays the entrance of an element again: the stylesheet has the same one under two names. */
export const replay = (hud: Hud, key: string) => data(hud, key, 'turn', hud.values[`${key}:turn`] === 'a' ? 'b' : 'a');

/** How far something is along its line (0..1), in thousandths: the stylesheet turns `--at` into a transform. */
export function share(hud: Hud, key: string, value: number) {
    const at = Math.round(value * 1000) / 1000;
    const before = hud.values[`${key}:at`] as number | undefined;
    if (!changed(hud, `${key}:at`, at)) return;
    const { classList, style } = refOf(hud, key);
    // A gauge fills at once, and empties slowly, for the 210 ms between two writings of the HUD.
    classList.toggle('is-snap', before === undefined || at > before);
    style.setProperty('--at', String(at));
}
