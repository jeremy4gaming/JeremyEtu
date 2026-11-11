// H2-008 — pure meta progression: unlocks (biomes, level cosmetics), Voyage chapters and the continuous descent (R2b).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import { createMemoryStorage, LEGACY_BEST_PREFIX } from '../../Scripts/journey/meta/Save.ts';
import {
    ALL_OFF,
    CANYON,
    CHAPTERS,
    DUNES,
    LEVEL_IDS,
    OASIS,
    RUINS,
    end,
    feed,
    forceMissions,
    load,
    model,
    now,
    start,
    withLevel,
} from './journey-meta-helpers.ts';
import type { GameEvent } from './journey-meta-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void describe('Progression — unlocks', () => {
    void test('biomes: 1200 m in one run in the previous biome, openAll, never removed', () => {
        const m = model();
        assert.deepEqual(m.save.unlocks.biomes, [DUNES]);
        assert.equal(m.save.unlocks.biomes.includes(CANYON), false);
        start(m, 'libre', DUNES);
        const report = end(m, { distance: 1199 });
        assert.deepEqual(report.biomes, []);
        start(m, 'libre', DUNES);
        assert.deepEqual(end(m, { distance: 1250 }).biomes, [CANYON]);
        start(m, 'zen', CANYON);
        end(m, { distance: 5000 });
        assert.deepEqual(m.save.unlocks.biomes, [DUNES, CANYON], 'Zen never unlocks');
        assert.equal(P.setOption(m, 'openAll', false), false);
        const xp = m.save.profile.xp;
        assert.equal(P.setOption(m, 'openAll', true), true);
        assert.deepEqual(m.save.unlocks.biomes, Catalog.ORIGINAL_LEVEL_IDS);
        assert.ok(!m.save.unlocks.biomes.includes(LEVEL_IDS.finale), 'finale stays story-exclusive');
        assert.equal(m.save.profile.xp, xp, 'openAll grants no XP');
    });

    void test('grandfathering: a legacy best unlocks that biome and every earlier one', () => {
        const storage = createMemoryStorage({ [LEGACY_BEST_PREFIX + OASIS]: '90' });
        const loaded = load(storage, { now });
        assert.equal(loaded.status, 'migrated');
        const m = model({}, loaded.save);
        assert.deepEqual(m.save.unlocks.biomes, [DUNES, CANYON, OASIS]);
    });

    void test('level cosmetics, previewed sources, equip validation, unseen tracking', () => {
        const m = model({}, withLevel(4));
        assert.ok(['S2', 'B2', 'S3'].every((id) => m.save.cosmetics.owned.includes(id)));
        assert.ok(!m.save.cosmetics.owned.includes('S4'));
        assert.equal(P.equip(m, 'scarf', 'S3'), true);
        assert.equal(P.equip(m, 'scarf', 'S4'), false, 'not owned');
        assert.equal(P.equip(m, 'board', 'S2'), false, 'wrong slot');
        assert.equal(m.save.cosmetics.equipped['scarf'], 'S3');
        assert.ok(!m.save.cosmetics.unseen.includes('S3'));
        const list = P.cosmeticList(model({ features: ALL_OFF }, withLevel(4)));
        assert.ok(!list.some((c) => c.id === 'S1'), 'voyage items hidden while voyage is off');
        assert.equal(list.find((c) => c.id === 'O3')?.source.type, 'level', 'O3 falls back to level 10 without grind');
        assert.equal(P.cosmeticList(m).find((c) => c.id === 'O3')?.source.type, 'mission');
        assert.ok(
            P.cosmeticList(m).some((c) => c.id === 'S1'),
            'voyage items listed by default'
        );
    });

    void test('O3 fallback is granted at level 10 when grind is not shipped', () => {
        assert.ok(model({ features: ALL_OFF }, withLevel(10)).save.cosmetics.owned.includes('O3'));
        assert.ok(!model({ features: { grind: true } }, withLevel(10)).save.cosmetics.owned.includes('O3'));
    });
});

