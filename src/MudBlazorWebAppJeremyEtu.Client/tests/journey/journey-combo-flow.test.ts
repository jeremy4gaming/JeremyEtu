import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createCombo,
    comboActive,
    comboMultiplier,
    collectComboRelic,
    bankCombo,
    tickCombo,
    COMBO_GRACE,
    COMBO_SUPPORT_LINKS,
    COMBO_SUPPORT_TOPUP,
    comboTrick,
    TRICKS,
    COMBO_VARIETY_LINKS,
    GRAB_REPEAT_FACTORS,
    COMBO_REPEAT_FACTORS,
    rotationWeight,
    styleCombo,
    chainCallout,
    trickName,
    STYLE,
    COMBO_STYLE_LINKS,
    VARIETY_RECOVERY,
    COMBO_CHAIN_CALLOUT,
    CHAIN_NAMES,
    ROTATION_BONUS_LINKS,
} from '../../Scripts/journey/Combo.ts';
import { STEP, present } from './journey-combo-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

// ---- Horizons 3.0 Flow V3: extended trick grammar ----

void test('V3 rotations escalate: 250 / 650 / 1200 / 1900 points and 2 / 5 / 8 / 11 links for 1–4 turns', () => {
    assert.deepEqual([1, 2, 3, 4, 5].map(rotationWeight), [1, 2.6, 4.8, 7.6, 11]);
    const points = [],
        links = [];
    for (let turns = 1; turns <= 4; turns++) {
        const result = comboTrick(createCombo(), 'flip', { turns });
        assert.ok(result);
        points.push(result.points);
        links.push(result.links - COMBO_VARIETY_LINKS);
    }
    assert.deepEqual(points, [250, 650, 1200, 1900]);
    assert.deepEqual(links, [2, 5, 8, 11]);
    assert.equal(ROTATION_BONUS_LINKS, 1);
    // A clean triple opens a chain straight at ×4 (8 + variety = 9 links): the Flow trigger.
    const triple = createCombo();
    comboTrick(triple, 'flip', { turns: 3 });
    assert.equal(comboMultiplier(triple), 4);
    // The back flip (« salto arrière ») is its own kind: dearer, and a variety link after a front flip.
    const chain = createCombo();
    comboTrick(chain, 'flip', { turns: 1 });
    const back = comboTrick(chain, 'reverse', { turns: 2 });
    assert.ok(back);
    assert.equal(back.points, 715);
    assert.equal(back.variety, true);
    assert.equal(back.links, 2 * 2 + 1 + COMBO_VARIETY_LINKS);
});

void test('V3 grab variants and the « saisi » bonus: stretch keeps the steep grab ladder; flipGrab never opens nor counts as a trick', () => {
    const combo = createCombo();
    assert.deepEqual(
        [0, 1, 2, 3, 4, 5].map(() => present(comboTrick(combo, 'stretch')).points),
        [180, 135, 90, 45, 20, 20]
    );
    assert.equal(required(TRICKS['stretch'], 'TRICKS.stretch').repeat, GRAB_REPEAT_FACTORS);
    const air = createCombo();
    comboTrick(air, 'flip', { turns: 1 });
    comboTrick(air, 'grab');
    const tricks = air.tricks,
        support = air.support;
    tickCombo(air, 1.5, true);
    const bonus = comboTrick(air, 'flipGrab');
    assert.ok(bonus);
    assert.equal(bonus.points, 200);
    assert.equal(air.tricks, tricks, 'a bonus is not a trick');
    assert.equal(air.support, support);
    assert.equal(air.grace, COMBO_GRACE, 'but it refreshes the window like the tricks it rides on');
    assert.equal(comboTrick(createCombo(), 'flipGrab'), null);
    // Flow scale: points × scale after the decay; links unchanged.
    const scaled = comboTrick(createCombo(), 'flip', { turns: 2, scale: 2 });
    assert.ok(scaled);
    assert.equal(scaled.points, 1300);
    assert.equal(scaled.links, 5 + COMBO_VARIETY_LINKS);
});

