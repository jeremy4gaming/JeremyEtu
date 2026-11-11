// H2-008 — pure meta progression: determinism of the bus integration and the per-event cost guard.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { ANY, createEventBus } from '../../Scripts/journey/meta/Events.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import type { Payload } from '../../Scripts/journey/meta/Progression.ts';
import { createDefaultSave } from '../../Scripts/journey/meta/Save.ts';
import { ALL_ON, DUNES, bank, model, now, start, trick, withLevel } from './journey-meta-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void describe('Progression — determinism and integration with the bus', () => {
    function scriptedRun(seed: number) {
        const bus = createEventBus();
        const m = model({}, createDefaultSave({ now, seed }));
        const effects: string[] = [];
        bus.on(ANY, (payload, type) => {
            for (const e of P.applyEvent(m, type, payload as Payload))
                effects.push(
                    e.kind === 'runReport' ? 'report' : `${e.kind}:${typeof e['id'] === 'string' ? e['id'] : ''}`
                );
        });
        const emit = (type: string, payload: unknown) => bus.emit(type, payload);
        emit('run:start', { mode: 'libre', levelId: DUNES, chapterId: null, t: 0, x: 2 });
        for (let i = 0; i < 12; i++) {
            const t = i * 5,
                x = 60 + i * 100;
            emit('landing', {
                kind: 'clean',
                route: 'ground',
                turns: 1 + (i % 3),
                tricks: 1,
                airTime: 1.2,
                enteredSkyway: false,
                t,
                x,
            });
            emit('trick', {
                kind: 'flip',
                turns: 1 + (i % 3),
                route: i % 2 ? 'skyway' : 'ground',
                inPassage: false,
                points: 250,
                multiplier: 1,
                t,
                x,
            });
            emit('pickup', {
                kind: 'guide',
                route: null,
                points: 50,
                inChain: true,
                act: Math.floor(x / 240),
                t,
                x: x + 1,
            });
            emit('combo:bank', {
                points: 700,
                multiplier: 1 + (i % 5),
                links: 6,
                tricks: 2,
                final: false,
                t: t + 2,
                x: x + 30,
            });
            emit('distance', { meters: (i + 1) * 100, t: t + 3, x: x + 40 });
        }
        emit('run:end', {
            reason: 'quit',
            distance: 1250,
            score: 1,
            coins: 12,
            seconds: 70,
            mastery: 1,
            bestBank: { multiplier: 5, points: 1 },
            t: 70,
            x: 1250,
        });
        return { effects, save: structuredClone(m.save) };
    }

    void test('same seed + same event script = same effects and save', () => {
        const a = scriptedRun(99),
            b = scriptedRun(99);
        assert.deepEqual(a.effects, b.effects);
        assert.deepEqual(a.save, b.save);
        assert.ok(a.effects.includes('report'));
        assert.ok(a.effects.indexOf('achievement:A01') < a.effects.indexOf('achievement:A02'));
    });

    void test('benchmark guard: 60k events with 3 missions + achievements stay far below a frame budget', () => {
        const m = model({ features: ALL_ON }, withLevel(12));
        start(m);
        const payloads = [
            trick(1, 10)[1],
            bank(1, 20, 2)[1],
            { meters: 100, t: 1, x: 100 },
            { kind: 'guide', route: null, points: 50, inChain: false, act: 0, t: 1, x: 30 },
        ];
        const types = ['trick', 'combo:bank', 'distance', 'pickup'];
        const began = performance.now();
        for (let i = 0; i < 60_000; i++) {
            const slot = i & 3;
            P.applyEvent(m, required(types[slot], 'types[slot]'), required(payloads[slot], 'payloads[slot]'));
        }
        const perEvent = (performance.now() - began) / 60_000;
        assert.ok(perEvent < 0.05, `${(perEvent * 1000).toFixed(2)} µs/event`);
    });
});
