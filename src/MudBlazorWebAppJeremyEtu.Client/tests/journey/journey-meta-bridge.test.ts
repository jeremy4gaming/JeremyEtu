// H2-008 — MetaBridge: run lifecycle, throttling, notices, commands and Voyage through the bridge (R2).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { createEventBus } from '../../Scripts/journey/meta/Events.ts';
import type { Payload } from '../../Scripts/journey/meta/Progression.ts';
import { LEGACY_BEST_PREFIX, SAVE_KEY, createMemoryStorage } from '../../Scripts/journey/meta/Save.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { MetaBridgeOptions, MetaTarget, TimerHandle } from '../../Scripts/journey/runtime/MetaBridge.ts';
import { DUNES, forceMissions, now } from './journey-meta-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

// ---------------------------------------------------------------- MetaBridge (R2)
void describe('MetaBridge', async () => {
    const { createMetaBridge, LIVE_FEATURES, NOTICE_INTERVAL, SAVE_INTERVAL } =
        await import('../../Scripts/journey/runtime/MetaBridge.ts');

    // Fake clock + timers + event target; a counting storage.
    function harness(options: { initial?: Record<string, unknown>; bridge?: MetaBridgeOptions } = {}) {
        let clock = 0,
            nextId = 1;
        const timers = new Map<number, { fn: () => void; at: number }>();
        const listeners = new Map<string, () => void>();
        const target: MetaTarget = {
            addEventListener: (type, fn) => listeners.set(type, fn),
            removeEventListener: (type) => listeners.delete(type),
        };
        const storage = createMemoryStorage(options.initial ?? {});
        let writes = 0;
        const setItem = storage.setItem;
        storage.setItem = (key: string, value: unknown) => {
            if (key === SAVE_KEY) writes++;
            setItem(key, value);
        };
        const metas: unknown[] = [],
            notices: { message: string; at: number }[] = [];
        const state = {
            events: createEventBus(),
            level: { id: DUNES },
            x: 2,
            score: 0,
            coins: 0,
            mastery: 0,
            finalCombo: null,
            mode: 'libre',
        } as unknown as JourneyState & { events: ReturnType<typeof createEventBus> };
        const bridge = createMetaBridge(state, {
            storage,
            target,
            clock: now,
            random: () => 0.25,
            now: () => clock,
            setTimeout: (fn, ms) => {
                const id = nextId++;
                timers.set(id, { fn, at: clock + ms });
                return id as unknown as TimerHandle;
            },
            clearTimeout: (id) => {
                timers.delete(id as unknown as number);
            },
            onMeta: (snap) => metas.push(snap),
            onNotice: (message) => notices.push({ message, at: clock }),
            ...options.bridge,
        });
        const advance = (ms: number) => {
            const deadline = clock + ms;
            for (;;) {
                const due = [...timers].filter(([, t]) => t.at <= deadline).sort((a, b) => a[1].at - b[1].at)[0];
                if (!due) break;
                timers.delete(due[0]);
                clock = due[1].at;
                due[1].fn();
            }
            clock = deadline;
        };
        const report = (reason?: string) => {
            const result = bridge.endRun(reason);
            assert.ok(result);
            return result;
        };
        return {
            state,
            bridge,
            report,
            storage,
            metas,
            notices,
            listeners,
            advance,
            writes: () => writes,
            emit: (t: string, p: unknown) => state.events.emit(t, p),
        };
    }
    const flip = (t: number, x: number) => ({
        kind: 'flip',
        turns: 1,
        route: 'ground',
        inPassage: false,
        points: 250,
        multiplier: 1,
        t,
        x,
    });

    void test('subscribes to state.events, enables grind/grab/glide/voyage, run lifecycle returns a report', () => {
        const h = harness();
        const { grind, grab, glide, voyage, obstacles, reverse } = h.bridge.model.features;
        assert.deepEqual({ grind, grab, glide, voyage, obstacles, reverse }, LIVE_FEATURES);
        assert.deepEqual([obstacles, reverse], [true, true]);
        assert.equal(h.state.events.listenerCount('*'), 1);
        const seen: unknown[] = [];
        h.state.events.on('run:start', (p) => seen.push(['start', (p as Payload)['mode'], (p as Payload)['levelId']]));
        h.state.events.on('run:end', (p) => seen.push(['end', (p as Payload)['reason'], (p as Payload)['distance']]));
        forceMissions(h.bridge.model, ['M01', 'M02', 'M03']);
        h.bridge.startRun('libre', DUNES);
        assert.equal(h.bridge.inRun, true);
        for (let i = 0; i < 3; i++) h.emit('trick', flip(i, 100 + i));
        h.state.x = 1234.7;
        h.state.mastery = 1;
        const report = h.report();
        assert.deepEqual(seen, [
            ['start', 'libre', DUNES],
            ['end', 'quit', 1234],
        ]);
        assert.equal(report.distance, 1234);
        assert.deepEqual(report.completedMissions, ['M01']);
        assert.equal(report.xp['mastery'], 20);
        assert.equal(report.xp['distance'], 49);
        assert.equal(h.bridge.endRun(), null, 'endRun is idempotent');
        assert.equal(h.bridge.snapshot().profile.xp, report.xpAfter);
    });

    void test('saves are throttled to ≤1/s, in-run only on important effects, flushed on pagehide', () => {
        const h = harness();
        forceMissions(h.bridge.model, ['M01', 'M02', 'M03']);
        h.bridge.startRun('libre', DUNES);
        h.emit('pickup', { kind: 'guide', route: null, points: 50, inChain: false, act: 0, t: 1, x: 20 });
        h.advance(5000);
        assert.equal(h.writes(), 0, 'plain progress never writes during a run');
        for (let i = 0; i < 3; i++) h.emit('trick', flip(2 + i, 50 + i)); // M01 complete + A01
        assert.equal(h.writes(), 1, 'mission completion saves at once');
        h.bridge.endRun();
        assert.equal(h.writes(), 1, 'run end within 1 s waits for the throttle');
        h.advance(SAVE_INTERVAL - 1);
        assert.equal(h.writes(), 1);
        h.advance(1);
        assert.equal(h.writes(), 2);
        const saved = JSON.parse(h.storage.getItem(SAVE_KEY) as string);
        assert.equal(saved.stats.runs, 1);
        assert.ok(Number(h.storage.getItem(LEGACY_BEST_PREFIX + DUNES)) >= 0);
        h.bridge.startRun('libre', DUNES);
        h.emit('pickup', { kind: 'guide', route: null, points: 50, inChain: false, act: 0, t: 1, x: 20 });
        h.bridge.model.dirty = true;
        h.listeners.get('pagehide')?.();
        assert.equal(h.writes(), 3, 'pagehide flushes synchronously');
    });

    void test('notices ≤1 per 4 s, queue capped, dropped at run end; onMeta throttled', () => {
        const h = harness();
        forceMissions(h.bridge.model, ['M01', 'M02', 'M03']);
        h.bridge.startRun('libre', DUNES);
        const baseMeta = h.metas.length;
        // Same step burst: M01 complete + first-trick achievement(s) + progress ticks.
        for (let i = 0; i < 6; i++) h.emit('trick', flip(i, 10 + i));
        for (let i = 0; i < 2; i++)
            h.emit('route:enter', { route: 'skyway', act: i, via: 'ramp', t: 7 + i, x: 300 + i });
        h.advance(100);
        assert.ok(h.metas.length - baseMeta <= 1, 'onMeta is throttled during the run');
        assert.equal(h.notices.length, 1, 'one notice at once, the rest queued');
        h.advance(NOTICE_INTERVAL * 5);
        assert.ok(
            h.notices.length >= 2 && h.notices.length <= 3,
            `queued notices: ${h.notices.map((n) => n.message).join(',')}`
        );
        const times = h.notices.map((n) => n.at);
        for (let i = 1; i < times.length; i++) {
            const spacing = required(times[i], `times[${i}]`) - required(times[i - 1], `times[${i - 1}]`);
            assert.ok(spacing >= NOTICE_INTERVAL, `notice spacing ${spacing}`);
        }
        h.bridge.endRun();
        const count = h.notices.length;
        h.emit('trick', flip(40, 400));
        h.advance(NOTICE_INTERVAL * 3);
        assert.equal(h.notices.length, count, 'no notice outside a run');
        assert.equal((h.metas.at(-1) as { inRun: boolean }).inRun, false, 'run end pushes meta immediately');
    });

    void test('Zen is inert through the bridge and never notifies', () => {
        const h = harness();
        h.bridge.startRun('zen', DUNES);
        for (let i = 0; i < 5; i++) h.emit('trick', flip(i, 10 + i));
        h.advance(NOTICE_INTERVAL * 3);
        h.state.x = 3000;
        const report = h.report();
        assert.equal(report.mode, 'zen');
        assert.equal(report.xp['total'], 0);
        assert.equal(h.notices.length, 0);
        assert.equal(h.bridge.model.save.libre.best[DUNES] ?? 0, 0);
    });

    void test('commands: swapMission by id, equip, setFlag; refused mid-run; dispose ends the run and unsubscribes', () => {
        const h = harness();
        const first = required(h.bridge.snapshot().missions[0], 'missions[0]').id;
        const swapped = h.bridge.swapMission(first);
        assert.equal(swapped.ok, true);
        assert.equal(
            required((h.metas.at(-1) as { missions: { id: string }[] }).missions[0], 'missions[0]').id,
            swapped.id
        );
        assert.equal(h.bridge.swapMission('nope').ok, false);
        assert.equal(h.bridge.equip('scarf', 'S0'), true);
        assert.equal(h.bridge.equip('scarf', 'S9'), false, 'not owned');
        assert.equal(h.bridge.setFlag('voyage', true), true);
        assert.equal(h.bridge.snapshot().features.voyage, true);
        assert.equal(h.bridge.setFlag('bogus', true), false);
        h.bridge.startRun('libre', DUNES);
        assert.equal(h.bridge.swapMission(0).ok, false);
        assert.equal(h.bridge.setFlag('reverse', false), false, 'refused mid-run');
        h.state.x = 600;
        h.bridge.dispose();
        assert.equal(h.state.events.listenerCount('*'), 0);
        assert.equal(h.listeners.size, 0);
        assert.equal(
            JSON.parse(h.storage.getItem(SAVE_KEY) as string).stats.runs,
            1,
            'dispose finishes and flushes the run'
        );
        h.bridge.dispose();
    });

    void test('Voyage through the bridge: start chapter from state.voyage, chapter saved mid-run, arrival flag, snapshot', () => {
        const h = harness();
        assert.equal(h.bridge.snapshot().story.enabled, true);
        h.state.mode = 'voyage';
        h.state.voyage = { chapterIndex: 0, startChapter: 'ch1' };
        const seen: unknown[] = [];
        h.state.events.on('run:start', (p) =>
            seen.push([(p as Payload)['mode'], (p as Payload).chapterId, (p as Payload)['levelId']])
        );
        assert.deepEqual(h.bridge.startRun('voyage', DUNES), { mode: 'voyage', levelId: DUNES, chapterId: 'ch1' });
        assert.deepEqual(seen, [['voyage', 'ch1', DUNES]]);
        const writes = h.writes();
        h.emit('chapter:end', { chapterId: 'ch1', memories: [true, false, false], seconds: 95, t: 95, x: 1202 });
        assert.ok(h.writes() > writes, 'chapter progress is saved mid-run');
        h.advance(NOTICE_INTERVAL * 4);
        const messages = h.notices.map((n) => n.message);
        // The story layer voices chapters and memories; the bridge only adds words, never numbers.
        assert.ok(!messages.some((m) => /CHAPITRE|SOUVENIR/.test(m)), messages.join(' | '));
        assert.ok(messages.includes("UN HORIZON S'OUVRE · LES FALAISES ROSES"), messages.join(' | '));
        assert.ok(
            messages.every((m) => !/\d/.test(m)),
            `Voyage notices carry no numbers: ${messages.join(' | ')}`
        );
        h.state.voyageArrived = true;
        const report = h.report();
        assert.equal(report.reason, 'arrival', "'quit' is upgraded when state.voyageArrived");
        const chapters = h.bridge.snapshot().story.chapters;
        const [chapter, nextChapter] = [required(chapters[0], 'chapters[0]'), required(chapters[1], 'chapters[1]')];
        assert.deepEqual([chapter.completed, chapter.bestSeconds, nextChapter.unlocked], [true, 95, true]);
        assert.equal(h.bridge.resetStory(), true);
        assert.equal(h.bridge.isChapterUnlocked('ch2'), false);
    });

    void test('external run:end (e.g. arrival) finishes the run; endRun then returns that report', () => {
        const h = harness();
        h.bridge.startRun('libre', DUNES);
        h.emit('run:end', {
            reason: 'arrival',
            distance: 900,
            score: 0,
            coins: 0,
            seconds: 60,
            mastery: 0,
            bestBank: { multiplier: 0, points: 0 },
            t: 60,
            x: 900,
        });
        assert.equal(h.bridge.inRun, false);
        const report = h.report();
        assert.equal(report.reason, 'arrival');
        assert.equal(report.distance, 900);
        assert.equal(h.bridge.endRun(), null);
    });
});
