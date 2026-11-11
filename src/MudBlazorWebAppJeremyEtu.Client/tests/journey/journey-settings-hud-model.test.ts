import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CalloutInput, StormInput, StormView } from '../../Scripts/journey/runtime/HudModel.ts';
import type { LayoutSource } from '../../Scripts/journey/WorldSequence.ts';
import { required } from '../../Scripts/shared/required.ts';

// ---------------------------------------------------------------------------
// Horizons 3.0 Flow V4 (UiAgent): pure HUD view-model (runtime/HudModel.js) and
// a DOM-free smoke test of HudView.renderHud with the model shape Hud.js builds.
const HM = await import('../../Scripts/journey/runtime/HudModel.ts');
const { FLOW_MODE } = await import('../../Scripts/journey/FlowMode.ts');

void test('Flow V4 HUD: speed in m/s, sentence-case trick names', () => {
    assert.equal(HM.speedMs(12.6), 13);
    assert.equal(HM.speedMs(NaN), 0);
    assert.equal(HM.speedMs(-3), 0);
    assert.equal(HM.sentenceCase('DOUBLE SALTO ARRIÈRE SAISI'), 'Double salto arrière saisi');
    assert.equal(HM.sentenceCase('ÉCLAT'), 'Éclat');
    assert.equal(HM.sentenceCase(null), '');
});

void test('Flow V4 HUD: Flow gauge = gauge when idle, time left (level I–III) when active; Voyage quiet, Zen none', () => {
    const idle = HM.flowView({ enabled: true, gauge: 0.42, active: false, timeLeft: 0, level: 0 }, 'libre');
    assert.deepEqual(
        [idle.on, idle.active, idle.bar, idle.label, idle.time, idle.ready],
        [true, false, 0.42, 'Flow', '', false]
    );
    assert.equal(HM.flowView({ enabled: true, gauge: 0.85 }, 'libre').ready, true, 'nearly full');
    const active = HM.flowView({ enabled: true, gauge: 1, active: true, timeLeft: 5.2, level: 2 }, 'libre');
    assert.deepEqual([active.level, active.label, active.time], [2, 'Flow II', '6 s']);
    assert.equal(active.bar, 5.2 / FLOW_MODE.duration);
    assert.equal(
        HM.flowView({ enabled: true, active: true, timeLeft: 13, level: 3 }, 'libre').bar,
        1,
        'extensions read as full'
    );
    const voyage = HM.flowView({ enabled: true, active: true, timeLeft: 4, level: 1 }, 'voyage');
    assert.deepEqual([voyage.on, voyage.label, voyage.time], [true, 'Flow I', ''], 'Voyage: no numbers');
    assert.equal(HM.flowView({ enabled: true, gauge: 1 }, 'zen').on, false);
    assert.equal(HM.flowView(null, 'libre').on, false);
});

void test('Flow V4 HUD: storm meter states 0–3 carry a word, Libre only', () => {
    const view = (storm: Partial<StormInput>) =>
        HM.stormView({ enabled: true, gap: 41.6, danger: 0.66, warn: 0, lastChance: false, ...storm }, 'libre');
    assert.deepEqual([view({}).warn, view({}).label, view({}).gap], [0, 'Tempête', 42]);
    assert.equal(view({ warn: 1 }).label, 'Tempête proche');
    assert.equal(view({ warn: 2 }).label, 'Elle gagne !');
    const last = view({ warn: 2, lastChance: true, gap: 8 });
    assert.deepEqual([last.warn, last.label, last.gap], [3, 'Dernière chance', 8]);
    assert.equal(new Set(HM.STORM_LABELS).size, 4, 'every state has its own word');
    assert.equal(HM.stormView({ enabled: true, danger: 2 }, 'libre').danger, 1);
    assert.equal(HM.stormView({ enabled: true, warn: 2 }, 'voyage').on, false);
    assert.equal(HM.stormView({ enabled: false }, 'libre').warn, 0);
});

