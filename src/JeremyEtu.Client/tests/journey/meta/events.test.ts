import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createEventBus } from '../../../Scripts/journey/meta/events.ts';
import { happened } from '../support/events.ts';
import { required } from '../../../Scripts/shared/required.ts';

void describe('Events of a run', () => {
    void test('everyone hears every event, in the order they came to listen', () => {
        const bus = createEventBus();
        const heard: string[] = [];
        bus.listen((event) => heard.push(`first ${event.type}`));
        bus.listen((event) => heard.push(`second ${event.type}`));
        bus.emit(happened('trick'));
        bus.emit(happened('pickup'));
        assert.deepEqual(heard, ['first trick', 'second trick', 'first pickup', 'second pickup']);
    });

    void test('a listener can stop itself, and another one, while an event is told', () => {
        const bus = createEventBus();
        const heard: string[] = [];
        const stopFirst = bus.listen(() => {
            heard.push('first');
            stopFirst();
            stopSecond();
        });
        const stopSecond = bus.listen(() => heard.push('second'));
        bus.listen(() => heard.push('third'));
        bus.emit(happened('landing'));
        bus.emit(happened('landing'));
        assert.deepEqual(heard, ['first', 'third', 'third']);
    });

    void test('one that fails is reported, and stops neither the run nor the others', (t) => {
        const report = t.mock.method(globalThis, 'queueMicrotask', () => {});
        const bus = createEventBus();
        const heard: string[] = [];
        bus.listen(() => {
            throw new Error('boom');
        });
        bus.listen((event) => heard.push(event.type));
        bus.emit(happened('landing'));
        assert.deepEqual(heard, ['landing']);
        const [rethrow] = required(report.mock.calls[0], 'report').arguments as unknown as [() => void];
        assert.throws(rethrow, /boom/);
    });
});
