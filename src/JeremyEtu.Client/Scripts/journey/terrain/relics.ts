// Relics of an act: crests and lines on the ground, arcs of a release, pickups in the middle of a chasm.
import { flyArc, holderLaunch, holderRun } from './guarantee.ts';
import { round2, freezeList } from './math.ts';
import type { Relic } from '../world-sequence.ts';
import type { ActState, HeightFn, Launch, Rock } from './types.ts';
import { RIDER_FOOT } from '../world-sequence.ts';

// Relics follow the generated line: crests of rhythm sections and grounded
// lines along descents (take them riding), the arc of the guaranteed release
// over kickers and tabletops (a real jump), and mid-gap over each chasm.
export function placeRelics(s: ActState, rocks: readonly Rock[], heightAt: HeightFn): readonly Relic[] {
    const { A, fork, act, relicSpots: spots } = s;
    const { profile } = s.ctx;
    const out: Omit<Relic, 'id'>[] = [];
    const maxLocal = s.ctx.voyage ? 188 : 228;
    const add = (relicKind: string, x: number, y: number, points: number) => {
        const local = x - A;
        if (local < 16 || local > maxLocal || out.length >= 8) return;
        if (rocks.some((rock) => Math.abs(rock.x - x) < 5)) return;
        if (out.some((relic) => Math.abs(relic.x - x) < 4)) return;
        const underDeck = fork && x >= fork.start && x < fork.end;
        out.push({ kind: relicKind, x: round2(x), y, route: underDeck ? 'ground' : null, points });
    };
    const arcRelic = (launch: Launch, fraction: number, points: number, relicKind: string) => {
        let land = null as number | null;
        flyArc(launch, profile, (ax, ay, avy) => {
            if (avy < 0 && ay <= heightAt(ax) + RIDER_FOOT) {
                land = ax;
                return true;
            }
            return false;
        });
        if (land === null) return;
        const target = launch.x + (land - launch.x) * fraction;
        let best = null as { x: number; y: number } | null;
        flyArc(launch, profile, (ax, ay) => {
            if (ax >= target) {
                best = { x: ax, y: ay };
                return true;
            }
            return false;
        });
        if (best && best.y - (heightAt(best.x) + RIDER_FOOT) >= 1.8) add(relicKind, best.x, best.y - 0.1, points);
    };
    for (const spot of spots) {
        if (spot.kind === 'arc') {
            const run = holderRun(heightAt, spot.from, spot.lip - 0.3, profile);
            arcRelic(holderLaunch(heightAt, run, profile), 0.42, 150, 'arc');
        } else if (spot.kind === 'gap') {
            const middle = (spot.gap.x0 + spot.gap.x1) / 2;
            let best = null as { x: number; y: number } | null;
            flyArc(spot.launch, profile, (ax, ay) => {
                if (ax >= middle) {
                    best = { x: ax, y: ay };
                    return true;
                }
                return false;
            });
            if (best) add('gap', best.x, best.y - 0.1, 200);
        } else {
            add(spot.kind, spot.x, heightAt(spot.x) + 1.05, 100);
        }
    }
    out.sort((a, b) => a.x - b.x);
    return freezeList(out.map((relic, index) => Object.freeze({ id: act * 16 + index, ...relic })));
}
