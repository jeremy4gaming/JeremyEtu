// Structure du niveau généré : rampe de difficulté, forks par acte et reliques sur la ligne générée.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SeededLevel, TerrainLayout, Surface } from './journey-terrain-helpers.ts';
import {
    T,
    W,
    IDS,
    ORIGINAL,
    num,
    actLayout,
    seededLevel,
    rawLevel,
    SEEDS,
    ACTS,
    FOOT,
    guaranteedLine,
    arc,
    terrainHeight,
    ACT_LENGTH,
    forkOfAct,
    forkAt,
    skywayHeight,
    skywayProfileHeight,
    landingRoute,
    skywayEntrance,
    difficultyTier,
    DIFFICULTY_TIERS,
} from './journey-terrain-helpers.ts';

void test('difficulty: calm first 400 m, monotonic ramp to expert over ~5 km, level difficulty as an offset, density grows', () => {
    for (const id of ORIGINAL) {
        const level = seededLevel(rawLevel(id), 3);
        let previous = -1;
        for (let act = 0; act < ACTS; act++) {
            const d = actLayout(level, act).difficulty;
            assert.ok(d >= previous - 1e-12 && d <= 1, `${id} act ${act}: ${d}`);
            previous = d;
        }
        assert.equal(difficultyTier(level, 100), 0);
        assert.equal(difficultyTier(level, 390), 0);
        assert.ok(difficultyTier(level, 600) >= 1);
        assert.equal(difficultyTier(level, 6000), 4);
        assert.equal(DIFFICULTY_TIERS[difficultyTier(level, 6000)], 'expert');
        assert.equal(W.actLayout(level, Math.floor(8000 / W.ACT_LENGTH))?.difficulty, 1, 'plateau');
    }
    assert.ok(
        actLayout(seededLevel(rawLevel('arches-de-lune'), 3), 2).difficulty >
            actLayout(seededLevel(rawLevel('aube-des-dunes'), 3), 2).difficulty,
        'difficulty 4 starts ahead of difficulty 1'
    );
    // Density and relief grow with distance (averaged over seeds).
    for (const id of ORIGINAL) {
        const early = { hazards: 0, width: 0, gaps: 0, acts: 0 },
            late = { hazards: 0, width: 0, gaps: 0, acts: 0 };
        for (let seed = 1; seed <= 12; seed++) {
            const level = seededLevel(rawLevel(id), seed);
            for (let act = 2; act < 60; act++) {
                const bucket = act < 10 ? early : act >= 24 ? late : null;
                if (!bucket) continue;
                const layout = actLayout(level, act);
                bucket.acts++;
                bucket.hazards += layout.gaps.length + layout.rocks.length + (layout.fork?.gaps.length ?? 0);
                bucket.gaps += layout.gaps.length;
                bucket.width += layout.gaps.reduce((sum, gap) => sum + gap.width, 0);
            }
        }
        assert.ok(
            late.hazards / late.acts > (1.25 * early.hazards) / early.acts,
            `${id}: ${JSON.stringify({ early, late })}`
        );
        assert.ok(late.gaps / late.acts > (1.5 * early.gaps) / early.acts, `${id}: more chasms later`);
        assert.ok(
            late.width / Math.max(1, late.gaps) > early.width / Math.max(1, early.gaps),
            `${id}: wider gaps later`
        );
    }
    // Voyage stays gentle, Zen calm.
    const voyage = seededLevel(rawLevel('les-falaises-roses'), 3, 'voyage'),
        zen = seededLevel(rawLevel('les-falaises-roses'), 3, 'zen');
    for (let act = 0; act < 30; act++) {
        assert.ok(actLayout(voyage, act).tier <= 2 && actLayout(voyage, act).difficulty <= 0.4);
        assert.equal(actLayout(zen, act).tier, 0);
    }
});

