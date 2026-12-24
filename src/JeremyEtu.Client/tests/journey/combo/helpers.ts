import assert from 'node:assert/strict';
import { comboActive } from '../../../Scripts/journey/combo.ts';
import type { Combo } from '../../../Scripts/journey/combo.ts';

export const STEP = 1 / 120;
export const comboHeld = (chain: Combo) => chain.hold && comboActive(chain);
export function present<T>(value: T | null | undefined): T {
    assert.ok(value !== null && value !== undefined);
    return value;
}
