import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createCombo,
    comboActive,
    comboMultiplier,
    comboValue,
    extendCombo,
    supportCombo,
    collectComboRelic,
    bankCombo,
    loseCombo,
    tickCombo,
    COMBO_GRACE,
    COMBO_MAX_MULTIPLIER,
    COMBO_SUPPORT_TOPUP,
    FLIP_LINKS,
    FLIP_POINTS,
    SKYWAY_LINKS,
    comboTrick,
    pauseGrace,
    resumeGrace,
    railAccrue,
    classifyLanding,
    TRICKS,
    COMBO_VARIETY_LINKS,
    COMBO_HOLD_LIMIT,
    RAIL_ACCRUAL_CAP,
    COMBO_RAIL_MEMORY,
    GRAB_REPEAT_FACTORS,
} from '../../Scripts/journey/Combo.ts';
import type { TrickParams, TrickResult } from '../../Scripts/journey/Combo.ts';
import { STEP, present, comboHeld } from './journey-combo-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

type Step = [kind: string, params?: TrickParams];

// ---- H2-009 widened tricks: comboTrick, variety, decay, rail hold ----

void test('comboTrick: first kind in a chain earns a variety link; repeats decay points, never links', () => {
    const combo = createCombo();
    const flips: TrickResult[] = [];
    for (let index = 0; index < 6; index++) flips.push(present(comboTrick(combo, 'flip', { turns: 1 })));
    // Flow V3 ladder: 1 / .85 / .7 / .55 / .4 (floor).
    assert.deepEqual(
        flips.map((result) => result.points),
        [250, 215, 175, 140, 100, 100]
    );
    assert.deepEqual(
        flips.map((result) => result.links),
        [3, 2, 2, 2, 2, 2]
    );
    assert.deepEqual(
        flips.map((result) => result.multiplier),
        [2, 2, 3, 4, 4, 5]
    );
    assert.deepEqual(
        flips.map((result) => result.variety),
        [true, false, false, false, false, false]
    );
    assert.deepEqual(
        flips.map((result) => result.factor),
        [1, 0.85, 0.7, 0.55, 0.4, 0.4]
    );
    assert.equal(required(flips[0], 'flips[0]').opened, true);
    assert.equal(required(flips[1], 'flips[1]').opened, false);
    assert.equal(combo.tricks, 6);
    assert.equal(combo.kinds['flip'], 6);
    assert.equal(combo.variety, 1);
    // Three grabs in one jump: 120 + 90 + 60, then the 30 floor.
    const grabs = [0, 1, 2, 3].map(() => present(comboTrick(combo, 'grab')).points);
    assert.deepEqual(grabs, [120, 90, 60, 30]);
    assert.equal(combo.variety, 2);
    // Multi-turn flip (Flow V3: escalating, 250 + 400) and a trick landing onto
    // the skyway (uncapped skyway link).
    const fresh = createCombo();
    const double = comboTrick(fresh, 'flip', { turns: 2, skyway: true });
    assert.ok(double);
    assert.equal(double.points, 650);
    assert.equal(double.links, 2 * FLIP_LINKS + 1 + COMBO_VARIETY_LINKS + SKYWAY_LINKS);
    assert.equal(fresh.grace, COMBO_GRACE);
    // Decay and variety restart with a new chain.
    bankCombo(fresh);
    assert.equal(fresh.kinds['flip'], 0);
    assert.equal(present(comboTrick(fresh, 'flip', { turns: 1 })).points, FLIP_POINTS);
});

