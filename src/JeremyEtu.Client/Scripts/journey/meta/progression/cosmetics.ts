import { cosmeticById } from '../catalog.ts';
import type { Save } from '../save/shape.ts';

/** Wears a cosmetic that the player has. */
export function equip({ cosmetics }: Save, id: string) {
    if (!cosmetics.owned.includes(id)) return;
    cosmetics.equipped[cosmeticById(id).slot] = id;
}
