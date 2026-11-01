import assert from 'node:assert/strict';
import { comboActive } from '../../Scripts/journey/Combo.ts';
import type { Combo } from '../../Scripts/journey/Combo.ts';

export const STEP = 1 / 120;
export const comboHeld = (chain: Combo) => chain.hold === true && comboActive(chain);
export function present<T>(value: T | null | undefined): T {
    assert.ok(value !== null && value !== undefined);
    return value;
}
