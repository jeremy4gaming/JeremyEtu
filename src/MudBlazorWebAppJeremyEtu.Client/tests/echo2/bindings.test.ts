// Echo v2 : menu des commandes. Attributions par défaut, réattribution sans doublon, relecture des réglages sauvegardés,
// noms lisibles, joystick tactile et aide générée d'après les attributions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ACTIONS,
    bindKey,
    bindPad,
    defaultBindings,
    helpLines,
    joystick,
    keyLabel,
    keyMap,
    loadBindings,
    padLabel,
    readBindings,
    saveBindings,
} from '../../Scripts/echo2/Bindings.ts';

void test('par défaut : chaque action a une touche, aucune touche ne sert deux fois ; manette : boutons du jeu', () => {
    const b = defaultBindings();
    const seen = new Map<string, string>();
    for (const a of ACTIONS) {
        assert.ok(b.keys[a.id][0], `${a.id} a une touche`);
        for (const code of b.keys[a.id])
            if (code) {
                assert.ok(!seen.has(code), `${code} sert à ${seen.get(code)} et ${a.id}`);
                seen.set(code, a.id);
            }
    }
    assert.deepEqual(b.pad.jump, [0, null]);
    assert.deepEqual(b.pad.crouch, [6, 7]);
    for (const a of ACTIONS.filter((x) => !x.pad)) assert.deepEqual(b.pad[a.id], [null, null], a.id);
});

void test('réattribuer : une touche déjà prise est retirée de l’autre action, et c’est signalé', () => {
    const b = defaultBindings();
    assert.equal(bindKey(b, 'jump', 1, 'KeyJ'), 'attack'); // J frappait
    assert.deepEqual(b.keys.jump, ['Space', 'KeyJ']);
    assert.deepEqual(b.keys.attack, ['Mouse0', null]);
    // Sur l'autre emplacement de la même action : déplacée, sans doublon ni signalement.
    assert.equal(bindKey(b, 'jump', 0, 'KeyJ'), null);
    assert.deepEqual(b.keys.jump, ['KeyJ', null]);
    // Vider un emplacement.
    bindKey(b, 'recenter', 0, null);
    assert.deepEqual(b.keys.recenter, [null, null]);
    assert.ok(!keyMap(b).has('KeyC'));
    assert.deepEqual(keyMap(b).get('KeyJ'), ['jump']);
    // Manette.
    assert.equal(bindPad(b, 'attack', 0, 0), 'jump');
    assert.deepEqual(b.pad.jump, [null, null]);
    assert.deepEqual(b.pad.attack, [0, 3]);
});

void test('relecture : valeurs invalides ou absentes remplacées par défaut ; sauvegarde puis rechargement', () => {
    const b = readBindings({
        keys: { jump: ['KeyL', 42], attack: 'nope' },
        pad: { jump: [14, 5], forward: [1, 2] },
        mouse: { sensitivity: 99, invertY: true },
        touch: { show: 'always', size: 0.1, leftHanded: true },
    });
    assert.deepEqual(b.keys.jump, ['KeyL', null]);
    assert.deepEqual(b.keys.attack, defaultBindings().keys.attack);
    assert.deepEqual(b.pad.jump, [null, 5], 'croix directionnelle réservée à la course');
    assert.deepEqual(b.pad.forward, [null, null], 'la course reste aux sticks');
    assert.equal(b.mouse.sensitivity, 4);
    assert.equal(b.mouse.invertY, true);
    assert.equal(b.touch.show, 'always');
    assert.equal(b.touch.size, 0.7);
    assert.equal(b.touch.leftHanded, true);
    assert.deepEqual(readBindings('n’importe quoi'), defaultBindings());

    const store = new Map<string, string>();
    const storage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
    };
    bindKey(b, 'crouch', 0, 'KeyQ');
    saveBindings(b, storage);
    assert.deepEqual(loadBindings(storage), b);
    assert.deepEqual(loadBindings({ getItem: () => '{cassé' }), defaultBindings());
});

void test('noms lisibles : touches (disposition réelle si connue), souris, boutons de manette', () => {
    assert.equal(keyLabel('KeyW'), 'W');
    assert.equal(keyLabel('KeyW', new Map([['KeyW', 'z']])), 'Z', 'AZERTY');
    assert.equal(keyLabel('Space'), 'Espace');
    assert.equal(keyLabel('ShiftLeft'), 'Maj gauche');
    assert.equal(keyLabel('Mouse0'), 'Clic gauche');
    assert.equal(keyLabel('Digit3'), '3');
    assert.equal(keyLabel(null), '—');
    assert.equal(padLabel(0), 'A / Croix');
    assert.equal(padLabel(7), 'RT / R2');
    assert.equal(padLabel(null), '—');
});

void test('joystick tactile : zone morte, amplitude complète au bord, y de l’écran inversé', () => {
    assert.deepEqual(joystick(3, 0, 56), { x: 0, y: 0 });
    const full = joystick(0, -80, 56); // doigt vers le haut, au-delà du bord
    assert.ok(Math.abs(full.x) < 1e-9 && Math.abs(full.y - 1) < 1e-9);
    const half = joystick(30, 0, 56);
    assert.ok(half.x > 0.4 && half.x < 0.55, `mi-course ${half.x}`);
});

void test('aide générée : suit les réattributions', () => {
    const b = defaultBindings();
    const before = helpLines(
        b,
        new Map([
            ['KeyW', 'z'],
            ['KeyA', 'q'],
        ])
    );
    assert.match(before.keyboard, /^ZQSD courir/);
    assert.match(before.keyboard, /Espace ou K sauter/);
    assert.match(before.pad, /A \/ Croix sauter/);
    bindKey(b, 'jump', 1, null);
    bindPad(b, 'jump', 0, 1);
    const after = helpLines(b);
    assert.match(after.keyboard, /Espace sauter/);
    assert.match(after.pad, /B \/ Rond sauter/);
});
