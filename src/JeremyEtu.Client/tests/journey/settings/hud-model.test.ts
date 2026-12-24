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
import {
    badgeView,
    calloutView,
    challengeRows,
    flowView,
    routeHintText,
    sentenceCase,
    stormView,
    STORM_LABELS,
    STORM_RISE_LABEL,
    STORM_RISE_S,
} from '../../../Scripts/journey/runtime/hud/views.ts';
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

void test('HUD: names of tricks in sentence case', () => {
    assert.equal(sentenceCase('DOUBLE SALTO ARRIÈRE SAISI'), 'Double salto arrière saisi');
    assert.equal(sentenceCase('ÉCLAT'), 'Éclat');
    assert.equal(sentenceCase(''), '');
});

void test('HUD: the bar of Flow fills with the gauge, then counts down the time left', () => {
    const flow = createFlow();
    flowGain(flow, 0.42);
    assert.deepEqual(flowView(flow, 'libre'), {
        on: true,
        active: false,
        level: 0,
        bar: 0.42,
        label: 'Flow',
        time: '',
        ready: false,
    });
    flowGain(flow, 0.4);
    assert.equal(flowView(flow, 'libre').ready, true, 'nearly full');
    flowGain(flow, 1);
    flowTick(flow, 1 / 120, 0);
    for (let i = 0; i < 120 * 2; i++) flowTick(flow, 1 / 120, 0);
    const active = flowView(flow, 'libre');
    assert.deepEqual([active.active, active.label, active.time, active.ready], [true, 'Flow I', '6 s', false]);
    assert.ok(Math.abs(active.bar - 6 / FLOW_MODE.duration) < 0.01, `${active.bar}`);
    const voyage = flowView(flow, 'voyage');
    assert.deepEqual([voyage.label, voyage.time], ['Flow I', ''], 'Voyage shows no number');
    assert.equal(flowView(createFlow(false), 'zen').on, false);
});

void test('HUD: each state of the storm has its own word; the meter comes with the chase', () => {
    const storm = (patch: Partial<Storm>) => ({ ...createStorm(), active: true, gap: 41.6, danger: 0.66, ...patch });
    const view = (patch: Partial<Storm>, seconds = 60) => stormView(storm(patch), seconds);
    assert.deepEqual([view({}).label, view({}).warn, view({}).gap], ['Tempête', 0, 42]);
    assert.equal(view({ warn: 1 }).label, 'Tempête proche');
    assert.equal(view({ warn: 2 }).label, 'Elle gagne !');
    const last = view({ warn: 2, lastChance: true });
    assert.deepEqual([last.label, last.warn], ['Dernière chance', 3]);
    assert.equal(new Set(STORM_LABELS).size, 4);

    assert.equal(view({ active: false }, 20).on, false, 'still forming');
    assert.equal(stormView(createStorm(false), 60).on, false, 'none in Voyage nor in Zen');
    const { grace } = createStorm().params;
    assert.deepEqual([view({}, grace).rising, view({}, grace).label], [true, STORM_RISE_LABEL]);
    assert.equal(view({ warn: 1 }, grace).label, 'Tempête proche', 'a warning comes first');
    assert.equal(view({}, grace + STORM_RISE_S).rising, false);
});

void test('HUD: hints of the fork: one line in portrait, only the names of the ways without challenges', () => {
    assert.match(routeHintText('before', false, false), /à trous .* sûr/);
    assert.equal(routeHintText('before', false, true), 'Rampe = haut · saute avant = bas');
    assert.equal(routeHintText('low', false, true), 'Passage bas · accélère');
    assert.equal(routeHintText('high', true, true), 'Passage haut');
    for (const phase of ['before', 'high', 'low'] as const)
        for (const quiet of [true, false])
            assert.ok(routeHintText(phase, quiet, true).length <= 34, `${phase}: too long for one line`);
});