void test('V3 fatigue: one kind spammed decays down the ladder; a chain cycling kinds stays near full value', () => {
    assert.deepEqual(COMBO_REPEAT_FACTORS, [1, 0.85, 0.7, 0.55, 0.4]);
    const spam = createCombo();
    const flips = Array.from({ length: 8 }, () => present(comboTrick(spam, 'flip', { turns: 1 })).factor);
    assert.deepEqual(flips, [1, 0.85, 0.7, 0.55, 0.4, 0.4, 0.4, 0.4]);
    // Front flip, back flip, grab, grind/cadence: 12 cycles still pay far more than a single kind.
    const varied = createCombo();
    let variedPoints = 0,
        spamPoints = 0;
    const spamOnly = createCombo();
    for (let cycle = 0; cycle < 12; cycle++) {
        variedPoints += present(comboTrick(varied, 'flip', { turns: 1 })).points;
        variedPoints += present(comboTrick(varied, 'reverse', { turns: 1 })).points;
        variedPoints += present(comboTrick(varied, 'grab')).points;
        for (let i = 0; i < 3; i++) spamPoints += present(comboTrick(spamOnly, 'flip', { turns: 1 })).points;
    }
    assert.ok(variedPoints > spamPoints * 1.6, `varied ${variedPoints} vs spam ${spamPoints}`);
    // Three kinds in rotation: each kind recovers 2 × VARIETY_RECOVERY per cycle (net +0.1),
    // so after 12 cycles the flip is still on the second rung; four kinds would never decay.
    assert.ok(
        present(comboTrick(varied, 'flip', { turns: 1 })).factor >=
            required(COMBO_REPEAT_FACTORS[1], 'COMBO_REPEAT_FACTORS[1]'),
        `fatigue ${varied.fatigue['flip']}`
    );
    assert.ok(VARIETY_RECOVERY < 0.5, 'two kinds alternating still decay (no infinite full-value ping-pong)');
    const pingPong = createCombo();
    let last = 1;
    for (let i = 0; i < 30; i++) {
        last = present(comboTrick(pingPong, 'flip', { turns: 1 })).factor;
        comboTrick(pingPong, 'grab');
    }
    assert.ok(last < 1, 'alternating two kinds decays slowly');
    // Bonus kinds never forgive fatigue.
    const bonus = createCombo();
    comboTrick(bonus, 'flip', { turns: 1 });
    const before = bonus.fatigue['flip'];
    comboTrick(bonus, 'flipGrab');
    assert.equal(bonus.fatigue['flip'], before);
});

void test('V3 style links: never open a chain, capped per trick, separate from relic support; exploit replay stays bounded', () => {
    const idle = createCombo();
    for (const source of Object.keys(STYLE)) assert.equal(styleCombo(idle, source), 0);
    assert.equal(comboActive(idle), false);
    assert.throws(() => styleCombo(idle, 'spin'), RangeError);
    const combo = createCombo();
    comboTrick(combo, 'flip', { turns: 1 });
    const links = combo.links;
    for (let i = 0; i < 5; i++) styleCombo(combo, 'perfect');
    assert.equal(combo.links, links + COMBO_STYLE_LINKS, 'capped');
    assert.equal(
        combo.pending,
        250 + 5 * required(STYLE['perfect'], 'STYLE.perfect').points,
        'points keep adding to the stake'
    );
    // Relic support has its own allowance on top.
    collectComboRelic(combo, 50);
    collectComboRelic(combo, 50);
    collectComboRelic(combo, 50);
    assert.equal(combo.links, links + COMBO_STYLE_LINKS + COMBO_SUPPORT_LINKS);
    // A new trick re-arms both allowances.
    comboTrick(combo, 'grab');
    assert.equal(combo.style, 0);
    assert.equal(combo.support, 0);
    // Exploit replay: one flip, then passive riding with a relic, a perfect launch and a
    // landing boost every 0.3 s. The chain banks within COMBO_GRACE + (support + style) top-ups.
    const limit = COMBO_GRACE + (COMBO_SUPPORT_LINKS + COMBO_STYLE_LINKS) * COMBO_SUPPORT_TOPUP;
    const replay = createCombo();
    comboTrick(replay, 'flip', { turns: 1 });
    let t = 0,
        banked = null,
        peak = 0,
        next = 0;
    while (!banked && t < 20) {
        if (t >= next) {
            collectComboRelic(replay, 100);
            styleCombo(replay, 'perfect');
            styleCombo(replay, 'boost');
            styleCombo(replay, 'close');
            next += 0.3;
        }
        if (comboActive(replay)) peak = Math.max(peak, comboMultiplier(replay));
        banked = tickCombo(replay, STEP, true);
        t += STEP;
    }
    assert.ok(banked && t <= limit + STEP, `banked after ${t.toFixed(2)} s (limit ${limit} s)`);
    assert.ok(peak <= 3, `peak ×${peak}`);
    assert.equal(banked.links, 3 + COMBO_SUPPORT_LINKS + COMBO_STYLE_LINKS);
});

