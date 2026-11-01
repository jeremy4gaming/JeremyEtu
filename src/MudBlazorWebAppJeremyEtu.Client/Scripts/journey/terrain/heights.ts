// Profils de hauteur d'origine et à graine : boucle d'introduction, nœuds de Hermite et pentes.
import { journeyRelief } from '../WorldSequence.ts';
import { required } from '../../shared/required.ts';
import type { HeightFn, Level, TerrainPoint, HeightSequence } from './types.ts';

export function smoothHeight(points: TerrainPoint[] | null | undefined, x: number): number {
    if (!points?.length) return 0;
    const first = required(points[0], 'points[0]');
    if (x <= first.x) return first.y;
    for (let index = 1; index < points.length; index++) {
        const previous = required(points[index - 1], 'points[index - 1]');
        const next = required(points[index], 'points[index]');
        if (x <= next.x) {
            const t = (x - previous.x) / (next.x - previous.x);
            const eased = t * t * (3 - 2 * t);
            return previous.y + (next.y - previous.y) * eased;
        }
    }
    return required(points.at(-1), 'points.at(-1)').y;
}

// `level` may also be a Sequence (Sequence.js, duck-typed on segmentAt): its
// blended terrain is returned. A seeded level (seededLevel below) evaluates its
// generated plan. Plain levels take the historical looping path unchanged.
export function terrainHeight(source: Level | HeightSequence | null | undefined, x: number): number {
    if (!source) return 0;
    if (source.segmentAt) return (source.terrainHeight as HeightFn)(x);
    const level = source as Level;
    if (level.plan) return level.plan.height(x);
    const { terrain, length } = level;
    if (x < 0) return required(terrain[0], 'terrain[0]').y;
    const local = x % length;
    const blendStart = Math.min(required(terrain.at(-1), 'terrain.at(-1)').x - 8, length - 8);
    if (local <= blendStart) return smoothHeight(terrain, local) + journeyRelief(level.id, x);
    const t = (local - blendStart) / (length - blendStart);
    const eased = t * t * (3 - 2 * t);
    return (
        smoothHeight(terrain, blendStart) * (1 - eased) +
        required(terrain[0], 'terrain[0]').y * eased +
        journeyRelief(level.id, x)
    );
}

export function terrainSlope(level: Level | null | undefined, x: number) {
    return (terrainHeight(level, x + 0.25) - terrainHeight(level, x - 0.25)) * 2;
}

// Authored profile of act 0 (seeded levels): the historical lap loop with its
// seam blend made C1 (the outgoing profile keeps moving under the blend).
export function introHeight(level: Level, x: number) {
    const { terrain, length } = level;
    if (x < 0) return required(terrain[0], 'terrain[0]').y;
    const local = x % length;
    const blendStart = Math.min(required(terrain.at(-1), 'terrain.at(-1)').x - 8, length - 8);
    const own = smoothHeight(terrain, local);
    if (local <= blendStart) return own + journeyRelief(level.id, x);
    const t = (local - blendStart) / (length - blendStart);
    const eased = t * t * (3 - 2 * t);
    return own * (1 - eased) + required(terrain[0], 'terrain[0]').y * eased + journeyRelief(level.id, x);
}

// Cubic Hermite over flat [x, y, m] triples (typed or plain array), x increasing.
export function evalKnots(knots: ArrayLike<number>, count: number, x: number) {
    if (x <= required(knots[0], 'knots[0]')) return required(knots[1], 'knots[1]');
    let lo = 0,
        hi = count - 1;
    if (x >= required(knots[3 * hi], 'knots[3 * hi]')) return required(knots[3 * hi + 1], 'knots[3 * hi + 1]');
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (required(knots[3 * mid], 'knots[3 * mid]') <= x) lo = mid;
        else hi = mid;
    }
    const i = 3 * lo;
    const x0 = required(knots[i], 'knots[i]'),
        h = required(knots[i + 3], 'knots[i + 3]') - x0,
        t = (x - x0) / h,
        t2 = t * t,
        t3 = t2 * t;
    return (
        (2 * t3 - 3 * t2 + 1) * required(knots[i + 1], 'knots[i + 1]') +
        (t3 - 2 * t2 + t) * h * required(knots[i + 2], 'knots[i + 2]') +
        (3 * t2 - 2 * t3) * required(knots[i + 4], 'knots[i + 4]') +
        (t3 - t2) * h * required(knots[i + 5], 'knots[i + 5]')
    );
}

export function slopeOf(heightAt: HeightFn, x: number) {
    return (heightAt(x + 0.25) - heightAt(x - 0.25)) * 2;
}