void test('V6 HUD (ISS-038): storm meter hidden while storm.active is false, « La tempête se lève » when the chase starts', () => {
    const out = {} as StormView;
    const grace = HM.stormView({ enabled: true, active: false, gap: 73, danger: 0, warn: 0 }, 'libre', out, 3);
    assert.deepEqual([grace.on, grace.active, grace.rising, grace.danger], [true, false, false, 0]);
    // Explicit false wins even over a stale danger.
    assert.equal(
        HM.stormView({ enabled: true, active: false, danger: 0.9, warn: 2 }, 'libre', {} as StormView, 10).active,
        false
    );
    const rise = HM.stormView({ enabled: true, active: true, gap: 60, danger: 0.2, warn: 0 }, 'libre', out, 35.1);
    assert.deepEqual([rise.active, rise.rising, rise.label], [true, true, HM.STORM_RISE_LABEL]);
    assert.equal(
        HM.stormView({ enabled: true, active: true, danger: 0.3, warn: 1 }, 'libre', out, 36).label,
        'Tempête proche',
        'a warning replaces the rise word'
    );
    assert.equal(HM.stormView({ enabled: true, active: true, danger: 0.3, warn: 0 }, 'libre', out, 36.5).rising, true);
    const settled = HM.stormView(
        { enabled: true, active: true, danger: 0.3, warn: 0 },
        'libre',
        out,
        35.1 + HM.STORM_RISE_S + 0.1
    );
    assert.deepEqual([settled.rising, settled.label], [false, 'Tempête']);
    // Fallback without `active`: danger-driven (or past the grace when the run time is known), latched for the run.
    const fb = {} as StormView;
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.36, warn: 0, params: { grace: 35 } }, 'libre', fb, 1).active,
        false,
        'ISS-038: t = 0 no longer reads as danger'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.36, warn: 0, params: { grace: 35 } }, 'libre', fb, 35).active,
        true,
        'grace over'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.1, warn: 0, params: { grace: 35 } }, 'libre', fb, 50).active,
        true,
        'latched'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.36, warn: 0, params: { grace: 35 } }, 'libre', fb, 0.2).active,
        false,
        'a new run resets the latch'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.6 }, 'libre', {} as StormView).active,
        true,
        'no clock: danger ≥ 0.5'
    );
    assert.equal(HM.stormView({ enabled: true, danger: 0.3 }, 'libre', {} as StormView).active, false);
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.3, warn: 1 }, 'libre', {} as StormView).active,
        true,
        'any warning shows it'
    );
});

void test('V6 HUD: route hints — portrait uses one-line short wording, Zen/Voyage only name the routes', () => {
    for (const hint of Object.values(HM.ROUTE_HINTS))
        assert.ok(hint.short.length <= HM.ROUTE_HINT_SHORT_MAX, hint.short);
    const before = required(HM.ROUTE_HINTS['before'], 'ROUTE_HINTS.before');
    assert.equal(HM.routeHintText('before', false), before.libre);
    assert.equal(HM.routeHintText('before', false, true), 'Rampe = haut · sautez avant = bas');
    assert.equal(HM.routeHintText('low', false, true), 'Passage bas · accélérez');
    assert.equal(HM.routeHintText('high', true, true), 'Passage haut', 'quiet modes keep the bare route name');
    assert.equal(HM.routeHintText('before', true, true), before.short);
    assert.equal(HM.routeHintText(null, false), null);
});

void test('Flow V4 HUD: one trick callout (name, points from its notice, stacked tags); the duplicate notice is hidden', () => {
    const callout = { text: 'DOUBLE SALTO ARRIÈRE SAISI · ENCHAÎNEMENT ×5 · VARIÉTÉ', t: 10, points: 1300 };
    const notice = `${callout.text} · +1300 ×3 · DÉFI +250`;
    const view = HM.calloutView(callout, 10.4, notice, true, false);
    assert.deepEqual(
        [view.on, view.dup, view.name, view.points],
        [true, true, 'Double salto arrière saisi', '+1300 ×3 · DÉFI +250']
    );
    assert.deepEqual(view.tags, ['ENCHAÎNEMENT ×5', 'VARIÉTÉ']);
    // Past 1.6 s it stays while its notice is still up, then goes.
    assert.equal(HM.calloutView(callout, 11.9, notice, true, false).on, true);
    const gone = HM.calloutView(callout, 11.9, 'ÉCLAT TROUVÉ · +50', true, false);
    assert.deepEqual([gone.on, gone.dup, gone.tags.length], [false, false, 0]);
    // No matching notice: points from the callout (Libre), none in quiet modes.
    assert.equal(HM.calloutView(callout, 10.2, null, false, false).points, '+1300');
    assert.equal(HM.calloutView(callout, 10.2, null, false, true).points, '');
    const zen = HM.calloutView({ text: 'SALTO', t: 3, points: 0 }, 3.1, 'SALTO', true, true);
    assert.deepEqual([zen.on, zen.dup, zen.name, zen.points], [true, true, 'Salto', '']);
    assert.equal(HM.calloutView({ text: null, t: -10 } as unknown as CalloutInput, 0, null, false, false).on, false);
    const many = HM.calloutView({ text: 'SALTO · A · B · C · D', t: 0 }, 0, null, false, true);
    assert.equal(many.tags.length, HM.CALLOUT_TAGS);
});

void test('Flow V4 HUD: « Parfait » after a perfect launch, « Au ras ! » replaces its notice', () => {
    const launch = { perfect: true, t: 20 };
    const perfect = HM.badgeView(launch, 20.3, null, false, 0);
    assert.deepEqual([perfect.on, perfect.kind, perfect.text, perfect.close], [true, 'perfect', 'Parfait', false]);
    assert.equal(HM.badgeView(launch, 20 + HM.BADGE_S + 0.01, null, false, 0).on, false);
    assert.equal(HM.badgeView({ perfect: false, t: 20 }, 20.1, null, false, 0).on, false);
    const close = HM.badgeView(launch, 20.3, 'AU RAS ! · RAVIN · +120 ×2', true, 5000);
    assert.deepEqual(
        [close.on, close.kind, close.text, close.detail, close.close],
        [true, 'close', 'Au ras !', 'RAVIN · +120 ×2', true]
    );
    assert.notEqual(
        close.key,
        HM.badgeView(launch, 20.3, 'AU RAS ! · ROCHER', true, 6000).key,
        'a new close call re-pops'
    );
});