void test('HUD: a trick shows once, with the points of its notice and its tags', () => {
    const callout = { text: 'DOUBLE SALTO ARRIÈRE SAISI · ENCHAÎNEMENT ×5 · VARIÉTÉ', t: 10, points: 1300 };
    const notice = `${callout.text} · +1300 ×3 · DÉFI +250`;
    const seen = {
        repeated: true,
        key: 10,
        name: 'Double salto arrière saisi',
        points: '+1300 ×3 · DÉFI +250',
        tags: ['ENCHAÎNEMENT ×5', 'VARIÉTÉ'],
    };
    assert.deepEqual(calloutView(callout, 10.4, notice, false), seen);
    assert.deepEqual(calloutView(callout, 11.9, notice, false), seen, 'as long as its notice');
    assert.equal(calloutView(callout, 11.9, 'ÉCLAT TROUVÉ · +50', false), null);
    assert.equal(calloutView(callout, 10.2, null, false)?.points, '+1300');
    assert.equal(calloutView(callout, 10.2, null, true)?.points, '', 'no number in Voyage nor in Zen');
    assert.equal(calloutView({ text: null, t: -10, points: 0 }, 0, null, false), null);
    assert.equal(calloutView({ text: 'SALTO · A · B · C · D', t: 0, points: 0 }, 0, null, true)?.tags.length, 3);
});

void test('HUD: « Parfait » after a perfect launch, « Au ras ! » in place of its notice', () => {
    const launch = { ...createState().lastLaunch, perfect: true, t: 20 };
    const perfect = { kind: 'perfect', text: 'Parfait', detail: '', key: 'p20' };
    assert.deepEqual(badgeView(launch, 20.3, null, 0), perfect);
    assert.equal(badgeView(launch, 21, null, 0), null);
    assert.equal(badgeView({ ...launch, perfect: false }, 20.1, null, 0), null);
    const close = badgeView(launch, 20.3, 'AU RAS ! · RAVIN · +120 ×2', 5000);
    assert.deepEqual(close, { kind: 'close', text: 'Au ras !', detail: 'RAVIN · +120 ×2', key: 'c5000' });
    assert.notEqual(badgeView(launch, 20.3, 'AU RAS ! · ROCHER', 6000)?.key, close.key, 'the next one plays again');
});

