// What the player wears: the colours of their own rider and of their own trail. The other riders keep those of the game.
import * as THREE from 'three/webgpu';
import { cosmeticById, type CosmeticSlot } from '../meta/catalog.ts';
import type { JourneyState } from './state.ts';

// The rider has to stand out of every landscape, the pale sand of dawn as well as the ruins at night, and to keep their
// shape: the luminance of each part stays in a band. The colours of the model are inside of it.
const BANDS: Readonly<Record<CosmeticSlot, readonly [low: number, high: number]>> = {
    outfit: [0.06, 0.4],
    board: [0.05, 0.5],
    scarf: [0.04, 0.6],
    trail: [0.12, 1],
};

/** Null keeps the look of the game. */
export function cosmeticColor(id: string) {
    const { slot, color } = cosmeticById(id);
    if (color === null) return null;
    const worn = new THREE.Color(color);
    const [low, high] = BANDS[slot];
    const luminance = 0.2126 * worn.r + 0.7152 * worn.g + 0.0722 * worn.b;
    // Lighter or darker, but of the same hue.
    return worn.multiplyScalar(Math.min(high, Math.max(low, luminance)) / luminance);
}

export function applyCosmetics({ metaBridge, level, rider, trailColor, trailPool }: JourneyState) {
    if (!metaBridge || !level) return;
    const { outfit, board, scarf, trail } = metaBridge.save.cosmetics.equipped;
    rider?.userData.setCosmetics({
        outfit: cosmeticColor(outfit),
        board: cosmeticColor(board),
        scarf: cosmeticColor(scarf),
    });
    trailColor.set(cosmeticColor(trail) ?? level.accentColor);
    trailPool?.mesh.material.color.copy(trailColor);
}