void test('V3 named chains: « Enchaînement ×N » from 4 tricks; named sequences once per chain with their bonus', () => {
    const combo = createCombo();
    assert.equal(chainCallout(combo), null, 'no chain, no callout');
    comboTrick(combo, 'grind', { railId: 1 });
    assert.equal(chainCallout(combo), null);
    comboTrick(combo, 'cadence', { railId: 1 });
    comboTrick(combo, 'flip', { turns: 1 });
    const pending = combo.pending,
        links = combo.links;
    const song = chainCallout(combo);
    assert.ok(song);
    assert.ok(song.special);
    assert.equal(song.special.id, 'chantDuCiel');
    assert.equal(song.name, 'Chant du ciel');
    assert.equal(combo.pending, pending + song.bonus);
    assert.equal(combo.links, links + 1);
    comboTrick(combo, 'reverse', { turns: 1 });
    const back = chainCallout(combo, 2);
    assert.ok(back);
    assert.ok(back.special);
    assert.equal(back.special.id, 'allerRetour');
    assert.equal(back.bonus, 300, 'scaled by Flow');
    comboTrick(combo, 'flip', { turns: 1 });
    const plain = chainCallout(combo);
    assert.ok(plain);
    assert.equal(plain.special, null, 'each name once per chain');
    assert.equal(plain.name, 'Enchaînement');
    assert.equal(plain.count, 5);
    assert.ok(plain.count >= COMBO_CHAIN_CALLOUT);
    comboTrick(combo, 'grab');
    assert.equal(present(present(chainCallout(combo)).special).id, 'palette', 'five distinct kinds');
    assert.equal(CHAIN_NAMES.length, 3);
    // A new chain can call the names again.
    bankCombo(combo);
    assert.equal(combo.named, 0);
    assert.equal(combo.sequence.length, 0);
});

void test('V3 trick names: saltos by rotations, « arrière », « saisi », grab variants; quiet names never show a digit', () => {
    assert.equal(trickName('flip', 1), 'Salto');
    assert.equal(trickName('flip', 2), 'Double salto');
    assert.equal(trickName('flip', 3), 'Triple salto');
    assert.equal(trickName('flip', 4), 'Quadruple salto');
    assert.equal(trickName('flip', 5), 'Salto ×5');
    assert.equal(trickName('reverse', 1), 'Salto arrière');
    assert.equal(trickName('reverse', 2, true), 'Double salto arrière saisi');
    assert.equal(trickName('flip', 1, true), 'Salto saisi');
    assert.equal(trickName('grab'), 'Saisie');
    assert.equal(trickName('stretch'), 'Saisie tendue');
    for (let turns = 1; turns < 9; turns++) {
        for (const kind of ['flip', 'reverse'])
            assert.doesNotMatch(required(trickName(kind, turns, turns % 2 === 0, true), 'trickName'), /\d/);
    }
});
