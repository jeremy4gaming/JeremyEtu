// The three measures that Google ranks a page with, taken during this visit. The library that everyone uses
// (web-vitals) also follows the pages kept in memory; one visit is enough here.
export interface Vital {
    /** Milliseconds, or a score without unit for the layout. */
    value: number;
    good: boolean;
}

export type Report = (name: 'lcp' | 'cls' | 'inp', vital: Vital | null) => void;

interface LayoutShift extends PerformanceEntry {
    value: number;
    hadRecentInput: boolean;
}

const PAUSE = 1000;
const LONGEST_WINDOW = 5000;

/** The worst group of shifts: those less than a second apart, over five seconds at most. */
export function layoutShift(entries: readonly LayoutShift[]) {
    let worst = 0;
    let sum = 0;
    let [start, last] = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const { startTime, value, hadRecentInput } of entries) {
        if (hadRecentInput) continue;
        if (startTime - last > PAUSE || startTime - start > LONGEST_WINDOW) [start, sum] = [startTime, 0];
        last = startTime;
        sum += value;
        worst = Math.max(worst, sum);
    }
    return worst;
}

function observe(type: string, seen: (entries: PerformanceEntry[]) => void) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return false;
    // The clicks shorter than 16 ms are not reported: they are all good.
    const options: PerformanceObserverInit & { durationThreshold: number } = {
        type,
        buffered: true,
        durationThreshold: 16,
    };
    new PerformanceObserver((list) => seen(list.getEntries())).observe(options);
    return true;
}

/** A page prepared in advance only counts from the moment that it is shown, which this script does not know when it starts. */
function shownAt() {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return navigation?.activationStart ?? 0;
}

export function startVitals(report: Report) {
    const paint = observe('largest-contentful-paint', (entries) => {
        const value = Math.max(0, (entries.at(-1)?.startTime ?? 0) - shownAt());
        report('lcp', { value, good: value <= 2500 });
    });
    if (!paint) report('lcp', null);

    const shifts: LayoutShift[] = [];
    const layout = observe('layout-shift', (entries) => {
        shifts.push(...(entries as LayoutShift[]));
        const value = layoutShift(shifts);
        report('cls', { value, good: value <= 0.1 });
    });
    report('cls', layout ? { value: 0, good: true } : null);

    let slowest = 0;
    const answers = observe('event', (entries) => {
        for (const entry of entries as PerformanceEventTiming[]) {
            if (entry.interactionId) slowest = Math.max(slowest, entry.duration);
        }
        if (slowest) report('inp', { value: slowest, good: slowest <= 200 });
    });
    if (!answers) report('inp', null);
}
