// H2-008 — pure meta foundation: Events bus and Catalog (missions, cosmetics, achievements, chapters, features).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
    ANY,
    EVENT,
    MAX_EMIT_DEPTH,
    STEP_ORDER,
    createEventBus,
    createEventRecorder,
    validateEvent,
} from '../../Scripts/journey/meta/Events.ts';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import type { Payload } from '../../Scripts/journey/meta/Progression.ts';
import {
    ACHIEVEMENTS,
    ALL_OFF,
    ALL_ON,
    BIOMES,
    CANYON,
    CHAPTERS,
    COSMETICS,
    CONTRACT,
    DUNES,
    LEVEL_IDS,
    MISSIONS,
    OASIS,
    RUINS,
    asGoal,
} from './journey-meta-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

// ---------------------------------------------------------------- Events
void describe('Events bus', () => {
    void test('fixed ordering: subscription order, then wildcard listeners', () => {
        const bus = createEventBus();
        const log: string[] = [];
        bus.on(ANY, (_p, type) => log.push(`*1:${type}`));
        bus.on('trick', () => log.push('a'));
        bus.on('trick', () => log.push('b'));
        bus.on(ANY, () => log.push('*2'));
        assert.equal(bus.emit('trick', { t: 0, x: 0 }), 4);
        assert.deepEqual(log, ['a', 'b', '*1:trick', '*2']);
        assert.equal(bus.emit(ANY, {}), 0, "'*' is not emittable");
    });

    void test('unsubscribe during emit is safe; removed listeners are not called afterwards', () => {
        const bus = createEventBus();
        const log: string[] = [];
        let offB: () => boolean = () => false;
        const offA = bus.on('landing', () => {
            log.push('a');
            offA();
            offB();
        });
        offB = bus.on('landing', () => log.push('b'));
        bus.on('landing', () => log.push('c'));
        bus.emit('landing', {});
        bus.emit('landing', {});
        assert.deepEqual(log, ['a', 'c', 'c']);
        assert.equal(bus.listenerCount('landing'), 1);
        assert.equal(offA(), false, 'double unsubscribe is a no-op');
    });

    void test('subscribe during emit starts on the next emit; nested emits run depth-first', () => {
        const bus = createEventBus();
        const log: string[] = [];
        bus.on('a', () => {
            log.push('a1');
            bus.on('a', () => log.push('late'));
            bus.emit('b', {});
            log.push('a1-after');
        });
        bus.on('b', () => log.push('b'));
        bus.on('a', () => log.push('a2'));
        bus.emit('a', {});
        assert.deepEqual(log, ['a1', 'b', 'a1-after', 'a2']);
        log.length = 0;
        bus.emit('a', {});
        assert.deepEqual(log.slice(-1), ['late']);
    });

    void test('a throwing listener never breaks the emitter; runaway re-entry is capped', () => {
        const errors: string[] = [];
        const bus = createEventBus({ onError: (_error, type) => errors.push(type) });
        const log: string[] = [];
        bus.on('x', () => {
            throw new Error('boom');
        });
        bus.on('x', () => log.push('ok'));
        bus.emit('x', {});
        assert.deepEqual(log, ['ok']);
        assert.deepEqual(errors, ['x']);
        let calls = 0;
        bus.on('loop', () => {
            calls++;
            bus.emit('loop', {});
        });
        bus.emit('loop', {});
        assert.equal(calls, MAX_EMIT_DEPTH);
        assert.ok(errors.length >= 2);
    });

    void test('once, clear, listenerCount and payload identity', () => {
        const bus = createEventBus();
        const payload = { t: 1, x: 2 };
        let seen: unknown = null,
            count = 0;
        bus.once('pickup', (p) => {
            seen = p;
            count++;
        });
        bus.emit('pickup', payload);
        bus.emit('pickup', payload);
        assert.equal(count, 1);
        assert.equal(seen, payload, 'payload is passed through, not copied');
        bus.on('a', () => {});
        bus.on('b', () => {});
        assert.equal(bus.listenerCount(), 2);
        bus.clear();
        assert.equal(bus.listenerCount(), 0);
        assert.equal(bus.emit('a', {}), 0);
    });

    void test('recorder keeps the last N events in order', () => {
        const bus = createEventBus();
        const recorder = createEventRecorder(bus, 3);
        for (let i = 0; i < 5; i++) bus.emit('distance', { meters: i * 100, t: i, x: i * 100 });
        assert.deepEqual(
            recorder.entries().map((e) => (e.payload as Payload)['meters']),
            [200, 300, 400]
        );
        assert.equal(recorder.total(), 5);
        recorder.dispose();
        assert.equal(bus.listenerCount(ANY), 0);
    });

    void test('contract: every event name has fields; step order uses known events; validator', () => {
        for (const name of Object.values(EVENT)) assert.ok(CONTRACT[name], name);
        for (const name of STEP_ORDER) assert.ok(CONTRACT[name], name);
        assert.equal(
            validateEvent('trick', {
                kind: 'flip',
                turns: 1,
                route: 'ground',
                inPassage: false,
                points: 250,
                multiplier: 1,
                t: 0,
                x: 3,
            }),
            null
        );
        assert.match(validateEvent('trick', { kind: 'flip', t: 0, x: 1 }) as string, /missing/);
        assert.match(validateEvent('trick', { kind: 'flip' }) as string, /t must/);
        assert.match(validateEvent('nope', {}) as string, /unknown/);
        // Every event a catalog goal listens to exists in the contract.
        const goals = [
            ...MISSIONS.map((m) => asGoal(m.goal)),
            ...ACHIEVEMENTS.filter((a) => a.goal).map((a) => asGoal(a.goal)),
        ];
        for (const goal of goals)
            for (const type of P.goalTypes(goal)) if (type !== '*') assert.ok(CONTRACT[type], type);
    });

    void test('mechanic events are flagged in the contract', () => {
        for (const type of ['grind:start', 'grind:end', 'glide:start', 'glide:end', 'obstacle:clear', 'obstacle:hit']) {
            assert.ok(required(CONTRACT[type], `CONTRACT[${type}]`).flag, type);
        }
    });
});

