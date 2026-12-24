import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutShift, startVitals } from '../../Scripts/site/vitals.ts';
import type { Report } from '../../Scripts/site/vitals.ts';

type Seen = (list: { getEntries: () => { startTime: number }[] }) => void;
type Shift = Parameters<typeof layoutShift>[0][number];
const shift = (startTime: number, value: number, hadRecentInput = false) =>
    ({ startTime, value, hadRecentInput }) as Shift;

void test('the layout is judged on its worst group of shifts', () => {
    assert.equal(layoutShift([]), 0);
    assert.equal(layoutShift([shift(0, 0.25), shift(900, 0.25), shift(3000, 0.4)]), 0.5);
    assert.equal(layoutShift([shift(0, 0.5, true)]), 0, 'a shift that follows a click is expected');
    // Six shifts in the first five seconds, then a new group.
    assert.equal(layoutShift(Array.from({ length: 8 }, (_, index) => shift(index * 900, 0.125))), 0.75);
});

void test('a page prepared in advance counts from the moment that it is shown', (context) => {
    const navigation = { activationStart: 0 };
    let paint: Seen = () => assert.fail('nobody looks at the paint');
    class Observer {
        static readonly supportedEntryTypes = ['largest-contentful-paint'];
        constructor(seen: Seen) {
            paint = seen;
        }
        observe() {}
    }
    context.mock.property(globalThis, 'PerformanceObserver', Observer as unknown as typeof PerformanceObserver);
    context.mock.method(performance, 'getEntriesByType', () => [navigation]);

    const reports: Parameters<Report>[] = [];
    startVitals((...report) => reports.push(report));
    // The script started while the page was still hidden: the browser gives the moment afterwards.
    navigation.activationStart = 2300;
    paint({ getEntries: () => [{ startTime: 2380 }] });

    assert.deepEqual(reports.at(-1), ['lcp', { value: 80, good: true }]);
    assert.deepEqual(reports.slice(0, 2), [
        ['cls', null],
        ['inp', null],
    ]);
});
