// The HUD in the page (runtime/hud-view/): written only where it changed, and read aloud without repeating itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCombo } from '../../../Scripts/journey/combo.ts';
import { hudModel } from '../../../Scripts/journey/runtime/hud/model.ts';
import { createStory } from '../../../Scripts/journey/runtime/hud/story.ts';
import { renderHud, type Hud } from '../../../Scripts/journey/runtime/hud-view.ts';
import { createState, type JourneyState } from '../../../Scripts/journey/runtime/state.ts';

/** What the HUD uses of an element. */
function fakeNode() {
    const classes = new Set<string>(),
        properties: Record<string, string> = {};
    return {
        textContent: '',
        hidden: false,
        dataset: {} as Record<string, string | undefined>,
        properties,
        style: { transform: '', setProperty: (name: string, value: string) => (properties[name] = value) },
        classList: {
            toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
            contains: (name: string) => classes.has(name),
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
        live: { pending: null, priority: 0, last: -1e9 },
        story: createStory(),
        off: [],
    } as unknown as Hud;
    const texts = (...names: string[]) => names.map((name) => ref(name).textContent);
    return { hud, ref, texts };
}

const text = 'Salto arrière · enchaînement ×4';
const notice = `${text} · +550 ×2`;

function chain(): JourneyState {
    const state = Object.assign(createState(), {
        x: 1234.5,
        score: 45678,
        grounded: false,
        runSeconds: 60,
        combo: { ...createCombo(), links: 4, tricks: 2, pending: 1250, grace: 0.3 },
        trickCallout: { text, t: 59.8, points: 550 },
        notice,
        noticeUntil: 9000,
        noticePriority: 2,
    });
    Object.assign(state.flow, { enabled: true, active: true, gauge: 0.75, timeLeft: 6, level: 2 });
    Object.assign(state.storm, { enabled: true, active: true, gap: 9, danger: 0.93, warn: 2, lastChance: true });
    return state;
}

void test('HUD: a chain in the air, under Flow, with the storm on its heels', () => {
    const { hud, ref, texts } = fakeHud();
    renderHud(hud, hudModel(chain(), null, 0), 0);
    assert.deepEqual(texts('count', 'beside'), [hud.format.format(45678), '1234 m']);
    assert.deepEqual([ref('combo').hidden, ref('combo').dataset['closing']], [false, 'on'], 'the time runs out');
    assert.match(ref('chain').textContent, /^\+1.250 ×\d$/u);
    assert.deepEqual(texts('trickName', 'trickDetail'), ['Salto arrière', 'enchaînement ×4 · +550 ×2']);
    assert.equal(ref('message').hidden, true, 'the trick already shows it');
    assert.equal(ref('live').textContent, notice, 'but it is read aloud');
    assert.deepEqual([ref('flowLabel').textContent, ref('flow').dataset['level']], ['Flow II · 6 s', '2']);
    assert.deepEqual([ref('flow').properties['--at'], ref('way').properties['--at']], ['0.75', '0.93']);
    assert.deepEqual([ref('way').dataset['warn'], ref('wayLabel').textContent], ['3', 'Dernière chance · 9 m']);
    assert.deepEqual(
        [ref('hazard').hidden, ref('goals').dataset['on'], ref('touch').dataset['air']],
        [true, 'off', 'on']
    );
});

void test('HUD: nothing is written twice; the entrance of a trick plays again for the next one only', () => {
    const { hud, ref } = fakeHud();
    const state = chain();
    renderHud(hud, hudModel(state, null, 0), 0);
    const turn = ref('trick').dataset['turn'];
    const names = ['count', 'trickName', 'wayLabel', 'chain'];
    for (const name of names) ref(name).textContent = 'untouched';
    renderHud(hud, hudModel(state, null, 1), 1);
    for (const name of names) assert.equal(ref(name).textContent, 'untouched', name);
    assert.equal(ref('trick').dataset['turn'], turn);

    state.trickCallout = { text, t: 60, points: 550 };
    renderHud(hud, hudModel(state, null, 2), 2);
    assert.notEqual(ref('trick').dataset['turn'], turn);
});

void test('HUD: a line fills at once, and empties slowly', () => {
    const { hud, ref } = fakeHud();
    const state = chain();
    const isSnap = (gauge: number) => {
        state.flow.gauge = gauge;
        renderHud(hud, hudModel(state, null, 0), 0);
        return ref('flow').classList.contains('is-snap');
    };
    assert.deepEqual([isSnap(0.5), isSnap(0.4), isSnap(0.9)], [true, false, true]);
});

void test('HUD: a message is said once, never faster than a voice can say it', () => {
    const { hud, ref } = fakeHud();
    const state = createState();
    const say = (words: string, now: number) => {
        Object.assign(state, { notice: words, noticeUntil: now + 2000, noticePriority: 1 });
        renderHud(hud, hudModel(state, null, now), now);
        return ref('live').textContent;
    };
    assert.equal(say('Mission accomplie', 0), 'Mission accomplie');
    assert.deepEqual([ref('message').hidden, ref('messageText').textContent], [false, 'Mission accomplie']);
    assert.equal(say('Succès · Brise', 500), 'Mission accomplie', 'too early');
    renderHud(hud, hudModel(state, null, 1600), 1600);
    assert.equal(ref('live').textContent, 'Succès · Brise');

    const told = { kind: 'chapter', lead: 'Chapitre II · jour', text: 'Le vent' } as const;
    renderHud(hud, hudModel(state, told, 3200), 3200);
    assert.deepEqual([ref('message').dataset['kind'], ref('messageLead').textContent], ['chapter', told.lead]);
    assert.equal(ref('live').textContent, 'Chapitre II · jour · Le vent');
});
