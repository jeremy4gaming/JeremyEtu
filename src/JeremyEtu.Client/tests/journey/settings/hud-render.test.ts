// The HUD in the page (runtime/hud-view/): written only where it changed, and read aloud without repeating itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCombo } from '../../../Scripts/journey/combo.ts';
import { hudModel } from '../../../Scripts/journey/runtime/hud/model.ts';
import { STORM_RISE_LABEL } from '../../../Scripts/journey/runtime/hud/views.ts';
import { clearStory, renderHud, renderStory } from '../../../Scripts/journey/runtime/hud-view.ts';
import type { Hud } from '../../../Scripts/journey/runtime/hud-view.ts';
import { createState, type JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { createStory, storyMemory } from '../../../Scripts/journey/runtime/hud-view/story.ts';

/** What the HUD uses of an element. */
function fakeNode() {
    const classes = new Set<string>(),
        style: Record<string, string> = {};
    return {
        textContent: '',
        hidden: false,
        dataset: {} as Record<string, string | undefined>,
        attributes: {} as Record<string, string>,
        style: { ...style, setProperty: (name: string, value: string) => (style[name] = value) },
        properties: style,
        get className() {
            return [...classes].join(' ');
        },
        set className(names: string) {
            classes.clear();
            for (const name of names.split(' ')) classes.add(name);
        },
        classList: {
            toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
            contains: (name: string) => classes.has(name),
        },
        setAttribute(name: string, value: string) {
            this.attributes[name] = value;
        },
    };
}

function fakeHud() {
    const nodes: Record<string, ReturnType<typeof fakeNode>> = {};
    const ref = (name: string) => (nodes[name] ??= fakeNode());
    const hud = {
        root: fakeNode(),
        refs: new Proxy({}, { get: (_, name) => ref(name as string) }),
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        phase: 'playing',
        layout: '',
        mode: 'libre',
        noticeUntil: 0,
        pulse: { notice: false, combo: false, badge: false, trick: false },
        live: { pending: null, priority: 0, last: -1e9, route: null, combo: false, flow: false, storm: false },
        story: createStory(),
        storyShown: undefined,
        off: [],
    } as unknown as Hud;
    return { hud, ref };
}

const text = 'SALTO ARRIÈRE · ENCHAÎNEMENT ×4';
const notice = `${text} · +550 ×2`;

function chain(): JourneyState {
    const state = Object.assign(createState(), {
        x: 1234.5,
        score: 45678,
        speed: 21,
        mastery: 0b001,
        grounded: false,
        runSeconds: 60,
        combo: { ...createCombo(), links: 4, tricks: 2, pending: 1250, grace: 0.3 },
        trickCallout: { text, t: 59.8, points: 550 },
        notice,
        noticeUntil: 9000,
        noticePriority: 2,
    });
    Object.assign(state.lastLaunch, { perfect: true, t: 59.5 });
    Object.assign(state.flow, { enabled: true, active: true, gauge: 0.75, timeLeft: 6, level: 2 });
    Object.assign(state.storm, { enabled: true, active: true, gap: 9, danger: 0.93, warn: 2, lastChance: true });
    return state;
}

void test('HUD: a chain in the air, under Flow, with the storm on its heels', () => {
    const { hud, ref } = fakeHud();
    renderHud(hud, hudModel(chain(), 0), 0);
    const texts = (...names: string[]) => names.map((name) => ref(name).textContent);
    assert.deepEqual(texts('score', 'speed', 'coins'), [hud.format.format(45678), '21', '0']);
    assert.equal(ref('combo').dataset['live'], 'on');
    assert.equal(ref('comboPoints').textContent, `+${hud.format.format(1250)} en jeu`);
    assert.deepEqual(texts('trickName', 'trickPoints', 'tag0'), ['Salto arrière', '+550 ×2', 'ENCHAÎNEMENT ×4']);
    assert.equal(ref('tag1').hidden, true);
    assert.deepEqual([ref('badge').hidden, ref('badgeText').textContent], [false, 'Parfait']);
    assert.equal(ref('notice').hidden, true, 'the trick already shows it');
    assert.equal(ref('live').textContent, notice, 'but it is read aloud');
    assert.deepEqual(texts('flowLabel', 'flowTime'), ['Flow II', '6 s']);
    assert.equal(ref('flowFill').properties['--hz-v'], '0.75');
    assert.deepEqual(texts('stormLabel', 'stormText'), ['Dernière chance', '9 m']);
    assert.deepEqual([ref('storm').dataset['warn'], ref('stormEdge').dataset['warn']], ['3', '3']);
    assert.equal(ref('stormFill').properties['--hz-v'], '0.93');
    assert.equal(ref('hazard').hidden, true);
    assert.equal(ref('touch').dataset['air'], 'on');
    assert.deepEqual([hud.root.dataset['flow'], hud.root.dataset['storm']], ['on', 'on']);
    assert.deepEqual([ref('c0').dataset['done'], ref('c1').dataset['done']], ['on', 'off']);
});

void test('HUD: nothing is written twice, and a challenge ticks only when it is completed in front of the player', () => {
    const { hud, ref } = fakeHud();
    const state = chain();
    renderHud(hud, hudModel(state, 0), 0);
    for (const name of ['score', 'trickName', 'notice', 'stormLabel']) ref(name).textContent = 'untouched';
    renderHud(hud, hudModel(state, 1), 1);
    for (const name of ['score', 'trickName', 'notice', 'stormLabel'])
        assert.equal(ref(name).textContent, 'untouched', name);

    state.mastery = 0b011;
    renderHud(hud, hudModel(state, 2), 2);
    assert.equal(ref('c1').dataset['done'], 'on');
    assert.equal(ref('c1').classList.contains('tick'), true);
    assert.equal(ref('c0').classList.contains('tick'), false, 'it was done before');
});

void test('HUD: the storm comes in with its name, read aloud once', () => {
    const { hud, ref } = fakeHud();
    const state = createState();
    Object.assign(state.storm, { enabled: true, gap: 70 });
    state.runSeconds = 5;
    renderHud(hud, hudModel(state, 0), 0);
    assert.deepEqual([ref('storm').hidden, hud.root.dataset['storm']], [true, 'off'], 'still forming');

    Object.assign(state.storm, { active: true, gap: 64, danger: 0.2 });
    state.runSeconds = state.storm.params.grace;
    renderHud(hud, hudModel(state, 2000), 2000);
    assert.deepEqual([ref('storm').hidden, ref('storm').dataset['rise']], [false, 'on']);
    assert.deepEqual([ref('stormLabel').textContent, ref('live').textContent], [STORM_RISE_LABEL, STORM_RISE_LABEL]);

    ref('live').textContent = '';
    state.runSeconds += 1;
    renderHud(hud, hudModel(state, 4000), 4000);
    assert.equal(ref('live').textContent, '');
    state.runSeconds += 4;
    renderHud(hud, hudModel(state, 6000), 6000);
    assert.deepEqual([ref('storm').dataset['rise'], ref('stormLabel').textContent], ['off', 'Tempête']);
});

void test('HUD: a memory of Voyage is counted with those of earlier runs, then its line goes', () => {
    const { hud, ref } = fakeHud();
    const lights = () => ['s0', 's1', 's2'].map((name) => ref(name).classList.contains('done'));
    clearStory(hud);
    assert.deepEqual([ref('memory').hidden, lights()], [true, [false, false, false]]);
    storyMemory(hud.story, 12);
    renderStory(hud, 12.1, [true, false, true]);
    assert.deepEqual([ref('memory').hidden, ref('memoryText').textContent], [false, 'Souvenir 2/3']);
    assert.deepEqual(lights(), [true, false, true]);
    renderStory(hud, 20, [true, false, true]);
    assert.deepEqual([ref('memory').hidden, lights()], [true, [true, false, true]]);
    clearStory(hud);
    assert.deepEqual(lights(), [false, false, false], 'a new run starts without them');
});