void test('HUD: the challenges drawn for the run, or else the three goals of the Voyage', () => {
    const drawn = challengesOf('C01', 'C20', 'C19', 'C02');
    for (const [index, progress] of [1, 30, 60].entries()) {
        const challenge = required(drawn[index], `challenge ${index}`);
        Object.assign(challenge, { progress, done: progress >= challenge.def.goal.target });
    }
    assert.deepEqual(challengeRows({ challenges: drawn, mastery: 0b110, highPickups: 0 }), [
        { label: 'Réussis 3 saltos', count: '1/3', done: false },
        { label: 'Atteins 30 m/s', count: '30/30 m/s', done: true },
        { label: 'Reste 60 s en Flow', count: '60/60', done: true },
        { label: 'Réussis un double salto', count: '', done: false },
    ]);
    assert.deepEqual(challengeRows({ challenges: null, mastery: 0b001, highPickups: 1 }), [
        { label: 'Une figure propre', count: '', done: true },
        { label: 'Figure sur la voie haute', count: '', done: false },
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
    const seen = hazardView(riding({}));
    assert.deepEqual([seen?.kind, seen?.label, seen?.distance], ['rock', 'Rocher', '20 m']);
    assert.ok(seen && seen.y > 844 * 0.28 && seen.y < 500, 'a little above the rider');
    assert.equal(hazardView(riding({ x: 57 })), null, 'in sight');
    assert.equal(hazardView(riding({ x: 57, speed: 50 }))?.kind, 'gap', 'then the next one');
    assert.equal(hazardView(riding({ route: 'skyway' })), null, 'under the deck of the upper way');
    assert.equal(
        hazardView(riding({ route: 'skyway', speed: 50 }))?.distance,
        '110 m',
        'past its end, it is on the way'
    );
    const flying = { grounded: false, lastLandingRoute: 'skyway' } as const;
    assert.equal(hazardView(riding(flying)), null);
    assert.equal(hazardView(riding({ ...flying, x: 130 }))?.kind, 'gap');
    assert.equal(hazardView(riding({ mode: 'zen' })), null);
    assert.equal(hazardView(riding({ mode: 'voyage' }))?.distance, '', 'no number in Voyage');
    assert.equal(hazardView(riding({ x: 30, speed: 8 })), null, 'slow: more than two seconds away');
    assert.equal(hazardView(riding({ cameraFrame: null })), null, 'nothing drawn yet');
});

// ---------------------------------------------------------------- the whole
void test('HUD: a run of Libre at its start, then in the middle of a chain', () => {
    const start = hudModel(stateWith({}), 0);
    assert.equal(start.biome, dunes.biome);
    assert.equal(start.challengeText, 'Défis 0/3 · une figure propre');
    assert.deepEqual(start.combo, { multiplier: 0, points: 0, grace: 0 });
    assert.deepEqual([start.notice, start.callout, start.badge, start.hazard], [null, null, null, null]);
    assert.equal(start.showControls, true);

    const combo = { ...createCombo(), links: 4, tricks: 2, pending: 700, grace: 1 };
    const text = 'SALTO · VARIÉTÉ';
    const later = stateWith({
        x: 1234.7,
        speed: 21.6,
        combo,
        trickCallout: { text, t: 30, points: 250 },
        runSeconds: 30.2,
        notice: `${text} · +250 ×2`,
        noticeUntil: 5000,
        grounded: false,
    });
    const model = hudModel(later, 4000);
    assert.deepEqual([model.distance, model.speed, model.air], [1234, 22, true]);
    assert.ok(Math.abs(model.milestone - 234.7 / 500) < 1e-9);
    assert.ok(model.combo.multiplier >= 2 && model.combo.points === 700);
    assert.deepEqual([model.callout?.points, model.noticeHidden], ['+250 ×2', true], 'said once on the screen');
    assert.equal(hudModel(later, 5000).notice, null, 'the notice is over');
    assert.equal(hudModel({ ...later, finished: true }, 4000).combo.multiplier, 0);
});

void test('HUD: Voyage names the chapter and draws the way to its end', () => {
    const sequence = createSequence(CHAPTERS.slice(1), levels);
    const state = stateWith({ mode: 'voyage', sequence });
    const [first, second] = sequence.segments;
    assert.ok(first && second);
    assert.equal(hudModel({ ...state, x: first.end / 4 }, 0).biome, 'II · Le vent');
    assert.equal(hudModel({ ...state, x: first.end / 4 }, 0).milestone, 0.25);
    assert.equal(hudModel({ ...state, x: second.start + 100 }, 0).biome, 'III · Les sources');
    const notice = { notice: 'SOUVENIR RETROUVÉ', noticeUntil: 100 };
    assert.equal(hudModel({ ...state, ...notice }, 0).notice, null, 'the story shows it');
    assert.equal(hudModel({ ...state, ...notice, mode: 'libre' }, 0).notice, 'SOUVENIR RETROUVÉ');
});

void test('what the page is told: at a pause, what is at stake; at the end, what was banked', () => {
    const combo = { ...createCombo(), links: 4, tricks: 2, pending: 700, grace: 1 };
    const state = stateWith({ x: 812.9, score: 900, combo, runSeconds: 41.26, bestCombo: 3 });
    const paused = runSummary(state, null);
    assert.deepEqual([paused.distance, paused.seconds, paused.combo?.points, paused.bestCombo], [812, 41.3, 700, 3]);
    assert.deepEqual([paused.chapter, paused.finalCombo, paused.end], [null, null, null]);

    const bridge = createMetaBridge(state, null);
    Object.assign(state, { finished: true, finalCombo: { multiplier: 2, points: 700, links: 4 } });
    state.runStats.bestTrick = { name: 'Salto', turns: 1, points: 250 };
    const end = { reason: 'storm', report: null, progress: bridge.progress() } as const;
    const over = runSummary(state, end);
    assert.deepEqual([over.combo, over.finalCombo], [null, { multiplier: 2, points: 700 }]);
    assert.deepEqual([over.bestTrick, over.end], [{ name: 'Salto', points: 250 }, end]);
});
