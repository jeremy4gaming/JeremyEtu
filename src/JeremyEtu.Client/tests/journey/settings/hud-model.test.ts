// What the HUD shows of a run (runtime/hud/), computed from the state that the simulation leaves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCombo } from '../../../Scripts/journey/combo.ts';
import { createFlow, flowGain, flowTick, FLOW_MODE } from '../../../Scripts/journey/flow-mode.ts';
import { CHAPTERS } from '../../../Scripts/journey/meta/catalog.ts';
import { hazardView, nextHazard } from '../../../Scripts/journey/runtime/hud/hazard.ts';
import { hudModel } from '../../../Scripts/journey/runtime/hud/model.ts';
import { runSummary } from '../../../Scripts/journey/runtime/hud/summary.ts';
import { createMetaBridge } from '../../../Scripts/journey/runtime/meta-bridge.ts';
import { flowView, goalRows, trickView } from '../../../Scripts/journey/runtime/hud/views.ts';
import { STORM_LABELS, stormView, wayView } from '../../../Scripts/journey/runtime/hud/way.ts';
import { createState, type JourneyLevel, type JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { createSequence } from '../../../Scripts/journey/sequence.ts';
import { createStorm, type Storm } from '../../../Scripts/journey/storm.ts';
import type { Layout, LayoutSource } from '../../../Scripts/journey/world-sequence.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { levelIds, readLevel } from '../support/level-files.ts';
import { challengesOf } from '../meta/challenge-helpers.ts';

const levels = new Map(await Promise.all(levelIds.map(async (id) => [id, await readLevel(id)] as const)));
const dunes = required(levels.get('aube-des-dunes'), 'dunes');

const stateWith = (patch: Partial<JourneyState>) =>
    Object.assign(createState(), { level: dunes, playing: true }, patch);

void test('HUD: the line of Flow fills with good play, then counts down the time left', () => {
    const flow = createFlow();
    flowGain(flow, 0.42);
    assert.deepEqual(flowView(flow, 'libre'), { active: false, level: 0, share: 0.42, label: '' });
    flowGain(flow, 1);
    flowTick(flow, 1 / 120, 0);
    for (let i = 0; i < 120 * 2; i++) flowTick(flow, 1 / 120, 0);
    const active = flowView(flow, 'libre');
    assert.deepEqual([active.active, active.level, active.label], [true, 1, 'Flow I · 6 s']);
    assert.ok(Math.abs(active.share - 6 / FLOW_MODE.duration) < 0.01, `${active.share}`);
    assert.equal(flowView(flow, 'voyage').label, 'Flow I', 'the Voyage shows no number');
});

void test('HUD: each state of the storm has its own word; it comes with the chase', () => {
    const storm = (patch: Partial<Storm>) => ({ ...createStorm(), active: true, gap: 41.6, danger: 0.66, ...patch });
    assert.deepEqual(stormView(storm({})), { kind: 'storm', at: 0.66, warn: 0, label: 'Tempête · 42 m', marks: [] });
    assert.equal(stormView(storm({ warn: 1 }))?.label, 'Tempête proche · 42 m');
    assert.equal(stormView(storm({ warn: 2 }))?.label, 'Elle gagne ! · 42 m');
    const last = stormView(storm({ warn: 2, lastChance: true }));
    assert.deepEqual([last?.label, last?.warn], ['Dernière chance · 42 m', 3]);
    assert.equal(new Set(STORM_LABELS).size, 4);
    assert.equal(stormView(storm({ active: false })), null, 'still forming');
    assert.equal(stormView(createStorm(false)), null, 'none in Zen');
});

void test('HUD: a trick shows with what its notice adds, for as long as it', () => {
    const run = { ...createState(), trickCallout: { text: 'Double salto · variété', t: 10, points: 1300 } };
    const notice = 'Double salto · variété · +1300 ×3 · défi +250';
    const seen = { name: 'Double salto', detail: 'variété · +1300 ×3 · défi +250', told: true, key: 'trick 10' };
    assert.deepEqual(trickView({ ...run, runSeconds: 10.4 }, notice), seen);
    assert.deepEqual(trickView({ ...run, runSeconds: 11.9 }, notice), seen, 'as long as its notice');
    assert.equal(trickView({ ...run, runSeconds: 11.9 }, 'Éclat trouvé · +50'), null);
    assert.equal(trickView({ ...run, runSeconds: 10.2 }, null)?.detail, 'variété · +1300');
    assert.equal(trickView({ ...run, mode: 'voyage', runSeconds: 10.2 }, null)?.detail, 'variété', 'no number');
    assert.equal(trickView(createState(), null), null);
});

void test('HUD: « Parfait » after a perfect launch, « Au ras ! » in place of its notice', () => {
    const run = createState();
    Object.assign(run.lastLaunch, { perfect: true, t: 20 });
    run.runSeconds = 20.3;
    assert.deepEqual(trickView(run, null), { name: 'Parfait', detail: '', told: false, key: 'launch 20' });
    assert.equal(trickView({ ...run, runSeconds: 21 }, null), null);
    const close = trickView({ ...run, noticeUntil: 5000 }, 'Au ras ! · ravin · +120 ×2');
    assert.deepEqual(close, { name: 'Au ras !', detail: 'ravin · +120 ×2', told: true, key: 'close 5000' });
    const next = trickView({ ...run, noticeUntil: 6000 }, 'Au ras ! · rocher');
    assert.notEqual(next?.key, close.key, 'the next one plays again');
});

void test('HUD: the challenges drawn for the run, or else the three goals of the Voyage', () => {
    const drawn = challengesOf('C01', 'C20', 'C19', 'C02');
    for (const [index, progress] of [1, 30, 60].entries()) {
        const challenge = required(drawn[index], `challenge ${index}`);
        Object.assign(challenge, { progress, done: progress >= challenge.def.goal.target });
    }
    assert.deepEqual(goalRows({ challenges: drawn, mastery: 0b110, highPickups: 0 }), [
        { label: 'Réussis 3 saltos', count: '1/3', done: false },
        { label: 'Atteins 30 m/s', count: '30/30 m/s', done: true },
        { label: 'Reste 60 s en Flow', count: '60/60', done: true },
        { label: 'Réussis un double salto', count: '', done: false },
    ]);
    assert.deepEqual(goalRows({ challenges: null, mastery: 0b001, highPickups: 1 }), [
        { label: 'Une figure propre', count: '', done: true },
        { label: 'Une figure sur la voie haute', count: '', done: false },
        { label: 'Deux éclats hauts', count: '1/2', done: false },
    ]);
});

// ---------------------------------------------------------------- hazards
const act = (index: number, gaps: number[], rocks: [x: number, kind: 'rock' | 'pillar'][]) =>
    ({
        act: index,
        fork: { start: index * 240 + 30, end: index * 240 + 100 },
        gaps: gaps.map((x0) => ({ x0, x1: x0 + 8 })),
        rocks: rocks.map(([x0, kind]) => ({ x0, x1: x0 + 2, kind })),
    }) as unknown as Layout;
const acts = [
    act(
        0,
        [150],
        [
            [60, 'rock'],
            [200, 'pillar'],
        ]
    ),
    act(1, [], [[250, 'rock']]),
];
const obstacles = { plan: { actPlan: (index: number) => acts[index] ?? act(index, [], []) } } as LayoutSource;

void test('HUD: the first chasm or rock of a stretch of the lower way, across the acts', () => {
    assert.deepEqual(nextHazard(obstacles, 40, 70), { kind: 'rock', x: 60 });
    assert.equal(nextHazard(obstacles, 70, 130), null, 'too far');
    assert.deepEqual(nextHazard(obstacles, 70, 160), { kind: 'gap', x: 150 });
    assert.equal(nextHazard(obstacles, 180, 205)?.kind, 'pillar');
    assert.deepEqual(nextHazard(obstacles, 230, 260), { kind: 'rock', x: 250 });
});

void test('HUD: an obstacle is announced before it is in sight, and only then', () => {
    // 6.4 units in sight in front of the rider: a phone held upright.
    const riding = (patch: Partial<JourneyState>) =>
        stateWith({
            level: { ...dunes, ...obstacles } as JourneyLevel,
            x: 40,
            speed: 20,
            size: { width: 390, height: 844 },
            cameraFrame: { riderScreen: { x: 78, y: 500, pxPerUnit: 48.75 } } as JourneyState['cameraFrame'],
            ...patch,
        });
    const label = (patch: Partial<JourneyState>) => hazardView(riding(patch))?.label ?? null;
    const seen = hazardView(riding({}));
    assert.ok(seen?.label === 'Rocher' && seen.y > 844 * 0.28 && seen.y < 500, 'a little above the rider');
    assert.equal(label({ x: 57 }), null, 'in sight');
    assert.equal(label({ x: 57, speed: 50 }), 'Ravin', 'then the next one');
    assert.equal(label({ route: 'skyway' }), null, 'under the deck of the upper way');
    assert.equal(label({ route: 'skyway', speed: 50 }), 'Ravin', 'past its end, it is on the way');
    const flying = { grounded: false, lastLandingRoute: 'skyway' } as const;
    assert.equal(label(flying), null);
    assert.equal(label({ ...flying, x: 130 }), 'Ravin');
    assert.equal(label({ mode: 'zen' }), null);
    assert.equal(label({ x: 30, speed: 8 }), null, 'slow: more than two seconds away');
    assert.equal(label({ cameraFrame: null }), null, 'nothing drawn yet');
});

// ---------------------------------------------------------------- the whole
void test('HUD: a run of Libre at its start, then in the middle of a chain', () => {
    const start = hudModel(stateWith({}), null, 0);
    assert.deepEqual(start.tally, { count: 0, beside: '2 m' });
    assert.deepEqual(start.goals, ['Une figure propre', 'Une figure sur la voie haute', 'Deux éclats hauts']);
    assert.deepEqual([start.combo, start.way, start.message, start.trick, start.hazard], Array(5).fill(null));

    const text = 'Salto · variété';
    const later = stateWith({
        x: 1234.7,
        score: 4300,
        combo: { ...createCombo(), links: 4, tricks: 2, pending: 700, grace: 1 },
        trickCallout: { text, t: 30, points: 250 },
        runSeconds: 30.2,
        notice: `${text} · +250 ×2`,
        noticeUntil: 5000,
        grounded: false,
    });
    const model = hudModel(later, null, 4000);
    assert.deepEqual([model.tally, model.air, model.goals], [{ count: 4300, beside: '1234 m' }, true, []]);
    assert.ok(model.combo && model.combo.multiplier >= 2 && model.combo.points === 700);
    assert.deepEqual([model.trick?.detail, model.message?.hidden], ['variété · +250 ×2', true], 'said once on screen');
    assert.equal(hudModel(later, null, 5000).message, null, 'the notice is over');
    assert.equal(hudModel({ ...later, finished: true }, null, 4000).combo, null);
});

void test('HUD: the Voyage counts the light, and draws the way to the end of the chapter with its memories', () => {
    const sequence = createSequence(CHAPTERS.slice(1), levels);
    const [first] = sequence.segments;
    assert.ok(first);
    const story = { chapters: [{ id: 'ch2', memories: [{ index: 1, x: first.end / 2 }] }] };
    const state = stateWith({ mode: 'voyage', sequence, story: story as unknown as JourneyState['story'], coins: 1 });
    const way = wayView({ ...state, x: first.end / 4 });
    assert.deepEqual(way, { kind: 'chapter', at: 0.25, warn: 0, label: '', marks: [{ at: 0.5, found: false }] });
    assert.deepEqual(hudModel(state, null, 0).tally, { count: 1, beside: 'éclat' });
    assert.deepEqual([hudModel(state, null, 0).goals, hudModel(state, null, 0).combo], [[], null]);
    assert.equal(hudModel({ ...state, mode: 'zen', sequence: null }, null, 0).tally, null, 'Zen counts nothing');

    const told = { kind: 'chapter', lead: 'Chapitre II · jour', text: 'Le vent' } as const;
    const model = hudModel({ ...state, notice: 'Succès · Brise', noticeUntil: 100 }, told, 0);
    assert.deepEqual([model.message?.text, model.message?.kind], ['Le vent', 'chapter'], 'the story comes first');
});

void test('what the page is told: at a pause, what is at stake; at the end, what the run was', () => {
    const combo = { ...createCombo(), links: 4, tricks: 2, pending: 700, grace: 1 };
    const state = stateWith({ x: 812.9, score: 900, combo, runSeconds: 41.26, bestCombo: 3 });
    const paused = runSummary(state, null);
    assert.deepEqual([paused.distance, paused.seconds, paused.combo?.points, paused.bestCombo], [812, 41.3, 700, 3]);
    assert.deepEqual([paused.chapter, paused.goals.length, paused.end], [null, 3, null]);
    assert.deepEqual(runSummary({ ...state, mode: 'zen' }, null).goals, []);

    const bridge = createMetaBridge(state, null);
    state.finished = true;
    state.runStats.bestTrick = { name: 'Salto', turns: 1, points: 250 };
    const end = { reason: 'storm', report: null, progress: bridge.progress() } as const;
    const over = runSummary(state, end);
    assert.deepEqual([over.combo, over.bestTrick, over.end], [null, { name: 'Salto', points: 250 }, end]);
});