void test('comboTrick: a full line (flip onto a rail, accrual, cadence, grab) reaches x4 with 9 links', () => {
    const combo = createCombo();
    comboTrick(combo, 'flip', { turns: 1 });
    const grind = comboTrick(combo, 'grind', { railId: 'a3-r0' });
    assert.ok(grind);
    assert.equal(grind.trick, true);
    assert.equal(grind.points, required(TRICKS['grind'], 'TRICKS.grind').points);
    assert.equal(comboHeld(combo), true);
    // 3 s on the rail (fixed step): accrual capped at 120, grace frozen.
    let accrued = 0;
    for (let index = 0; index < 360; index++) {
        accrued += railAccrue(combo, STEP);
        assert.equal(tickCombo(combo, STEP, true), null);
    }
    assert.equal(accrued, RAIL_ACCRUAL_CAP);
    assert.equal(combo.grace, COMBO_GRACE);
    const cadence = comboTrick(combo, 'cadence', { railId: 'a3-r0' });
    assert.ok(cadence);
    assert.equal(cadence.points, required(TRICKS['cadence'], 'TRICKS.cadence').points);
    assert.equal(comboHeld(combo), false, 'the cadence hop releases the rail hold');
    comboTrick(combo, 'grab');
    assert.equal(combo.links, 9);
    assert.equal(comboMultiplier(combo), 4);
    assert.equal(combo.pending, 250 + 100 + 120 + 150 + 120);
    assert.equal(combo.variety, 4);
    assert.deepEqual(bankCombo(combo), { points: 740 * 4, multiplier: 4, links: 9 });
    assert.equal(combo.rails.length, 0);
    assert.equal(combo.cadences.length, 0);
});

void test('grind anti-farm: only the first landing on each rail is a trick; cadence once per rail', () => {
    const combo = createCombo();
    const first = comboTrick(combo, 'grind', { railId: 7 });
    assert.ok(first);
    assert.equal(first.opened, true, 'an air-entered grind is a trick and opens a chain');
    assert.equal(first.links, 1 + COMBO_VARIETY_LINKS);
    for (let index = 0; index < 120; index++) railAccrue(combo, STEP);
    resumeGrace(combo); // mid-rail hop (not a cadence)
    tickCombo(combo, 0.5, true);
    const again = comboTrick(combo, 'grind', { railId: 7 });
    assert.ok(again);
    assert.equal(again.trick, false);
    assert.equal(again.points, 0);
    assert.equal(again.links, 1, 'support: first capped support link');
    assert.equal(combo.tricks, 1);
    assert.ok(Math.abs(combo.grace - (1.5 + COMBO_SUPPORT_TOPUP)) < 1e-9, 'support top-up, not a full refresh');
    assert.equal(comboHeld(combo), true, 'still on the rail: hold again');
    // The per-rail accrual cap spans both visits of rail 7.
    let accrued = 0;
    for (let index = 0; index < 600; index++) accrued += railAccrue(combo, STEP);
    assert.equal(accrued, RAIL_ACCRUAL_CAP - 40);
    // Farming the same rail stops adding links after the support allowance.
    resumeGrace(combo);
    comboTrick(combo, 'grind', { railId: 7 });
    resumeGrace(combo);
    const linksAtCap = combo.links;
    comboTrick(combo, 'grind', { railId: 7 });
    assert.equal(combo.links, linksAtCap);
    // A new rail is a trick again (second grind of the chain: x0.85) and resets accrual.
    const next = comboTrick(combo, 'grind', { railId: 8 });
    assert.ok(next);
    assert.equal(next.trick, true);
    assert.equal(next.points, 85);
    assert.equal(next.variety, false);
    assert.equal(railAccrue(combo, 0.5), 20);
    // Cadence: once per rail id per chain.
    assert.equal(present(comboTrick(combo, 'cadence', { railId: 8 })).trick, true);
    pauseGrace(combo);
    const second = comboTrick(combo, 'cadence', { railId: 8 });
    assert.ok(second);
    assert.equal(second.trick, false);
    assert.equal(second.points, 0);
    assert.equal(comboHeld(combo), false, 'a demoted cadence still leaves the rail');
});