void describe('Progression — Voyage', () => {
    void test('memories and chapters give first-time XP once; ending unlocks the finale; resetStory keeps rewards', () => {
        const m = model({ features: { voyage: true } });
        start(m, 'voyage', DUNES, 'ch1');
        const memory = (index: number, t: number): GameEvent => [
            'memory:found',
            { chapterId: 'ch1', index, memoryId: `ch1:m${index}`, t, x: t * 12 },
        ];
        const effects = feed(m, [
            memory(0, 10),
            memory(0, 11),
            memory(2, 30),
            ['chapter:end', { chapterId: 'ch1', memories: [true, false, true], seconds: 110, t: 110, x: 1230 }],
        ]);
        assert.deepEqual(
            effects.filter((e) => e.kind === 'memory').map((e) => e['xp']),
            [30, 0, 30]
        );
        const chapter = effects.find((e) => e.kind === 'chapterComplete');
        assert.deepEqual([chapter?.['xp'], chapter?.['first']], [250, true]);
        assert.ok(effects.some((e) => e.kind === 'achievement' && e['id'] === 'A13'));
        assert.ok(effects.some((e) => e.kind === 'biome' && e['levelId'] === CANYON));
        assert.ok(effects.some((e) => e.kind === 'unlock' && e['id'] === 'S1'));
        const report = end(m, { distance: 1230, reason: 'arrival' });
        assert.equal(report.chapter, 'ch1');
        assert.equal(report.xp['mastery'], 0);
        const xp = m.save.profile.xp;
        assert.equal(P.resetStory(m), true);
        assert.equal(required(m.save.story.chapters['ch1'], 'chapters.ch1').done, false);
        start(m, 'voyage', DUNES, 'ch1');
        feed(m, [
            memory(0, 10),
            ['chapter:end', { chapterId: 'ch1', memories: [true, false, false], seconds: 100, t: 100, x: 1230 }],
        ]);
        const replay = end(m, { distance: 0 });
        assert.deepEqual(
            [replay.xp['chapter'], replay.xp['memories'], replay.xp['achievements']],
            [0, 0, 0],
            'no double XP after « Nouveau voyage »'
        );
        assert.equal(
            m.save.profile.xp,
            xp + required(replay.xp['distance'], 'xp.distance'),
            'only the capped distance XP of the ride'
        );
        assert.ok(m.save.cosmetics.owned.includes('S1'), 'cosmetics kept');
        assert.ok(m.save.unlocks.biomes.includes(CANYON), 'biomes kept');
        start(m, 'voyage', LEVEL_IDS.finale, 'ch5');
        feed(m, [['chapter:end', { chapterId: 'ch5', memories: [false, false, false], seconds: 90, t: 90, x: 990 }]]);
        end(m);
        assert.ok(m.save.unlocks.biomes.includes(LEVEL_IDS.finale));
        assert.ok(m.save.cosmetics.owned.includes('O4'));
        assert.ok(m.save.achievements['A14']);
    });

    void test('memory/chapter events are ignored outside Voyage', () => {
        const m = model({ features: { voyage: true } });
        start(m, 'libre');
        feed(m, [['chapter:end', { chapterId: 'ch1', memories: [true, true, true], seconds: 1, t: 1, x: 10 }]]);
        assert.equal(required(m.save.story.chapters['ch1'], 'chapters.ch1').done, false);
    });
});

