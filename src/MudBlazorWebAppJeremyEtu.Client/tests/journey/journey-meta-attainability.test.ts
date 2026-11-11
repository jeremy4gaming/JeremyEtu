import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import type { Level } from '../../Scripts/journey/Terrain.ts';
import { required } from '../../Scripts/shared/required.ts';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import type { Goal, Payload, Where } from '../../Scripts/journey/meta/Progression.ts';
import { createMemoryStorage, writeSave } from '../../Scripts/journey/meta/Save.ts';
import {
    ACHIEVEMENTS,
    CONTRACT,
    MISSIONS,
    RUINS,
    asGoal,
    end,
    feed,
    forceMissions,
    load,
    missionOf,
    model,
    now,
    start,
    trick,
    withLevel,
} from './journey-meta-helpers.ts';
import type { GameEvent } from './journey-meta-helpers.ts';

// ---------------------------------------------------------------- R4 attainability
// Every goal must be reachable with the events Simulation really emits (payload
// fields = EVENT_CONTRACT, checked against the real step() in journey-features)
// and with the gameplay numbers (small pure simulations on the real levels).
void describe('R4 — attainability against the gameplay numbers', async () => {
    const { readFile } = await import('node:fs/promises');
    const F = await import('../../Scripts/journey/Features.ts');
    const W = await import('../../Scripts/journey/WorldSequence.ts');
    const { terrainHeight, terrainSlope } = await import('../../Scripts/journey/Terrain.ts');
    const { noticeFor } = await import('../../Scripts/journey/runtime/MetaBridge.ts');
    const IDS = Catalog.ORIGINAL_LEVEL_IDS;
    const levels = Object.fromEntries(
        await Promise.all(
            IDS.map(async (id) => [
                id,
                JSON.parse(
                    await readFile(
                        new URL(
                            `../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/${id}.json`,
                            import.meta.url
                        ),
                        'utf8'
                    )
                ),
            ])
        )
    );
    const DT = 1 / 120,
        TAU = Math.PI * 2;
    const SPIN_RATE = 7.4,
        SPIN_DELAY = 0.23; // Simulation step(): air rotation while held
    const SPEED_PEAKS = [16, 20, 24]; // Simulation speedEvents()
    const airForTurns = (turns: number) => SPIN_DELAY + (turns * TAU - 0.5) / SPIN_RATE;
    interface Range {
        min?: number;
    }
    interface WhereView {
        kind?: string;
        turns?: Range;
        length?: Range;
        seconds?: Range;
    }
    const viewOf = (where: Where | undefined) => where as WhereView | undefined;
    type GoalRow = [string, readonly string[] | undefined, Goal];
    const goals = (): GoalRow[] => [
        ...MISSIONS.map((m): GoalRow => [m.id, m.requires, asGoal(m.goal)]),
        ...ACHIEVEMENTS.filter((a) => a.goal).map((a): GoalRow => [a.id, a.requires, asGoal(a.goal)]),
    ];
    const enabled = Catalog.resolveFeatures(undefined);
    // Flow V4: `on` may list several types; 'time' reads only the common t.
    const stepsOf = (goal: Goal): [string, Where | undefined][] => {
        if (goal.eval === 'sequence')
            return (goal.steps ?? []).map((s): [string, Where | undefined] => [s.type, s.where]);
        if (goal.eval === 'cleanDistance')
            return (goal.faults ?? []).map((f): [string, Where | undefined] => [f.type, f.where]);
        if (goal.eval === 'time') return [];
        return ([goal.on].flat() as string[]).map((type): [string, Where | undefined] => [type, goal.where]);
    };
    const assertStepFields = (
        id: string,
        requires: readonly string[] | undefined,
        goal: Goal,
        type: string,
        where: Where | undefined
    ) => {
        const contract = CONTRACT[type];
        assert.ok(contract, `${id}: ${type}`);
        const fields = new Set([...contract.fields, ...(contract.optional ?? []), 't', 'x']);
        for (const key of Object.keys(where ?? {})) assert.ok(fields.has(key), `${id}: ${type}.${key}`);
        if (goal.eval !== 'sequence' && goal.eval !== 'cleanDistance') {
            for (const key of [goal.field, goal.sum].filter((name): name is string => Boolean(name))) {
                if (goal.eval !== 'perBiome') assert.ok(fields.has(key), `${id}: ${type}.${key}`);
            }
        }
        if (contract.flag && contract.flag !== 'voyage')
            assert.ok(requires?.includes(contract.flag), `${id} needs ${contract.flag}`);
    };

    void test('goals only read contract fields, and require the flag of every gated event they use', () => {
        for (const [id, requires, goal] of goals()) {
            for (const [type, where] of stepsOf(goal)) assertStepFields(id, requires, goal, type, where);
            if (goal.on === 'speed:peak')
                assert.ok(SPEED_PEAKS.includes(goal.target), `${id}: speed:peak only reports ${SPEED_PEAKS.join(',')}`);
            if (goal.where?.['kind'] === 'grab' || goal.steps?.some((step) => step.where?.['kind'] === 'grab'))
                assert.ok(requires?.includes('grab'), id);
        }
    });

    const deck = (level: Level, x: number) => W.skywayHeight(level, x, terrainHeight(level, x));
    // Air time of a charged deck launch from `start` at `speed` (fixed step, gravity 20).
    const deckLaunchAir = (level: Level, x0: number, speed: number) => {
        let x = x0;
        const slope = ((deck(level, x + 0.25) ?? 0) - (deck(level, x - 0.25) ?? 0)) * 2;
        let y = (deck(level, x) ?? 0) + 0.45,
            vy = W.launchVelocity(speed, slope, 1, slope),
            t = 0;
        const v = W.launchSpeed(speed, 1);
        for (;;) {
            const previous = y;
            x += v * DT;
            vy -= 20 * DT;
            y += vy * DT;
            t += DT;
            const d = deck(level, x);
            const surface =
                d !== null && previous >= d + 0.45 ? Math.max(d, terrainHeight(level, x)) : terrainHeight(level, x);
            if (y <= surface + 0.45) break;
        }
        return t;
    };

    // Flow V4: V1's pumped / perfect launches reach triples and quadruples (the V3
    // expert bot lands 4 turns; journey-progression-simulation rides it): they are tier ≥ 3
    // missions and achievements only. Plain charged deck launches still cap below a triple.
    const assertDeckLaunchAir = (id: string) => {
        const level = levels[id];
        let doubles = 0,
            maxAir = 0;
        for (let act = 1; act <= 6; act++)
            for (let local = 90; local < 170; local += 4)
                for (const speed of [11, 15]) {
                    const t = deckLaunchAir(level, act * 240 + local, speed);
                    maxAir = Math.max(maxAir, t);
                    if (t >= airForTurns(2)) doubles++;
                }
        assert.ok(doubles >= 6, `${id}: charged deck launches with double air (${doubles})`);
        assert.ok(maxAir < airForTurns(3), `${id}: max air ${maxAir.toFixed(2)} s`);
    };

    void test('flips: a clean double needs 1.86 s of air (deck launches give it in every biome); triples only in expert goals', () => {
        assert.ok(Math.abs(airForTurns(2) - 1.86) < 0.01 && Math.abs(airForTurns(3) - 2.71) < 0.01);
        for (const id of IDS) assertDeckLaunchAir(id);
        for (const [id, , goal] of goals()) {
            const wheres = [viewOf(goal.where), ...(goal.steps ?? []).map((step) => viewOf(step.where))];
            const mission = Catalog.missionById(id);
            for (const where of wheres)
                assert.ok(
                    !((where?.turns?.min ?? 0) > 2) || !mission || mission.tier >= 3,
                    `${id} asks for ${where?.turns?.min} turns`
                );
        }
    });

    type Thermal = ReturnType<typeof F.actFeatures>['thermals'][number];
    // Seconds of wing glide from a tap jump 4 u before the column until touchdown: a new press on
    // entry, wing held until touchdown.
    const glideSeconds = (level: Level, thermal: Thermal) => {
        let x = thermal.x0 - 4,
            speed = 9,
            y = terrainHeight(level, x) + 0.45;
        let vy = W.launchVelocity(speed, terrainSlope(level, x), 0),
            wing = false,
            seconds = 0;
        for (let i = 0; i < 120 * 20; i++) {
            const inside = x >= thermal.x0 && x <= thermal.x1;
            if (!wing && inside && y <= thermal.top) wing = true;
            if (wing) {
                speed = F.wingSpeed(speed, inside, DT);
                vy = F.wingVertical(vy, inside, inside ? F.thermalLift(thermal, y) : 0, DT);
                seconds += DT;
            } else vy -= 20 * DT;
            x += speed * DT;
            y += vy * DT;
            if (y <= terrainHeight(level, x) + 0.45 && vy <= 0) break;
        }
        return seconds;
    };

    void test('grind length goals fit the placed rails; glide goals fit canonical wing lines', () => {
        const lengthGoals = goals()
            .map(([id, , goal]): [string, number] => [id, viewOf(goal.where)?.length?.min ?? 0])
            .filter(([, min]) => min > 0);
        assert.ok(lengthGoals.length >= 1);
        const longest: Record<string, number> = {};
        for (const id of IDS) {
            longest[id] = 0;
            for (let act = 1; act <= 20; act++)
                for (const rail of F.actFeatures(levels[id], act).rails) {
                    longest[id] = Math.max(longest[id], rail.length - F.RAIL_ENTRY_MARGIN);
                }
        }
        for (const [id, min] of lengthGoals) {
            assert.ok(
                Object.values(longest).filter((value) => value >= min).length >= 2,
                `${id}: ${min} m vs ${JSON.stringify(longest)}`
            );
        }
        // Tap jump 4 u before the column, new press on entry, wing held until touchdown.
        const glides: number[] = [];
        for (const id of IDS) {
            const level = levels[id];
            for (let act = 3; act <= 14; act++)
                for (const thermal of F.actFeatures(level, act).thermals) glides.push(glideSeconds(level, thermal));
        }
        glides.sort((a, b) => a - b);
        const median = required(glides[Math.floor(glides.length / 2)], 'median glide');
        const single = Math.max(
            ...goals().map(([, , g]) => (g.on === 'glide:end' && viewOf(g.where)?.seconds?.min) || 0)
        );
        const total = Math.max(
            ...goals().map(([, , g]) => (g.on === 'glide:end' && g.sum === 'seconds' && g.target) || 0)
        );
        assert.ok(median >= 4.5 && median <= 8, `median glide ${median.toFixed(1)} s`);
        assert.ok(
            total > median && total <= 2 * median + 0.5,
            `sum ${total} s ≈ two glides (median ${median.toFixed(1)})`
        );
        assert.ok(glides.filter((s) => s >= single).length >= 3, `single glide ${single} s reached by a good line`);
        assert.ok(required(glides.at(-1), 'slowest glide') < single * 1.6, 'and it stays a feat');
    });

    // Flow V1: the tier-I line is now a rider who simply keeps diving (holds, never
    // jumps, Voyage profile = the Libre one with the 7.2 floor): it reaches the goal
    // within the stated clean-landing margin.
    void test('tier I speed goal: diving without jumping peaks near it, one or two clean landings (+2 m/s) reach it', () => {
        const target = missionOf('M06').goal.target;
        for (const id of IDS) {
            let x = 2,
                v = 8,
                max = 0;
            while (x < 1500) {
                v = W.nextTravelSpeed(v, terrainSlope(levels[id], x), true, DT, true, W.VOYAGE_FLOW);
                x += v * DT;
                max = Math.max(max, v);
            }
            assert.ok(max + 4 >= target, `${id}: passive peak ${max.toFixed(1)} m/s`);
        }
    });

    void test('new tier-IV lines: M29 double through a folded wing, A03 grab + double on one jump, A17 at 20 m', () => {
        const m = model({}, withLevel(12));
        forceMissions(m, ['M29', 'M02', 'M05']);
        start(m);
        const glideEnd = (t: number): GameEvent => ['glide:end', { seconds: 3.2, distance: 30, t, x: t * 10 }];
        const flip = (t: number, turns: number, extra?: Payload) => trick(t, t * 10, { turns, ...extra });
        feed(m, [glideEnd(10), flip(11, 1)]);
        feed(m, [glideEnd(20), flip(23, 2)]);
        assert.equal(
            required(P.missionCards(m)[0], 'missionCards[0]').progress,
            0,
            'single turn, or too late after the fold'
        );
        const done = feed(m, [glideEnd(30), flip(31.1, 2)]).filter((e) => e.kind === 'missionComplete');
        assert.deepEqual(
            done.map((e) => [e['id'], e['reward']]),
            [['M29', 'S8']]
        );
        feed(m, [flip(40, 2), trick(41, 410, { kind: 'grab', turns: 0 })]);
        assert.equal(m.save.achievements['A03'], undefined, 'grab on another landing');
        feed(m, [flip(50, 2), trick(50, 500, { kind: 'grab', turns: 0 })]);
        assert.ok(m.save.achievements['A03']);
        feed(m, [
            ['grind:end', { railId: 9, surface: 'lintel', length: 19.5, cadence: false, exit: 'end', t: 60, x: 600 }],
        ]);
        assert.equal(m.save.achievements['A17'], undefined);
        feed(m, [
            ['grind:end', { railId: 10, surface: 'lintel', length: 23.4, cadence: false, exit: 'end', t: 70, x: 700 }],
        ]);
        assert.ok(m.save.achievements['A17']);
        end(m);
        assert.ok(m.save.cosmetics.owned.includes('S8'));
    });

    void test('save compatibility: ids unchanged, a pre-R4 save keeps its fallback O3 and its active missions', () => {
        const old = withLevel(10);
        old.cosmetics.owned.push('O3');
        old.missions.active = [
            { id: 'M29', best: 0, idleRuns: 2, done: false, echo: false },
            { id: 'M17', best: 6, idleRuns: 0, done: false, echo: false },
        ];
        const storage = createMemoryStorage();
        writeSave(storage, old, { now });
        const m = model({}, load(storage, { now }).save);
        assert.ok(m.save.cosmetics.owned.includes('O3'), 'unlocks never go away');
        assert.deepEqual(
            m.save.missions.active.slice(0, 2).map((e) => e.id),
            ['M29', 'M17']
        );
        assert.equal(
            required(P.missionCards(m)[1], 'missionCards[1]').best,
            6,
            'old best kept, below the new 10 s target'
        );
        assert.equal(m.save.missions.active.length, 3, 'free slot refilled');
    });

    void test('bridge notices: Libre shows XP; Voyage and Zen words only; memories and chapters left to the story layer', () => {
        const mission = { kind: 'missionComplete', xp: 100, echo: false };
        assert.equal(noticeFor(mission), 'MISSION ACCOMPLIE · +100 XP');
        assert.equal(noticeFor(mission, { words: true }), 'MISSION ACCOMPLIE');
        assert.equal(noticeFor({ ...mission, echo: true, xp: 50 }, { words: true }), 'ÉCHO ACCOMPLI');
        assert.equal(noticeFor({ kind: 'memory', first: true }), null);
        assert.equal(noticeFor({ kind: 'chapterComplete' }), null);
        assert.equal(noticeFor({ kind: 'biome', levelId: RUINS }), "UN HORIZON S'OUVRE · LES ARCHES DE LUNE");
        assert.equal(noticeFor({ kind: 'biome', levelId: RUINS }, { quiet: true }), null);
    });

    void test('French copy: short, no arrows, consistent route names', () => {
        for (const mission of MISSIONS) {
            assert.ok(mission.text.length <= 60, `${mission.id}: ${mission.text.length}`);
            assert.ok(mission.hint.length <= 110, `${mission.id} hint: ${mission.hint.length}`);
            assert.ok(!/→|voie (haute|basse)|rebord/.test(mission.text + mission.hint), mission.id);
        }
        for (const achievement of ACHIEVEMENTS) {
            assert.ok(!/→|voie (haute|basse)/.test(achievement.text), achievement.id);
            assert.ok(achievement.text.endsWith('.'), achievement.id);
        }
        assert.ok(enabled.grind && enabled.grab && enabled.glide && enabled.voyage);
    });
});
