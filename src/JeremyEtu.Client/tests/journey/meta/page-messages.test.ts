// What the engine says to its page: tests/shared/journey/ has one example of each message, made here by the real code.
// The tests of the page read the same files, strictly (JourneyMessages.cs): a field that changes on one side only fails
// there. After a change that is wanted: npm run messages:write
import { describe, mock, test } from 'node:test';
import type { getCollection, getSettings, initialize } from '../../../Scripts/entries/journey.ts';
import { extendCombo } from '../../../Scripts/journey/combo.ts';
import { CHAPTERS } from '../../../Scripts/journey/meta/catalog.ts';
import { challengeEvent } from '../../../Scripts/journey/meta/challenges.ts';
import type { RunEvent } from '../../../Scripts/journey/meta/events.ts';
import { createTrace, recordPose } from '../../../Scripts/journey/meta/ghost-trace.ts';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import { runSummary, type RunEndReason } from '../../../Scripts/journey/runtime/hud/summary.ts';
import { createMetaBridge } from '../../../Scripts/journey/runtime/meta-bridge.ts';
import { readSettings } from '../../../Scripts/journey/runtime/settings/stored.ts';
import { freshRun } from '../../../Scripts/journey/runtime/simulation/run.ts';
import { createState } from '../../../Scripts/journey/runtime/state.ts';
import { createSequence } from '../../../Scripts/journey/sequence.ts';
import { happened } from '../support/events.ts';
import { levelIds, readLevel } from '../support/level-files.ts';
import { memoryStorage } from '../support/memory-storage.ts';
import { challengesOf } from './challenge-helpers.ts';
import { DUNES, giveMissions } from './helpers.ts';

const folder = new URL('../../../../../tests/shared/journey/', import.meta.url);
const landscapes = await Promise.all(levelIds.map(readLevel));

/** One player, from their first visit to the end of the Voyage. */
function examples() {
    const storage = memoryStorage();
    mock.method(crypto, 'getRandomValues', (values: Uint32Array) => values.fill(2026));
    const state = createState();
    const bridge = createMetaBridge(state, storage);
    mock.restoreAll();
    state.metaBridge = bridge;

    const menus = (progress = bridge.progress()) =>
        ({
            levels: landscapes.map(({ id, name, subtitle, difficulty, accentColor }) => ({
                id,
                name,
                subtitle,
                difficulty,
                accentColor,
            })),
            progress,
        }) satisfies Awaited<ReturnType<typeof initialize>>;

    function start(mode: RunMode, seed = 0) {
        Object.assign(state, freshRun(), { mode, runSeed: seed, finished: false });
        bridge.startRun(DUNES);
    }
    function tell(...events: RunEvent[]) {
        for (const event of events) {
            state.events.emit(event);
            if (state.challenges) challengeEvent(state.challenges, event);
        }
    }
    const pause = () => runSummary(state, null);
    function end(reason: RunEndReason) {
        state.finished = true;
        return runSummary(state, { reason, report: bridge.endRun(), progress: bridge.progress() });
    }

    const firstVisit = menus();

    // A first run of Libre: nothing to beat.
    giveMissions(bridge, 'M01', 'M02', 'M03');
    start('libre', 77);
    state.challenges = challengesOf('C09', 'C02', 'C41');
    Object.assign(state, { x: 900, score: 1450, runSeconds: 58, coins: 6 });
    const libreFirst = end('quit');

    // A second one, paused with a chain at stake, then caught by the storm.
    start('libre', 991);
    state.challenges = challengesOf('C01', 'C17', 'C30');
    tell(...[1, 2, 3].map((t) => happened('trick', { t })), happened('flow:start'), happened('gap:clear'));
    extendCombo(state.combo, 6, 120);
    Object.assign(state, { x: 1234, score: 4200, runSeconds: 74, coins: 18 });
    const pauseLibre = pause();
    tell(happened('flow:start'), happened('trick', { turns: 2, direction: 'back', t: 90 }));
    Object.assign(state, {
        x: 2100,
        score: 8640,
        runSeconds: 131.2,
        coins: 31,
        bestCombo: 4,
        finalCombo: { multiplier: 3, points: 360, links: 6, tricks: 2 },
        runStats: { bestTrick: { name: 'Double salto arrière', turns: 2, points: 900 }, closeCalls: 4, perfects: 5 },
        ghostTrace: createTrace(2),
    });
    state.flow.count = 2;
    for (const t of [0, 0.1]) if (state.ghostTrace) recordPose(state.ghostTrace, t, t * 21_000, 1, 0);
    const libre = end('storm');

    start('zen');
    Object.assign(state, { x: 800, runSeconds: 700 });
    const zen = end('quit');

    // The Voyage, up to the middle of its second chapter.
    state.sequence = createSequence(CHAPTERS, new Map(landscapes.map((level) => [level.id, level])));
    const memory = (chapterId: string, index: number) =>
        happened('memory:found', { chapterId, index, memoryId: `${chapterId}-${index}` });
    const arrival = (chapterId: string, t: number) => happened('chapter:end', { chapterId, t });
    start('voyage');
    tell(memory('ch1', 0), memory('ch1', 2), arrival('ch1', 130), memory('ch2', 1));
    Object.assign(state, { x: 1900, score: 3000, runSeconds: 190.5, coins: 40 });
    const pauseVoyage = pause();
    const halt = end('quit');

    // Later, with missions of each kind: long, idle, of one landscape, done once already.
    giveMissions(bridge, 'M30', 'M09', 'M14');
    Object.assign(bridge.save.missions, {
        active: bridge.save.missions.active.map((mission, index) => ({
            ...mission,
            idleRuns: index === 1 ? 3 : 0,
            echo: index === 2,
        })),
        cumul: { M30: { progress: 2, set: [] } },
    });
    const laterVisit = menus({ ...bridge.progress(), firstLaunch: false });
    const collection = bridge.collection() satisfies ReturnType<typeof getCollection>;

    // From there to its end.
    start('voyage');
    for (const { id, memories } of CHAPTERS)
        tell(...Array.from({ length: memories }, (_, index) => memory(id, index)), arrival(id, 120));
    Object.assign(state, { x: state.sequence.length - 1, score: 9000, runSeconds: 620, coins: 88 });
    const end5 = end('arrival');

    const settings = readSettings({
        sound: false,
        volumes: { master: 80, music: 60, sfx: 40, ambient: 20 },
        touchButton: 'left',
        reducedMotion: 'on',
        lastMode: 'zen',
        lastLevel: DUNES,
        lastChapter: 'ch2',
        premiseSeen: true,
        textSize: 125,
        hudContrast: 'high',
        palette: 'colorblind',
        subtitleSize: 'l',
        jumpMode: 'toggle',
        graphics: 'reduced',
    }) satisfies ReturnType<typeof getSettings>;

    return {
        'first-visit': firstVisit,
        'later-visit': laterVisit,
        collection,
        settings,
        'pause-libre': pauseLibre,
        'pause-voyage': pauseVoyage,
        'end-libre-first': libreFirst,
        'end-libre': libre,
        'end-zen': zen,
        'end-voyage-halt': halt,
        'end-voyage-arrival': end5,
    };
}

void describe('Messages of the engine to its page', () => {
    const inFile = { serializers: [(message: unknown) => `${JSON.stringify(message, null, 4)}\n`] };
    for (const [name, message] of Object.entries(examples()))
        void test(name, (t) => {
            t.assert.fileSnapshot(message, new URL(`${name}.json`, folder).pathname, inFile);
        });
});