void test('rail hold pauses grounded grace until resumed, expires as a safety net and never outlives the chain', () => {
    const combo = createCombo();
    // Passive: nothing opens or holds a chain.
    pauseGrace(combo);
    assert.equal(comboHeld(combo), false);
    assert.equal(combo.hold, false);
    assert.equal(railAccrue(combo, 1), 0);
    assert.equal(comboActive(combo), false);
    comboTrick(combo, 'grind', { railId: 'x' });
    assert.equal(tickCombo(combo, 4, true), null);
    assert.equal(combo.grace, COMBO_GRACE);
    resumeGrace(combo);
    let elapsed = 0;
    let banked = null;
    while (!banked && elapsed < 5) {
        banked = tickCombo(combo, STEP, true);
        elapsed += STEP;
    }
    assert.ok(Math.abs(elapsed - COMBO_GRACE) < 0.02);
    assert.ok(banked);
    assert.equal(banked.multiplier, 1);
    assert.equal(combo.hold, false);
    // A forgotten resume cannot freeze the chain forever.
    comboTrick(combo, 'grind', { railId: 'y' });
    assert.equal(tickCombo(combo, COMBO_HOLD_LIMIT - 0.1, true), null);
    assert.equal(combo.grace, COMBO_GRACE);
    assert.equal(tickCombo(combo, 0.2, true), null);
    assert.equal(combo.hold, false);
    assert.ok(Math.abs(combo.grace - (COMBO_GRACE - 0.2)) < 1e-9);
    // Losing (or banking) the chain clears the hold and the rail memory.
    comboTrick(combo, 'grind', { railId: 'z' });
    loseCombo(combo);
    assert.equal(combo.hold, false);
    assert.equal(combo.rails.length, 0);
    comboTrick(combo, 'flip', { turns: 1 });
    assert.equal(comboHeld(combo), false, 'a new chain never inherits a hold');
    assert.equal(present(tickCombo(combo, COMBO_GRACE, true)).links, FLIP_LINKS + COMBO_VARIETY_LINKS);
});

void test('grab spam: every grab is a trick, but points decay to the 10 floor and idling still banks', () => {
    const combo = createCombo();
    let jumps = 0;
    // A hop with one grab every ~0.9 s of air + 0.3 s grounded (max 3 grabs per jump, Features GRAB_MAX).
    for (; jumps < 20; jumps++) {
        comboTrick(combo, 'grab');
        assert.equal(tickCombo(combo, 0.3, true), null);
    }
    assert.deepEqual(GRAB_REPEAT_FACTORS, [1, 0.75, 0.5, 0.25, 0.1]);
    assert.equal(combo.pending, 120 + 90 + 60 + 30 + 10 * 16);
    assert.equal(comboMultiplier(combo), COMBO_MAX_MULTIPLIER);
    // The same activity with flips is worth far more: variety/flip skill pays.
    assert.ok(comboValue(combo) < 20 * FLIP_POINTS);
    let elapsed = 0;
    let banked = null;
    while (!banked && elapsed < 5) {
        banked = tickCombo(combo, STEP, true);
        elapsed += STEP;
    }
    assert.ok(elapsed <= COMBO_GRACE - 0.3 + STEP * 2, 'no trick, no extension');
    assert.ok(banked);
    assert.equal(banked.points, 460 * 5);
});

