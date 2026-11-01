import type { FoeSpec } from '../Foes.ts';
import type { Hazard, Level, Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, ground } from './Builders.ts';

// Tronçons infinis : chaque index ajoute deux sols séparés par un vide. À partir du second palier, blindés,
// tireurs et lucioles se mêlent aux ronceurs.
export function infiniteChunk(
    index: number,
    seed = 20261002
): { platforms: Platform[]; pickups: Pickup[]; enemies: FoeSpec[]; hazards: Hazard[]; tier: number } {
    const tier = Math.min(2, Math.floor(index / 8));
    const hash = ((seed >>> 0) ^ Math.imul(index + 1, 2654435761)) >>> 0;
    const x = index * 40;
    const gap = 2.4 + (hash % 5) * 0.15 + tier * 0.1;
    // Dérive vallonnée façon DK : chaque tronçon monte ou descend d'une marche, jamais plat.
    // Marches de 0,25 m (exactes en binaire, sans erreur d'arrondi) et marchables.
    const y0 = (hash % 3) * 0.25;
    const y1 = Math.max(0, y0 + (((hash >>> 3) % 3) - 1) * 0.25);
    const platforms = [ground(`i${index}-a`, x, 25, y0), ground(`i${index}-b`, x + 25 + gap, 15 - gap, y1)];
    const pickups: Pickup[] = [];
    arc(pickups, `i${index}-notes`, x + 23, Math.min(y0, y1) + 1.0, 8, 0.6, 1.7);
    // The first phrases stay plain; from the second tier on, armour, snipers and fliers join in.
    const roll = (hash >>> 8) % 6;
    const kind =
        tier === 0 || roll < 2
            ? 'ronceur'
            : roll === 2
              ? 'carapace'
              : roll === 3
                ? 'tireur'
                : tier > 1
                  ? 'luciole'
                  : 'ronceur';
    const foeY = kind === 'luciole' ? y0 + 0.9 : y0;
    return {
        platforms,
        pickups,
        enemies: [enemy(`i${index}-r`, x + 12, foeY, kind, kind === 'luciole' ? { bob: 0.4 } : {})],
        hazards: tier > 0 ? [{ id: `i${index}-h`, x: x + 34, y: y1, w: 1.2, h: 0.55 }] : [],
        tier,
    };
}

export function appendInfinite(level: Level, from: number, to: number) {
    for (let index = from; index <= to; index++) {
        const chunk = infiniteChunk(index, level.seed);
        level.platforms.push(...chunk.platforms);
        level.pickups.push(...chunk.pickups);
        level.enemies.push(...chunk.enemies);
        level.hazards.push(...chunk.hazards);
        level.lastChunk = index;
    }
    level.revision++;
}