void test('Flow V4 HUD: challenge rows from state.challenges (units, done), else the three run challenges', () => {
    const rows = HM.challengeRows(
        [
            { id: 'C01', label: 'Réussis 3 saltos', progress: 1, target: 3, done: false },
            { id: 'C20', label: 'Atteins 30 m/s', progress: 31, target: 30, done: false, unit: 'm/s' },
            { id: 'C19', label: 'Reste 60 s en Flow', progress: 75.4, target: 60, done: true, unit: 's' },
        ],
        0,
        0
    );
    assert.deepEqual(
        rows.map((row) => [row.label, row.count, row.done]),
        [
            ['Réussis 3 saltos', '1/3', false],
            ['Atteins 30 m/s', '30/30 m/s', true],
            ['Reste 60 s en Flow', '1:00/1:00', true],
        ]
    );
    assert.equal(HM.challengesDone(rows), 2);
    assert.equal(required(rows[0], 'challenge rows[0]').ratio, 1 / 3);
    // Reused rows; a short list leaves the missing rows off.
    const again = HM.challengeRows([{ id: 'x', label: 'Seul', progress: 0, target: 1 }], 0, 0, rows);
    assert.equal(again, rows);
    assert.deepEqual(
        again.map((row) => row.on),
        [true, false, false]
    );
    assert.equal(required(again[0], 'challenge again[0]').count, '', 'single-step goals show no count');
    // Absent field: the mastery bits (masteryText compatible).
    const legacy = HM.challengeRows(undefined, 0b001, 1);
    assert.deepEqual(
        legacy.map((row) => [row.done, row.count]),
        [
            [true, ''],
            [false, ''],
            [false, '1/2'],
        ]
    );
    assert.equal(HM.challengesDone(legacy), 1);
    assert.equal(HM.progressText(125, 600, 's'), '2:05/10:00');
});

void test('Flow V4 HUD: hazard telegraph = next lower-line chasm / rock beyond the visible look-ahead', () => {
    const layouts = new Map<number, object>([
        [
            0,
            {
                act: 0,
                gaps: [{ id: 12, x0: 150, x1: 158 }],
                rocks: [
                    { id: 0, kind: 'rock', x0: 60, x1: 61.4 },
                    { id: 1, kind: 'pillar', x0: 200, x1: 203 },
                ],
            },
        ],
        [1, { act: 1, gaps: [], rocks: [{ id: 16, kind: 'rock', x0: 250, x1: 251 }] }],
    ]);
    const source = {
        plan: { actPlan: (act: number) => layouts.get(act) ?? { act, gaps: [], rocks: [] } },
    } as unknown as LayoutSource;
    const next = HM.nextHazard(source, 40, 30);
    assert.deepEqual([next.kind, next.ahead, next.id], ['rock', 20, 0]);
    assert.equal(HM.nextHazard(source, 70, 60).kind, null, 'beyond reach');
    assert.deepEqual([HM.nextHazard(source, 70, 90).kind, HM.nextHazard(source, 70, 90).ahead], ['gap', 80]);
    assert.equal(HM.nextHazard(source, 180, 25).kind, 'pillar');
    assert.equal(HM.nextHazard(source, 230, 30).kind, 'rock', 'crosses into the next act');
    // Portrait: 6.4 u visible ahead, 20 u/s → reach 44 u.
    const view = HM.hazardView(source, 40, 20, 6.4, 'ground', 'libre');
    assert.deepEqual([view.on, view.kind, view.label, view.distance], [true, 'rock', 'Rocher', '20 m']);
    assert.equal(HM.hazardView(source, 57, 20, 6.4, 'ground', 'libre').on, false, 'on screen: no marker');
    assert.equal(HM.hazardView(source, 40, 20, 6.4, 'skyway', 'libre').on, false, 'upper line');
    assert.equal(HM.hazardView(source, 40, 20, 6.4, 'ground', 'zen').on, false);
    const voyage = HM.hazardView(source, 40, 20, 6.4, 'ground', 'voyage');
    assert.deepEqual([voyage.on, voyage.distance], [true, ''], 'Voyage: words only');
    assert.equal(HM.hazardView(source, 120, 8, 6.4, 'ground', 'libre').on, false, 'slow: 24 u reach');
    assert.equal(HM.hazardView(source, 40, 20, 0, 'ground', 'libre').on, false, 'no camera frame yet');
    assert.equal(HM.visibleAhead({ riderScreen: { x: 78, pxPerUnit: 48.75 } }, 390), 6.4);
    assert.equal(HM.visibleAhead(null, 390), 0);
});