// R4 balance: 30 s chains at the cycle times measured on the real step()
// (gameplay.md): tap jump 0.95 s (1 grab; 2 at <= 12 m/s), half-charged flip
// 1.4 s, full charge 1.95 s (flip + grab), one rail line (grind, 3 s accrual,
// cadence) per 20 s. Passive riding never opens a chain; mixed lines lead, and
// the cheapest trick (grab spam) trails the riskier flip.
void test('strategy balance: mixed > flip > grab spam > passive over a 30 s chain', () => {
    const chain = (cycle: number, perCycle: Step[], rails = 0) => {
        const combo = createCombo();
        let rail = 0;
        for (let t = 0; t < 30; t += cycle) {
            for (const [kind, params] of perCycle) comboTrick(combo, kind, params);
            if (rails && t >= rail * rails) {
                comboTrick(combo, 'grind', { railId: rail });
                for (let i = 0; i < 360; i++) railAccrue(combo, STEP);
                comboTrick(combo, 'cadence', { railId: rail });
                rail++;
            }
        }
        return combo.pending;
    };
    const flip: Step[] = [['flip', { turns: 1 }]],
        grab: Step[] = [['grab']];
    const flipOnly = chain(1.4, flip);
    const grabSpam = chain(0.95, [...grab, ...grab]);
    const grabOne = chain(0.95, grab);
    const flipGrab = chain(1.95, [...flip, ...grab]);
    const mixed = chain(1.95, [...flip, ...grab], 20);
    assert.equal(flipOnly, 250 + 215 + 175 + 140 + 100 * 18);
    assert.equal(grabSpam, 120 + 90 + 60 + 30 + 10 * 60);
    assert.ok(mixed > flipGrab && mixed > flipOnly, `mixed ${mixed} vs flip ${flipOnly}`);
    assert.ok(flipGrab >= flipOnly * 0.95, `flip + grab ${flipGrab} ~ flip ${flipOnly}`);
    assert.ok(
        flipOnly > grabSpam * 1.5 && grabSpam > grabOne,
        `flip ${flipOnly} / grab x2 ${grabSpam} / x1 ${grabOne}`
    );
    // Passive: nothing opens a chain.
    const idle = createCombo();
    for (let i = 0; i < 30; i++) {
        supportCombo(idle, SKYWAY_LINKS);
        collectComboRelic(idle, 100);
        tickCombo(idle, 1, true);
    }
    assert.equal(comboActive(idle), false);
    assert.equal(idle.pending, 0);
});

void test('comboTrick contract: legacy calls ignore variety; invalid input is rejected without side effects', () => {
    const combo = createCombo();
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.equal(combo.kinds['flip'], 0, 'extendCombo (legacy flip) does not feed variety');
    assert.equal(combo.variety, 0);
    assert.equal(present(comboTrick(combo, 'flip', { turns: 1 })).variety, true);
    const snapshot = JSON.stringify(combo);
    assert.equal(comboTrick(combo, 'flip', { turns: 0 }), null);
    assert.equal(comboTrick(combo, 'reverse', {}), null);
    assert.equal(comboTrick(createCombo(), 'flipGrab'), null, 'a bonus never opens a chain');
    assert.throws(() => comboTrick(combo, 'manual'), RangeError);
    assert.throws(() => comboTrick(combo, 'grind'), TypeError);
    assert.throws(() => comboTrick(combo, 'cadence', { railId: null }), TypeError);
    assert.equal(JSON.stringify(combo), snapshot);
    // Tuning overrides.
    const custom = comboTrick(createCombo(), 'grab', { points: 200, links: 2 });
    assert.ok(custom);
    assert.equal(custom.points, 200);
    assert.equal(custom.links, 2 + COMBO_VARIETY_LINKS);
    // Rail memory is bounded; rails older than COMBO_RAIL_MEMORY are forgotten.
    const long = createCombo();
    for (let rail = 0; rail <= COMBO_RAIL_MEMORY; rail++) {
        comboTrick(long, 'grind', { railId: rail });
        resumeGrace(long);
    }
    assert.equal(long.rails.length, COMBO_RAIL_MEMORY);
    assert.equal(present(comboTrick(long, 'grind', { railId: COMBO_RAIL_MEMORY })).trick, false);
});

void test('classifyLanding widened: grab-only jumps land clean; a late grab is difficult, never a wipeout', () => {
    assert.equal(classifyLanding(0, 0.3), 'ordinary');
    assert.equal(classifyLanding(0, 0.3, 1), 'clean');
    assert.equal(classifyLanding(1, 0.2, 1, 0.05), 'clean');
    assert.equal(classifyLanding(1, 0.2, 1, 0.1), 'difficult');
    assert.equal(classifyLanding(0, 1.2, 1), 'ordinary');
    assert.equal(classifyLanding(0, 2.0, 1, 0.3), 'difficult');
    assert.equal(classifyLanding(0, 2.5, 1, 0.3), 'wipeout', 'over-rotation is still a wipeout');
    assert.equal(classifyLanding(2, Math.PI, 0, 0), 'wipeout');
});
