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
    resumeGrace,
    COMBO_VARIETY_LINKS,
} from '../../Scripts/journey/Combo.ts';
import type { Combo } from '../../Scripts/journey/Combo.ts';
import { STEP, present } from './journey-combo-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

type Opener = (combo: Combo) => unknown;
interface SupportEvent {
    at: number;
    kind: string;
    points?: number;
}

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
        while (queue.length && required(queue[0], 'queue[0]').at <= time) {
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
