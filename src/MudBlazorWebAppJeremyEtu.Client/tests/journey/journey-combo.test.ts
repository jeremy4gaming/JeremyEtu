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
    COMBO_SUPPORT_LINKS,
    COMBO_SUPPORT_TOPUP,
    FLIP_LINKS,
    FLIP_POINTS,
    PICKUP_LINKS,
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
import type { Combo, TrickParams, TrickResult } from '../../Scripts/journey/Combo.ts';

const comboHeld = (chain: Combo) => chain.hold === true && comboActive(chain);

function present<T>(value: T | null | undefined): T {
    assert.ok(value !== null && value !== undefined);
    return value;
}

const STEP = 1 / 120;
type Opener = (combo: Combo) => unknown;
interface SupportEvent {
    at: number;
    kind: string;
    points?: number;
}
type Step = [kind: string, params?: TrickParams];
const PASSIVE_LIMIT = COMBO_GRACE + COMBO_SUPPORT_LINKS * COMBO_SUPPORT_TOPUP;

// Runs the fixed-step grounded clock from a flip at t = 0 and applies support
// events ({ at, kind: 'relic' | 'skyway', points }) in order. Stops at the bank.
// `open` starts the chain (default: the legacy clean flip used by the runtime).
function ridePassively(
    events: SupportEvent[],
    horizon = 20,
    open: Opener = (combo: Combo) => extendCombo(combo, FLIP_LINKS, FLIP_POINTS)
) {
    const combo = createCombo();
    open(combo);
    const queue = [...events].sort((a, b) => a.at - b.at);
    let peak = comboMultiplier(combo);
    let collectedInChain = 0;
    for (let time = 0; time < horizon; time += STEP) {
        while (queue.length && queue[0].at <= time) {
            const event = queue.shift() as SupportEvent;
            if (event.kind === 'relic') {
                if (collectComboRelic(combo, event.points ?? 0)) collectedInChain++;
            } else supportCombo(combo, SKYWAY_LINKS);
            if (comboActive(combo)) peak = Math.max(peak, comboMultiplier(combo));
        }
        const banked = tickCombo(combo, STEP, true);
        if (banked) return { banked, at: time + STEP, peak, collectedInChain };
    }
    return { banked: null, at: horizon, peak, collectedInChain };
}

// QA cycle 5 (ISS-018) desert line after a 1-turn flip at local x≈41: guide
// relics 44/50/56 (50), rolling skyway entry ≈62, skyway relics 92..156 (150).
function desertLine(speed: number): SupportEvent[] {
    const flipX = 41;
    const at = (x: number) => (x - flipX) / speed;
    return [
        ...[44, 50, 56].map((x) => ({ at: at(x), kind: 'relic', points: 50 })),
        { at: at(62), kind: 'skyway' },
        ...[92, 108, 124, 140, 156].map((x) => ({ at: at(x), kind: 'relic', points: 150 })),
    ];
}

void test('support actions (relic, skyway entry) never open a chain', () => {
    const combo = createCombo();
    assert.equal(supportCombo(combo, SKYWAY_LINKS), 0);
    assert.equal(collectComboRelic(combo, 100), null);
    assert.equal(comboActive(combo), false);
    assert.equal(comboValue(combo), 0);
    assert.equal(tickCombo(combo, 10, true), null);
});