void describe('Progression — Voyage continuous descent (R2b)', () => {
    const memoryEvent = (chapterId: string, index: number, t: number, x: number): GameEvent => [
        'memory:found',
        { chapterId, index, memoryId: `${chapterId}:m${index}`, t, x },
    ];
    const chapterEnd = (chapterId: string, t: number, x: number, memories = [false, false, false]): GameEvent => [
        'chapter:end',
        { chapterId, memories, seconds: t, t, x },
    ];

    void test('one run ch1 → ch5: several chapter:end, unlocks, firstXp once, segment best times, arrival, finale, epilogue', () => {
        const m = model({ features: { voyage: true } });
        assert.deepEqual(
            P.storySnapshot(m).chapters.map((c) => c.unlocked),
            [true, false, false, false, false]
        );
        assert.equal(P.storySnapshot(m).resume, 'ch1');
        start(m, 'voyage', DUNES, 'ch1');
        const events: GameEvent[] = [];
        let t = 0,
            x = 2;
        CHAPTERS.forEach((chapter, i) => {
            for (let k = 0; k < chapter.memories; k++) events.push(memoryEvent(chapter.id, k, t + 5 + k, x + 50 + k));
            t += 100 + i;
            x += chapter.acts * 240;
            events.push(chapterEnd(chapter.id, t, x, [true, true, true]));
        });
        events.push(chapterEnd('ch2', 999, 99999)); // duplicate in the same run: ignored
        const effects = feed(m, events);
        const chapters = effects.filter((e) => e.kind === 'chapterComplete');
        assert.deepEqual(
            chapters.map((e) => e['chapterId']),
            ['ch1', 'ch2', 'ch3', 'ch4', 'ch5']
        );
        assert.deepEqual(
            chapters.map((e) => e['xp']),
            [250, 250, 250, 250, 400]
        );
        assert.deepEqual(
            chapters.map((e) => e['seconds']),
            [100, 101, 102, 103, 104],
            'segment time, not run time'
        );
        assert.deepEqual(
            chapters.map((e) => e['next']),
            ['ch2', 'ch3', 'ch4', 'ch5', null]
        );
        assert.equal(required(chapters[0], 'chapters[0]')['arrival'], required(CHAPTERS[0], 'CHAPTERS[0]').arrival);
        assert.equal(m.run?.levelId, LEVEL_IDS.finale, 'current level follows the chapters');
        assert.equal(effects.filter((e) => e.kind === 'epilogue').length, 1);
        assert.ok(effects.some((e) => e.kind === 'biome' && e['levelId'] === LEVEL_IDS.finale));
        const report = end(m, { reason: 'arrival', distance: x, t, x });
        assert.equal(report.reason, 'arrival');
        assert.deepEqual(
            [report.arrival, report.ending, report.epilogue, report.chapter, report.nextChapter],
            [true, true, true, 'ch5', null]
        );
        assert.equal(report.chapters.length, 5);
        assert.equal(report.xp['chapter'], 1400);
        assert.equal(report.xp['memories'], 15 * Catalog.MEMORY_XP);
        assert.ok(required(report.xp['distance'], 'xp.distance') <= Catalog.DISTANCE_XP_CAP);
        const story = P.storySnapshot(m);
        assert.ok(story.chapters.every((c) => c.unlocked && c.completed && c.memoriesFound === 3 && c.firstXp === 0));
        assert.deepEqual(
            story.chapters.map((c) => c.bestSeconds),
            [100, 101, 102, 103, 104]
        );
        assert.deepEqual(
            story.chapters.map((c) => c.runs),
            [1, 1, 1, 1, 1]
        );
        assert.deepEqual([story.complete, story.resume, story.endingSeen, story.memories], [true, null, true, 15]);
        assert.deepEqual(story.epilogue, { available: true, seen: false, text: Catalog.STORY.epilogue });
        assert.equal(story.ending, Catalog.STORY.ending);
        assert.equal(story.premise.length, 3);
        assert.ok(m.save.unlocks.biomes.includes(LEVEL_IDS.finale));
        assert.ok(m.save.achievements['A14'] && m.save.achievements['A15']);
        assert.equal(P.markEpilogueSeen(m), true);
        assert.equal(P.markEpilogueSeen(m), false);
        // Replay from ch4: no double XP, a faster ch4 improves the best, ch5 reached again.
        const xp = m.save.profile.xp;
        start(m, 'voyage', RUINS, 'ch4');
        const again = feed(m, [chapterEnd('ch4', 90, 2000), chapterEnd('ch5', 200, 3000)]);
        const replay = end(m, { reason: 'quit' });
        assert.deepEqual(
            again.filter((e) => e.kind === 'chapterComplete').map((e) => [e['xp'], e['newBest'], e['seconds']]),
            [
                [0, true, 90],
                [0, false, 110],
            ]
        );
        assert.equal(required(m.save.story.chapters['ch4'], 'chapters.ch4').bestSeconds, 90);
        assert.equal(required(m.save.story.chapters['ch5'], 'chapters.ch5').bestSeconds, 104);
        assert.equal(replay.epilogue, false);
        assert.equal(m.save.profile.xp, xp + required(replay.xp['total'], 'xp.total'));
        assert.equal(
            required(replay.xp['chapter'], 'xp.chapter') +
                required(replay.xp['memories'], 'xp.memories') +
                required(replay.xp['mastery'], 'xp.mastery'),
            0
        );
    });

    void test('stopping mid-way saves reached chapters; resume/unlock; arrival safety net; resetStory keeps best times', () => {
        const m = model({ features: { voyage: true } });
        start(m, 'voyage', DUNES, 'ch1');
        feed(m, [chapterEnd('ch1', 80, 1202), memoryEvent('ch2', 1, 90, 1300)]);
        const report = end(m, { reason: 'quit', distance: 1500 });
        assert.deepEqual([report.chapter, report.nextChapter, report.arrival], ['ch1', 'ch2', false]);
        const story = P.storySnapshot(m);
        assert.deepEqual(
            story.chapters.map((c) => c.unlocked),
            [true, true, false, false, false]
        );
        assert.deepEqual(
            story.chapters.map((c) => c.runs),
            [1, 1, 0, 0, 0],
            'ch2 was ridden'
        );
        assert.deepEqual(required(story.chapters[1], 'chapters[1]').memorySlots, [false, true, false]);
        assert.equal(story.resume, 'ch2');
        assert.equal(P.isChapterUnlocked(m, 'ch3'), false);
        // Index as start chapter; 'arrival' at the end of the final chapter completes it even without chapter:end.
        for (const id of ['ch2', 'ch3', 'ch4']) required(m.save.story.chapters[id], `chapters ${id}`).done = true;
        start(m, 'voyage', null, 4);
        assert.equal(m.run?.chapterId, 'ch5');
        const arrival = end(m, { reason: 'arrival', t: 120, x: 960 });
        assert.deepEqual(
            [arrival.chapter, arrival.ending, required(arrival.chapters[0], 'chapters[0]').seconds],
            ['ch5', true, 120]
        );
        assert.ok(m.save.story.endingSeen);
        assert.equal(P.storySnapshot(m).epilogue.available, false, 'epilogue needs all fifteen memories');
        P.resetStory(m);
        assert.equal(required(m.save.story.chapters['ch1'], 'chapters.ch1').bestSeconds, 80);
        assert.equal(P.storySnapshot(m).resume, 'ch1');
    });

    void test('biome missions measure from their own segment in a multi-chapter run', () => {
        const m = model({ features: { voyage: true } }, withLevel(7));
        for (const id of ['ch1', 'ch2', 'ch3']) required(m.save.story.chapters[id], `chapters ${id}`).done = true;
        P.reconcile(m);
        forceMissions(m, ['M14']);
        start(m, 'voyage', OASIS, 'ch3');
        feed(m, [chapterEnd('ch3', 100, 1440), ['distance', { meters: 1500, t: 110, x: 1500 }]]);
        assert.equal(
            required(m.run?.missions[0], 'run.missions[0]').st.progress,
            60,
            'clean distance counted from the ruins segment start'
        );
        end(m);
    });
});
