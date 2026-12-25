// Obstacles of an act: on a readable ground, never in a landing zone.
import { hundredth } from '../../shared/math.ts';
import { EMPTY, ROCK_MAX_SLOPE } from './constants.ts';
import { required } from '../../shared/required.ts';
import { slopeOf } from './heights.ts';
import { freezeList } from './math.ts';
import type { ActState, HeightFn, Rock, RockSpot } from './types.ts';

function rockTarget(s: ActState) {
    const { ctx, act, d, random } = s;
    if (ctx.libre) return act >= 2 ? Math.round(0.6 + 2.6 * d) : 0;
    if (ctx.voyage) return act >= 1 && random() < 0.5 ? 1 : 0;
    return 0;
}

function shuffle<T>(list: T[], random: () => number) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const current = required(list[i], 'list[i]');
        list[i] = required(list[j], 'list[j]');
        list[j] = current;
    }
}

// Pillars are wider and taller; the random numbers are drawn before any test that could reject them.
function rockShape(spot: RockSpot, s: ActState) {
    const { random, ctx } = s;
    const pillar = spot.kind === 'pillar';
    const width = pillar ? 2.6 + 1.2 * random() : ctx.voyage ? 1.2 : 1.2 + 0.8 * random();
    const height = pillar ? 1.05 + 0.15 * random() : ctx.voyage ? 0.5 + 0.1 * random() : 0.7 + 0.3 * random();
    return { width, height };
}

// Within the obstacle range of the act, outside the landing zones and the approach of the fork.
function outOfBounds(s: ActState, spot: RockSpot, x0: number, x1: number) {
    const local = spot.x - s.A;
    if (local < 24 || local > (s.ctx.voyage ? 180 : 216)) return true;
    if (s.lands.some(([a, b]) => x1 + 2 >= a && x0 - 2 <= b)) return true;
    const { fork } = s;
    return !!fork && x1 >= fork.start - 44 && x0 <= fork.start + fork.ramp + 6;
}

// The highest ground under [x0, x1], and whether a slope is too steep to stand on.
function groundUnder(heightAt: HeightFn, x0: number, x1: number) {
    let ground = -Infinity,
        steep = false;
    for (let px = x0 - 1.1; px <= x1 + 1.1; px += 0.2) {
        ground = Math.max(ground, heightAt(px));
        if (Math.abs(slopeOf(heightAt, px)) > ROCK_MAX_SLOPE - 0.02) steep = true;
    }
    return { ground, steep };
}

// Obstacles: telegraphed on readable ground (|slope| ≤ .45), never on a
// landing zone (kicker / table / step faces, 40 u before to 30 u after a
// chasm), the fork approach, act seams, or within 36 u of another rock.
export function placeRocks(s: ActState, heightAt: HeightFn): readonly Rock[] {
    const { d, fork, rockSpots: spots } = s;
    const target = rockTarget(s);
    if (!target || !spots.length) return EMPTY;
    shuffle(spots, s.random);
    const chosen: Omit<Rock, 'id'>[] = [];
    let lower = 0;
    for (const spot of spots) {
        if (chosen.length >= target) break;
        const { width, height: rockHeight } = rockShape(spot, s);
        const x0 = spot.x - width / 2,
            x1 = spot.x + width / 2;
        if (outOfBounds(s, spot, x0, x1)) continue;
        const underDeck = fork && x1 >= fork.start && x0 <= fork.end;
        if (underDeck && !(s.ctx.libre && d >= 0.5 && lower < 1)) continue;
        if (chosen.some((rock) => Math.abs(rock.x - spot.x) < 36)) continue;
        const { ground, steep } = groundUnder(heightAt, x0, x1);
        if (steep) continue;
        if (underDeck) lower++;
        chosen.push({
            kind: spot.kind,
            x: hundredth(spot.x),
            x0: hundredth(x0),
            x1: hundredth(x1),
            width: hundredth(width),
            height: rockHeight,
            top: ground + rockHeight,
        });
    }
    chosen.sort((a, b) => a.x - b.x);
    return freezeList(chosen.map((rock, index) => Object.freeze({ id: s.act * 16 + index, ...rock })));
}