void test('only tricks fully refresh the grace; supports top up by a capped amount', () => {
    const combo = createCombo();
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.equal(combo.grace, COMBO_GRACE);
    tickCombo(combo, 1.5, true);
    assert.equal(supportCombo(combo, SKYWAY_LINKS), 2);
    assert.ok(Math.abs(combo.grace - (0.5 + COMBO_SUPPORT_TOPUP)) < 1e-9);
    // Top-up never exceeds the full window.
    const fresh = createCombo();
    extendCombo(fresh, FLIP_LINKS, FLIP_POINTS);
    supportCombo(fresh, PICKUP_LINKS, 100);
    assert.equal(fresh.grace, COMBO_GRACE);
    // After COMBO_SUPPORT_LINKS credited links, supports add points only.
    tickCombo(combo, 0.5, true);
    supportCombo(combo, PICKUP_LINKS, 100);
    const graceAfterCap = combo.grace;
    const linksAfterCap = combo.links;
    assert.equal(linksAfterCap, FLIP_LINKS + COMBO_SUPPORT_LINKS);
    supportCombo(combo, PICKUP_LINKS, 100);
    assert.equal(combo.links, linksAfterCap);
    assert.equal(combo.grace, graceAfterCap);
    assert.equal(combo.pending, FLIP_POINTS + 200); // skyway entry adds no points
    // A new trick re-arms the allowance and refreshes fully.
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.equal(combo.grace, COMBO_GRACE);
    assert.equal(combo.support, 0);
    supportCombo(combo, PICKUP_LINKS, 100);
    assert.equal(combo.links, linksAfterCap + FLIP_LINKS + PICKUP_LINKS);
});

void test('ISS-018 exploit: one flip then a passive relic line banks early at x2 at most', () => {
    for (const speed of [8, 10, 12, 14, 17, 20, 24]) {
        const { banked, at, peak } = ridePassively(desertLine(speed));
        assert.ok(banked, `speed ${speed}: chain must bank`);
        assert.ok(at <= PASSIVE_LIMIT + STEP, `speed ${speed}: banked after ${at.toFixed(2)} s`);
        assert.ok(peak <= 2 && banked.multiplier <= 2, `speed ${speed}: reached x${peak}`);
        assert.ok(banked.links <= FLIP_LINKS + COMBO_SUPPORT_LINKS);
        // Former exploit banked +4700 / +13000; the passive tail is now bounded.
        assert.ok(banked.points <= (FLIP_POINTS + 3 * 50 + 150) * 2, `speed ${speed}: +${banked.points}`);
    }
    // Worst case: a relic every 50 ms cannot stretch the chain past the limit.
    const dense = Array.from({ length: 200 }, (_, index) => ({ at: index * 0.05, kind: 'relic', points: 100 }));
    const { banked, at, peak } = ridePassively(dense);
    assert.ok(at <= PASSIVE_LIMIT + STEP, `dense line banked after ${at.toFixed(2)} s`);
    assert.equal(peak, 2);
    assert.ok(banked);
    assert.equal(banked.multiplier, 2);
});

void test('repeated flips sustain and grow the chain to the cap', () => {
    const combo = createCombo();
    const multipliers = [];
    for (let flip = 0; flip < 8; flip++) {
        multipliers.push(extendCombo(combo, FLIP_LINKS, FLIP_POINTS));
        // A couple of relics between flips, then most of the window on the ground.
        collectComboRelic(combo, 100);
        collectComboRelic(combo, 100);
        assert.equal(tickCombo(combo, COMBO_GRACE * 0.9, true), null);
    }
    assert.deepEqual(multipliers, [1, 3, 4, 5, 5, 5, 5, 5]);
    assert.equal(comboMultiplier(combo), COMBO_MAX_MULTIPLIER);
    // Flips alone (no relics) also climb: 2 links per turn, 3 links per step.
    const flipsOnly = createCombo();
    for (let flip = 0; flip < 6; flip++) extendCombo(flipsOnly, FLIP_LINKS, FLIP_POINTS);
    assert.equal(comboMultiplier(flipsOnly), 5);
});

void test('relic chainIndex is 0-based within the live chain and resets on bank or loss', () => {
    const combo = createCombo();
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.deepEqual(
        [0, 1, 2].map(() => present(collectComboRelic(combo, 100)).chainIndex),
        [0, 1, 2]
    );
    assert.deepEqual(bankCombo(combo), { points: (FLIP_POINTS + 300) * 2, multiplier: 2, links: 4 });
    assert.equal(collectComboRelic(combo, 100), null);
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.equal(present(collectComboRelic(combo, 100)).chainIndex, 0);
    loseCombo(combo);
    assert.equal(combo.relics, 0);
    assert.equal(combo.tricks, 0);
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.equal(present(collectComboRelic(combo, 100)).chainIndex, 0);
});