void test('forks: position and length vary per act, some Libre acts have none (never two in a row); decks break at gaps', () => {
    for (const id of ORIGINAL) {
        for (const seed of SEEDS) {
            const level = seededLevel(rawLevel(id), seed);
            const starts = new Set(),
                lengths = new Set();
            let none = 0;
            for (let act = 0; act < ACTS; act++) {
                const fork = forkOfAct(level, act),
                    base = act * ACT_LENGTH;
                if (!fork) {
                    none++;
                    assert.ok(act >= 2, `${id}: act ${act} keeps its fork`);
                    assert.ok(forkOfAct(level, act - 1), `${id}: two acts without a fork (${act})`);
                    assert.equal(skywayHeight(level, base + 120, 0), null);
                    assert.equal(forkAt(level, base + 100), null);
                    continue;
                }
                starts.add(fork.start - base);
                lengths.add(fork.end - fork.start);
                assert.ok(
                    fork.start - base >= 56 && fork.end - base <= 184 && fork.end - fork.start >= 84,
                    `${id} act ${act} fork`
                );
                assert.equal(fork.ramp, 24);
                // The deck meets the ground at both ends, rises in between, breaks at its gaps.
                const g: Surface = (x) => terrainHeight(level, x);
                assert.ok(Math.abs(num(skywayHeight(level, fork.start, g(fork.start))) - g(fork.start)) < 1e-9);
                assert.equal(skywayHeight(level, fork.end, g(fork.end)), null);
                assert.ok(
                    num(skywayHeight(level, fork.start + fork.ramp + 1, g(fork.start + fork.ramp + 1))) >
                        g(fork.start + fork.ramp + 1) + 2.5
                );
                assert.ok(skywayEntrance(level, fork.start + 0.2, g(fork.start + 0.2) + FOOT, g(fork.start + 0.2)));
                for (const gap of fork.gaps) {
                    const mid = (gap.x0 + gap.x1) / 2;
                    assert.equal(skywayHeight(level, mid, g(mid)), null, 'no deck in a deck gap');
                    assert.ok(num(skywayProfileHeight(level, mid, g(mid))) > g(mid) + 2, 'the profile spans it');
                    assert.ok(gap.x0 >= fork.start + fork.ramp + 8 - 1e-9 && gap.x1 <= fork.end - fork.ramp - 8 + 1e-9);
                    assert.ok(gap.x1 - gap.x0 <= 7.3, 'a floor-speed full charge clears a deck gap');
                    // Arriving from over the gap onto its far edge lands (no one-step tunnel).
                    const x = gap.x1 + 0.1,
                        previousX = gap.x1 - 0.2;
                    const deck = num(skywayHeight(level, x, g(x))),
                        previous = num(skywayProfileHeight(level, previousX, g(previousX)));
                    assert.equal(
                        landingRoute(level, x, previous + 0.5, deck + 0.4, -3, g(x), {
                            previousX,
                            previousGroundHeight: g(previousX),
                        }),
                        'skyway'
                    );
                }
            }
            assert.ok(
                starts.size >= 10 && lengths.size >= 10,
                `${id} ${seed}: ${starts.size} starts, ${lengths.size} lengths`
            );
            assert.ok(none >= 3 && none <= ACTS * 0.3, `${id} ${seed}: ${none} acts without a fork`);
        }
        // Voyage: always a fork, ending by 174 (story crest memories follow it).
        const voyage = seededLevel(rawLevel(id), 9, 'voyage');
        for (let act = 0; act < ACTS; act++) {
            const fork = forkOfAct(voyage, act);
            assert.ok(fork && fork.end - act * ACT_LENGTH <= 174 && fork.gaps.length === 0);
        }
    }
});

type Relic = TerrainLayout['relics'][number];

// Relique non ramassée au sol : elle doit être atteignable sur la trajectoire garantie (gap, kicker ou table).
function checkRiddenRelic(level: SeededLevel, layout: TerrainLayout, relic: Relic, label: string, lift: number) {
    assert.ok(lift > 1.25 + 0.4, `${label}: riding misses it (${lift.toFixed(2)})`);
    // On the guaranteed line: the gap's, or the kicker / table's release before it.
    let launch;
    if (relic.kind === 'gap') {
        const gap = layout.gaps.find((g) => relic.x > g.x0 && relic.x < g.x1);
        assert.ok(gap, label);
        launch = guaranteedLine(level, gap.start, gap.x0 - T.RELEASE_EARLY);
    } else {
        const phrase = layout.phrases
            .filter((p) => (p.type === 'kicker' || p.type === 'table') && p.lip < relic.x)
            .sort((a, b) => b.lip - a.lip)[0];
        assert.ok(phrase, label);
        launch = guaranteedLine(level, phrase.x0, phrase.lip - 0.3);
    }
    let reached = false;
    for (const p of arc(launch)) {
        if (Math.abs(p.x - relic.x) <= 0.7 && Math.abs(p.y - relic.y) <= 1.25) {
            reached = true;
            break;
        }
        if (p.x > relic.x + 1) break;
    }
    assert.ok(reached, `${label}: reachable on its line`);
}

void test('relics follow the generated line: crests ridden, arcs and gaps jumped, never on a rock', () => {
    let grounded = 0,
        jumped = 0;
    for (const id of IDS) {
        for (const seed of SEEDS) {
            const level = seededLevel(rawLevel(id), seed),
                ground: Surface = (x) => terrainHeight(level, x);
            for (let act = 1; act < 50; act++) {
                const layout = actLayout(level, act);
                assert.ok(layout.relics.length <= 8);
                const ids = new Set(layout.relics.map((relic) => relic.id));
                assert.equal(ids.size, layout.relics.length);
                for (const relic of layout.relics) {
                    const label = `${id} ${seed} act ${act} ${relic.kind} ${relic.x}`;
                    const lift = relic.y - (ground(relic.x) + FOOT);
                    assert.ok(!layout.rocks.some((rock) => Math.abs(rock.x - relic.x) < 5), `${label}: rock`);
                    const underDeck = layout.fork && relic.x >= layout.fork.start && relic.x < layout.fork.end;
                    assert.equal(relic.route, underDeck ? 'ground' : null, label);
                    if (relic.kind === 'crest' || relic.kind === 'ground') {
                        assert.ok(lift >= 0 && lift <= 1.25, `${label}: grounded collection (${lift.toFixed(2)})`);
                        grounded++;
                        continue;
                    }
                    checkRiddenRelic(level, layout, relic, label, lift);
                    jumped++;
                }
            }
        }
    }
    assert.ok(grounded > 500 && jumped > 150, `grounded ${grounded}, jumped ${jumped}`);
});
