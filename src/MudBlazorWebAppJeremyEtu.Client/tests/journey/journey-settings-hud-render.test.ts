import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Hud } from '../../Scripts/journey/runtime/HudView.ts';
import type { StormView } from '../../Scripts/journey/runtime/HudModel.ts';
import { required } from '../../Scripts/shared/required.ts';

const HM = await import('../../Scripts/journey/runtime/HudModel.ts');
const { renderHud } = await import('../../Scripts/journey/runtime/HudView.ts');

// Minimal DOM stand-ins: renderHud only writes textContent / hidden / className /
// dataset / classList / style / setAttribute on cached refs.
interface FakeNode {
    textContent: string;
    hidden: boolean;
    className: string;
    dataset: Record<string, string | undefined>;
    attributes: Record<string, string>;
    props: Record<string, string>;
    classList: { toggle(name: string, on: boolean): void; contains(name: string): boolean };
    style: { transform: string; props?: Record<string, string>; setProperty(name: string, value: string): void };
    setAttribute(name: string, value: string): void;
}

function fakeNode(): FakeNode {
    const classes = new Set<string>();
    return {
        textContent: '',
        hidden: false,
        className: '',
        dataset: {},
        attributes: {},
        props: {},
        classList: {
            toggle(name, on) {
                if (on) classes.add(name);
                else classes.delete(name);
            },
            contains: (name) => classes.has(name),
        },
        style: {
            transform: '',
            setProperty(name, value) {
                this.props ??= {};
                this.props[name] = value;
            },
        },
        setAttribute(name, value) {
            this.attributes[name] = value;
        },
    };
}

function renderFixture() {
    const refs = new Proxy({} as Record<string, FakeNode>, {
        get: (target, key) => (target[key as string] ??= fakeNode()),
    });
    const ref = (name: string) => required(refs[name], `ref ${name}`);
    const hud = {
        root: fakeNode(),
        refs,
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        mode: 'libre',
        noticeUntil: 0,
        pulse: false,
        comboPulse: false,
        live: { pending: null, priority: 0, last: -1e9, lastRoute: null, comboOpen: false },
    } as unknown as Hud;
    const callout = { text: 'SALTO ARRIÈRE · ENCHAÎNEMENT ×4', t: 5, points: 550 };
    const notice = `${callout.text} · +550 ×2`;
    const model = {
        biome: 'Dunes',
        distance: 1234,
        coins: 3,
        score: 45678,
        speed: 21,
        online: 2,
        milestone: 0.5,
        mastery: 1,
        masteryText: 'Défis 1/3 · figure',
        challenges: HM.challengeRows(null, 1, 0),
        comboMultiplier: 2,
        comboPoints: 1250,
        comboGrace: 0.3,
        notice,
        noticeUntil: 9000,
        noticePriority: 2,
        routeHint: null,
        showControls: false,
        flowV: HM.flowView({ enabled: true, active: true, timeLeft: 6, level: 2, gauge: 1 }, 'libre'),
        stormV: HM.stormView({ enabled: true, gap: 9, danger: 0.93, warn: 2, lastChance: true }, 'libre'),
        callout: HM.calloutView(callout, 5.2, notice, true, false),
        badge: HM.badgeView({ perfect: true, t: 5 }, 5.2, notice, true, 9000),
        hazard: HM.hazardView(null, 0, 0, 0, 'ground', 'libre'),
        hazardY: 400,
        air: true,
        noticeHidden: false,
    };
    model.noticeHidden = model.callout.dup || model.badge.close;
    return { hud, ref, model, notice };
}

type Fixture = ReturnType<typeof renderFixture>;