// ---------------------------------------------------------------- Catalog
void describe('Catalog', () => {
    // Flow V4: + M31–M41 (back flip, storm time, Flow, chasms, triple / quadruple, « au ras », challenges).
    void test('41 missions in 4 tiers with unique ids and valid goals', () => {
        assert.equal(MISSIONS.length, 41);
        assert.equal(new Set(MISSIONS.map((m) => m.id)).size, 41);
        const tiers = [1, 2, 3, 4].map((t) => MISSIONS.filter((m) => m.tier === t).length);
        assert.deepEqual(tiers, [9, 15, 12, 5]);
        const flags = Object.keys(Catalog.DEFAULT_FEATURES);
        for (const mission of MISSIONS) {
            assert.ok(['run', 'cumul'].includes(mission.scope), mission.id);
            assert.ok(!mission.mode || ['libre', 'voyage'].includes(mission.mode), mission.id);
            assert.ok(
                ['count', 'max', 'distinct', 'cleanDistance', 'streak', 'sequence', 'perBiome', 'time'].includes(
                    mission.goal.eval
                ),
                mission.id
            );
            assert.ok(mission.goal.target > 0 && mission.text && mission.hint, mission.id);
            if (mission.biome) assert.ok(Catalog.biomeById(mission.biome), mission.id);
            for (const flag of mission.requires ?? []) assert.ok(flags.includes(flag), `${mission.id} ${flag}`);
            if (mission.reward) {
                const item = Catalog.cosmeticById(mission.reward);
                assert.equal(item?.source.id, mission.id, `${mission.id} reward source`);
            }
        }
        assert.ok(Object.isFrozen(required(MISSIONS[0], 'MISSIONS[0]').goal));
    });

    void test('cosmetics (~30), 29 achievements, 5 chapters, 15 memories, unlock rules', () => {
        assert.ok(COSMETICS.length >= 30);
        assert.equal(new Set(COSMETICS.map((c) => c.id)).size, COSMETICS.length);
        for (const slot of Catalog.COSMETIC_SLOTS) {
            assert.equal(
                Catalog.cosmeticById(Catalog.DEFAULT_EQUIPPED[slot as keyof typeof Catalog.DEFAULT_EQUIPPED])?.source
                    .type,
                'default'
            );
        }
        for (const item of COSMETICS.filter((c) => c.source.type === 'mission')) {
            assert.equal(Catalog.missionById(item.source.id as string)?.reward, item.id, item.id);
        }
        assert.equal(ACHIEVEMENTS.length, 29);
        assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, 29);
        for (const a of ACHIEVEMENTS) assert.ok(a.goal || a.meta, a.id);
        assert.equal(CHAPTERS.length, 5);
        assert.equal(Catalog.MEMORY_TOTAL, 15);
        assert.equal(
            CHAPTERS.reduce((sum, c) => sum + c.acts, 0),
            29
        );
        assert.deepEqual(Catalog.ORIGINAL_LEVEL_IDS, [DUNES, CANYON, OASIS, RUINS]);
        assert.ok(BIOMES.find((b) => b.levelId === LEVEL_IDS.finale)?.ending);
    });

    // Flow V2: obstacles ship with the seeded terrain. Flow V4: the V3 back flip is mapped, `reverse` is on.
    void test('shipped mechanics (obstacles since Flow V2, the back flip since Flow V4) and Voyage are ON by default', () => {
        const features = Catalog.resolveFeatures(undefined);
        for (const flag of ['grind', 'grab', 'glide', 'voyage', 'obstacles', 'reverse'])
            assert.equal(features[flag as keyof typeof features], true, flag);
        assert.deepEqual(Catalog.enabledTrickKinds(features), ['flip', 'grab', 'grind', 'cadence', 'reverse']);
        assert.deepEqual(Catalog.enabledTrickKinds(Catalog.resolveFeatures(ALL_OFF)), ['flip']);
        assert.deepEqual(Catalog.enabledTrickKinds(Catalog.resolveFeatures(ALL_ON)), [
            'flip',
            'grab',
            'grind',
            'cadence',
            'reverse',
        ]);
        const gated = MISSIONS.filter((m) => !Catalog.featuresAllow(m.requires, features)).map((m) => m.id);
        assert.deepEqual(gated, [], 'the obstacle missions M18 / M26 are revealed');
        const gatedOff = MISSIONS.filter(
            (m) => !Catalog.featuresAllow(m.requires, Catalog.resolveFeatures(ALL_OFF))
        ).map((m) => m.id);
        assert.deepEqual(gatedOff, ['M15', 'M16', 'M17', 'M18', 'M19', 'M25', 'M26', 'M29', 'M31', 'M36', 'M37']);
        assert.deepEqual(
            ACHIEVEMENTS.filter((a) => !Catalog.featuresAllow(a.requires, features)).map((a) => a.id),
            []
        );
        assert.deepEqual(
            COSMETICS.filter((c) => !Catalog.featuresAllow(c.requires, features)).map((c) => c.id),
            []
        );
    });
});