void test('air time never drains the window; banking follows grounded grace', () => {
    const combo = createCombo();
    extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    assert.equal(tickCombo(combo, 5, false), null);
    assert.equal(combo.grace, COMBO_GRACE);
    let elapsed = 0;
    let banked = null;
    while (!banked && elapsed < 5) {
        banked = tickCombo(combo, STEP, true);
        elapsed += STEP;
    }
    assert.ok(Math.abs(elapsed - COMBO_GRACE) < 0.02);
    assert.deepEqual(banked, { points: FLIP_POINTS, multiplier: 1, links: FLIP_LINKS });
});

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
    assert.equal(flips[0].opened, true);
    assert.equal(flips[1].opened, false);
    assert.equal(combo.tricks, 6);
    assert.equal(combo.kinds.flip, 6);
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
    assert.equal(fresh.kinds.flip, 0);
    assert.equal(present(comboTrick(fresh, 'flip', { turns: 1 })).points, FLIP_POINTS);
});

void test('comboTrick: a full line (flip onto a rail, accrual, cadence, grab) reaches x4 with 9 links', () => {
    const combo = createCombo();
    comboTrick(combo, 'flip', { turns: 1 });
    const grind = comboTrick(combo, 'grind', { railId: 'a3-r0' });
    assert.ok(grind);
    assert.equal(grind.trick, true);
    assert.equal(grind.points, TRICKS.grind.points);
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
    assert.equal(cadence.points, TRICKS.cadence.points);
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

void test('ISS-018 still holds with comboTrick: one flip + passive relic line banks within 2.8 s at x2', () => {
    const open: Opener = (combo) => comboTrick(combo, 'flip', { turns: 1 });
    for (const speed of [8, 10, 12, 14, 17, 20, 24]) {
        const { banked, at, peak } = ridePassively(desertLine(speed), 20, open);
        assert.ok(banked, `speed ${speed}: chain must bank`);
        assert.ok(at <= PASSIVE_LIMIT + STEP, `speed ${speed}: banked after ${at.toFixed(2)} s`);
        assert.ok(peak <= 2 && banked.multiplier <= 2, `speed ${speed}: reached x${peak}`);
        assert.ok(banked.links <= FLIP_LINKS + COMBO_VARIETY_LINKS + COMBO_SUPPORT_LINKS);
        assert.ok(banked.points <= (FLIP_POINTS + 3 * 50 + 150) * 2, `speed ${speed}: +${banked.points}`);
    }
    const dense = Array.from({ length: 200 }, (_, index) => ({ at: index * 0.05, kind: 'relic', points: 100 }));
    const { at, peak } = ridePassively(dense, 20, open);
    assert.ok(at <= PASSIVE_LIMIT + STEP);
    assert.equal(peak, 2);
    // Grind entry opener: the rail hold is released at the rail end, then the same bound applies.
    const grindOpen: Opener = (combo) => {
        comboTrick(combo, 'grind', { railId: 1 });
        resumeGrace(combo);
    };
    const afterRail = ridePassively(dense, 20, grindOpen);
    assert.ok(afterRail.at <= PASSIVE_LIMIT + STEP);
    assert.ok(afterRail.peak <= 2);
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
    assert.equal(combo.kinds.flip, 0, 'extendCombo (legacy flip) does not feed variety');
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
    assert.equal(TRICKS.stretch.repeat, GRAB_REPEAT_FACTORS);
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
        present(comboTrick(varied, 'flip', { turns: 1 })).factor >= COMBO_REPEAT_FACTORS[1],
        `fatigue ${varied.fatigue.flip}`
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
    const before = bonus.fatigue.flip;
    comboTrick(bonus, 'flipGrab');
    assert.equal(bonus.fatigue.flip, before);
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
    assert.equal(combo.pending, 250 + 5 * STYLE.perfect.points, 'points keep adding to the stake');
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
            assert.doesNotMatch(trickName(kind, turns, turns % 2 === 0, true), /\d/);
    }
});
