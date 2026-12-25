// Between a run and the progression: what it earns, what is said of it, and when it is saved.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RunEvent } from '../../../Scripts/journey/meta/events.ts';
import { createTrace, recordPose } from '../../../Scripts/journey/meta/ghost-trace.ts';
import { SAVE_KEY, recordOf } from '../../../Scripts/journey/meta/save.ts';
import { createMetaBridge } from '../../../Scripts/journey/runtime/meta-bridge.ts';
import { NOTICE_INTERVAL, noticeFor } from '../../../Scripts/journey/runtime/meta-bridge/notices.ts';
import { createState, type JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { happened } from '../support/events.ts';
import { memoryStorage } from '../support/memory-storage.ts';
import { CANYON, DUNES, giveMissions } from './helpers.ts';

/** A page, open on what the browser kept. */
function visit(storage = memoryStorage()) {
    const state = createState();
    const bridge = createMetaBridge(state, storage);
    giveMissions(bridge, 'M01', 'M02', 'M03');
    bridge.flush();
    storage.writes = 0;
    return { state, storage, bridge };
}
const tell = (state: JourneyState, ...events: RunEvent[]) => {
    for (const event of events) state.events.emit(event);
};
const FLIPS = [1, 2, 3].map((t) => happened('trick', { t, x: t * 40 }));

void describe('A run and the progression', () => {
    void test('its events earn missions, and its end a report', () => {
        const { state, bridge } = visit();
        bridge.startRun(DUNES);
        tell(state, ...FLIPS);
        Object.assign(state, { x: 1234.7, runSeconds: 61.26, score: 2400, runSeed: 77 });
        const report = required(bridge.endRun(), 'report');
        assert.deepEqual(report.missions, ['Réussir 3 figures propres']);
        assert.deepEqual([report.xp.distance, report.libre?.seed], [49, 77]);
        const { score, distance, seconds } = recordOf(bridge.save, DUNES);
        assert.deepEqual([score, distance, seconds], [2400, 1234, 61.3]);
        assert.equal(bridge.endRun(), null, 'it ends once');
        const xp = bridge.save.profile.xp;
        tell(state, happened('flow:start'));
        assert.equal(bridge.save.profile.xp, xp, 'nothing counts after its end');
    });

    void test('Zen has no report', () => {
        const { state, bridge } = visit();
        state.mode = 'zen';
        bridge.startRun(DUNES);
        tell(state, ...FLIPS);
        assert.equal(bridge.endRun(), null);
        assert.equal(state.notice, null);
    });

    void test('leaving the page ends the run, and stops listening', () => {
        const { state, storage, bridge } = visit();
        bridge.startRun(DUNES);
        state.x = 600;
        bridge.dispose();
        tell(state, ...FLIPS);
        const { save } = visit(storage).bridge;
        assert.deepEqual([save.stats.runs, save.lifetime.tricks, recordOf(save, DUNES).distance], [1, 0, 600]);
    });
});

void describe('When the save is written', () => {
    void test('a visit without a run leaves nothing behind', () => {
        const storage = memoryStorage();
        const bridge = createMetaBridge(createState(), storage);
        assert.equal(bridge.progress().firstLaunch, true);
        bridge.flush();
        bridge.dispose();
        assert.equal(storage.map.size, 0);
    });

    void test('at once for what is earned, and at the end of the run', () => {
        const { state, storage, bridge } = visit();
        bridge.startRun(DUNES);
        tell(state, happened('pickup'), happened('distance'));
        assert.equal(storage.writes, 0);
        tell(state, ...FLIPS);
        assert.equal(storage.writes, 2, 'the achievement of the first flip, then the mission');
        bridge.endRun();
        assert.equal(storage.writes, 3);
        bridge.flush();
        bridge.dispose();
        assert.equal(storage.writes, 3, 'and not again while nothing changes');
        const saved = JSON.parse(storage.getItem(SAVE_KEY) ?? '') as { missions: { done: string[] } };
        assert.deepEqual(saved.missions.done, ['M01']);
    });

    void test('when the tab is hidden, with what was counted since', () => {
        const { state, storage, bridge } = visit();
        bridge.startRun(DUNES);
        tell(state, happened('grind:joint'), happened('gap:clear'));
        assert.equal(storage.writes, 0);
        bridge.flush();
        assert.equal(storage.writes, 1);
    });
});

void describe('What the player is told', () => {
    void test('one thing at a time, and no more than three waiting', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const { state, bridge } = visit();
        const said = () => {
            const text = state.notice;
            state.notice = null;
            return text;
        };
        bridge.startRun(DUNES);
        tell(
            state,
            ...FLIPS,
            happened('flow:start'),
            happened('trick', { direction: 'back' }),
            happened('trick', { turns: 3 })
        );
        assert.equal(said(), 'Succès · Premier envol');
        t.mock.timers.tick(NOTICE_INTERVAL - 1);
        assert.equal(said(), null);
        t.mock.timers.tick(1);
        const first = said();
        const others = [1, 2, 3].map(() => {
            t.mock.timers.tick(NOTICE_INTERVAL);
            return said();
        });
        assert.ok([first, ...others.slice(0, 2)].every((text) => /^(Succès|Nouvel objet) · /.test(text ?? '')));
        assert.equal(others[2], null);
        tell(state, happened('gap:clear', { close: true }), happened('grind:end', { length: 30 }));
        assert.equal(said(), 'Succès · Fil d’argent', 'at once when nothing was said for a while');
    });

    void test('nothing more once the run is over: the report tells it', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const { state, bridge } = visit();
        bridge.startRun(DUNES);
        tell(state, ...FLIPS);
        bridge.endRun();
        state.notice = null;
        t.mock.timers.tick(NOTICE_INTERVAL * 5);
        assert.equal(state.notice, null);
    });

    void test('the Voyage shows no number, and tells its memories and its chapters itself', () => {
        const mission = { kind: 'mission', name: 'Trois saltos', xp: 100, echo: false } as const;
        assert.equal(noticeFor(mission, 'libre'), 'Mission accomplie · +100 XP');
        assert.equal(noticeFor({ ...mission, xp: 50, echo: true }, 'libre'), 'Écho accompli · +50 XP');
        assert.equal(noticeFor(mission, 'voyage'), 'Mission accomplie');
        assert.equal(noticeFor({ kind: 'cosmetic', name: 'Grès' }, 'voyage'), 'Nouvel objet · Grès');
        assert.equal(
            noticeFor({ kind: 'biome', name: 'Les arches de lune' }, 'voyage'),
            'Un horizon s’ouvre · Les arches de lune'
        );
        assert.equal(noticeFor({ kind: 'epilogue' }, 'voyage'), 'Tous les souvenirs · épilogue');
        assert.deepEqual(
            [noticeFor({ kind: 'memory' }, 'voyage'), noticeFor({ kind: 'chapter' }, 'voyage')],
            [null, null]
        );
    });
});