function assertFirstRender({ hud, ref }: Fixture, notice: string) {
    assert.equal(ref('score').textContent, hud.format.format(45678));
    assert.equal(ref('speed').textContent, '21');
    assert.equal(ref('combo').dataset['live'], 'on');
    assert.equal(ref('comboPoints').textContent, `+${hud.format.format(1250)} en jeu`);
    assert.equal(ref('notice').hidden, true, 'duplicate notice hidden');
    assert.equal(ref('live').textContent, notice, 'still spoken');
    assert.deepEqual(
        [
            ref('trick').dataset['on'],
            ref('trickName').textContent,
            ref('trickPoints').textContent,
            ref('tag0').textContent,
            ref('tag1').hidden,
        ],
        ['on', 'Salto arrière', '+550 ×2', 'ENCHAÎNEMENT ×4', true]
    );
    assert.deepEqual([ref('badge').hidden, ref('badgeText').textContent], [false, 'Parfait']);
    assert.deepEqual(
        [
            ref('flow').dataset['active'],
            ref('flow').dataset['level'],
            ref('flowLabel').textContent,
            ref('flowTime').textContent,
        ],
        ['on', '2', 'Flow II', '6 s']
    );
    assert.equal(ref('flowFill').style.props?.['--hz-v'], '0.75');
    assert.deepEqual(
        [
            ref('storm').dataset['warn'],
            ref('stormLabel').textContent,
            ref('stormText').textContent,
            ref('stormEdge').dataset['warn'],
        ],
        ['3', 'Dernière chance', '9 m', '3']
    );
    assert.equal(ref('stormFill').style.props?.['--hz-v'], '0.93');
    assert.equal(ref('hazard').hidden, true);
    assert.equal(ref('touch').dataset['air'], 'on');
    assert.equal(hud.root.dataset['flow'], 'on');
    assert.deepEqual(
        [ref('c0').dataset['done'], ref('c1').dataset['done'], ref('c0Label').textContent],
        ['on', 'off', 'Une figure propre']
    );
}

// V6 (ISS-038): grace → hidden (portrait strip freed); chase start → rise, spoken once.
function assertStormRise({ hud, ref, model }: Fixture) {
    const storm = {} as StormView;
    model.stormV = HM.stormView({ enabled: true, active: false, gap: 70, danger: 0, warn: 0 }, 'libre', storm, 5);
    renderHud(hud, model, 3);
    assert.deepEqual(
        [ref('storm').hidden, hud.root.dataset['storm'], ref('stormEdge').dataset['warn']],
        [true, 'off', '0']
    );
    model.stormV = HM.stormView({ enabled: true, active: true, gap: 64, danger: 0.2, warn: 0 }, 'libre', storm, 35.2);
    hud.live.pending = null;
    renderHud(hud, model, 1e6);
    assert.deepEqual(
        [
            ref('storm').hidden,
            hud.root.dataset['storm'],
            ref('storm').dataset['rise'],
            ref('stormEdge').dataset['rise'],
            ref('stormLabel').textContent,
        ],
        [false, 'on', 'on', 'on', HM.STORM_RISE_LABEL]
    );
    assert.equal(ref('live').textContent, HM.STORM_RISE_LABEL, 'spoken');
    model.stormV = HM.stormView({ enabled: true, active: true, gap: 60, danger: 0.25, warn: 0 }, 'libre', storm, 40);
    renderHud(hud, model, 2e6);
    assert.deepEqual([ref('storm').dataset['rise'], ref('stormLabel').textContent], ['off', 'Tempête']);
}

void test('Flow V4 HUD: renderHud writes the callout, hides the duplicate notice, drives gauges through --hz-v', () => {
    const fixture = renderFixture();
    const { hud, ref, model, notice } = fixture;
    renderHud(hud, model, 0);
    assertFirstRender(fixture, notice);
    // Second pass with nothing changed writes nothing (cached values).
    const before = ref('trickName').textContent;
    ref('trickName').textContent = 'sentinel';
    renderHud(hud, model, 1);
    assert.equal(ref('trickName').textContent, 'sentinel', 'no rewrite on an unchanged key');
    ref('trickName').textContent = before;
    // A challenge completing plays its tick once.
    model.challenges = HM.challengeRows(null, 0b011, 0, model.challenges);
    renderHud(hud, model, 2);
    assert.equal(ref('c1').dataset['done'], 'on');
    assert.equal(ref('c1').classList.contains('tick'), true);
    assert.equal(ref('c0').classList.contains('tick'), false, 'already done at the first render');
    assert.equal(hud.root.dataset['storm'], 'on');
    assertStormRise(fixture);
});