void describe('What the page asks for', () => {
    void test('another mission, but not during a run', () => {
        const { bridge } = visit();
        const ids = () => bridge.progress().missions.map(({ id }) => id);
        bridge.swapMission('M02');
        const [first, second, third] = ids();
        assert.deepEqual([first, third], ['M01', 'M03']);
        assert.notEqual(second, 'M02');
        bridge.startRun(DUNES);
        bridge.swapMission('M01');
        assert.equal(ids()[0], 'M01');
    });

    void test('a cosmetic to wear', () => {
        const { bridge, storage } = visit();
        bridge.save.cosmetics.owned.push('S2');
        bridge.equip('S2');
        const worn = visit(storage)
            .bridge.collection()
            .cosmetics.filter(({ equipped }) => equipped);
        assert.deepEqual(
            worn.map(({ id }) => id),
            ['S2', 'B0', 'T0', 'O0']
        );
    });
});

void describe('Ghost of the best run', () => {
    function race({ state, bridge }: ReturnType<typeof visit>, seed: number, score: number, x: number) {
        bridge.startRun(DUNES);
        const trace = createTrace(200);
        for (let t = 0; t <= 10; t += 0.1) recordPose(trace, t, (x * t) / 10, 1, 0);
        Object.assign(state, { runSeed: seed, score, x, ghostTrace: trace });
        bridge.endRun();
    }

    void test('stored with the record, it comes back on the same terrain only', () => {
        const page = visit();
        const { bridge } = page;
        assert.deepEqual(bridge.ghostPlan(DUNES, 111), { ghost: null, flag: 'best', flagX: 0 });
        race(page, 111, 9000, 1800);
        const plan = bridge.ghostPlan(DUNES, 111);
        assert.deepEqual([plan.flag, plan.flagX, plan.ghost?.seed], ['record', plan.ghost?.distance, 111]);
        assert.deepEqual(bridge.ghostPlan(DUNES, 222), { ghost: null, flag: 'best', flagX: 1800 });
        assert.equal(bridge.ghostPlan(CANYON, 111).ghost, null);
        race(page, 333, 100, 2500);
        assert.deepEqual(bridge.ghostPlan(DUNES, 333), { ghost: null, flag: 'best', flagX: 2500 });
        assert.equal(bridge.ghostPlan(DUNES, 111).ghost?.seed, 111, 'the record has not moved');
    });

    void test('without room for it, the record stays, without its ghost', () => {
        const page = visit();
        page.storage.setItem = () => {
            throw new Error('QuotaExceededError');
        };
        race(page, 111, 9000, 1800);
        const { score, ghost } = recordOf(page.bridge.save, DUNES);
        assert.deepEqual([score, ghost], [9000, false]);
        assert.equal(page.bridge.ghostPlan(DUNES, 111).ghost, null);
    });
});
