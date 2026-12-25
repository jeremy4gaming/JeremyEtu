// The tricks made with one button, played by the real runtime (step, jump, releaseInAir): which way the rider turns,
// the held grab, its bonus, and the style links.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, makeRun, Sim, T } from '../bots/bots.ts';
import { air, land, press, tricksOf, unpress, X0 } from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { presented } from '../support/stub-modules.ts';
import { TURN } from '../../../Scripts/shared/math.ts';

const F = await import('../../../Scripts/journey/flow-mode.ts');
const { comboActive, STYLE } = await import('../../../Scripts/journey/combo.ts');
const { GRAB_POSE_STRETCH } = await import('../../../Scripts/journey/runtime/simulation/constants.ts');
const { FLOW_GAIN } = F;

const notices = () => presented.notices;

// ------------------------------------------------------ trick grammar (runtime)
void test('one-button spin direction: a spin started rising turns forward, one started after the apex backward (locked per air)', () => {
    const rising = makeRun('aube-des-dunes', 3);
    air(rising, X0, 6, 8, { airTime: 0.3 });
    press(rising);
    for (let i = 0; i < 12; i++) Sim.step(rising, DT);
    assert.equal(rising.spinDir, -1);
    assert.ok(rising.rotation < -0.5, `front: rotation ${rising.rotation}`);
    // Crossing the apex while holding keeps the direction.
    rising.vy = -3;
    Sim.step(rising, DT);
    assert.equal(rising.spinDir, -1);

    const falling = makeRun('aube-des-dunes', 3);
    air(falling, X0, 22, -0.5, { airTime: 0.9 });
    press(falling);
    Sim.step(falling, DT);
    assert.equal(falling.spinDir, 1);
    for (let t = 0; t < 2 && falling.airRotation < TURN - 0.3; t += DT) Sim.step(falling, DT);
    assert.ok(falling.rotation > TURN - 0.4, `back: rotation ${falling.rotation}`);
    unpress(falling);
    land(falling);
    const flip = required(tricksOf(falling)[0], 'tricks[0]');
    assert.equal(flip.kind, 'flip', 'missions still count a flip');
    assert.equal(flip.turns, 1);
    assert.equal(flip.direction, 'back');
    assert.equal(flip.name, 'Salto arrière');
    assert.equal(flip.points, 275);
    assert.match(notices().at(-1) ?? '', /^Salto arrière/);
    assert.equal(falling.trickCallout.text!.startsWith('Salto arrière'), true);
    // In Libre the three mastery bits belong to the run challenges (meta/challenges.ts).
    assert.equal(falling.challenges?.length, 3, 'Libre draws three run challenges');
});

void test('grabs: a tap at the apex is a « saisie tendue » (longer pose); a tap that was the first spin never locks the direction', () => {
    const apex = makeRun('aube-des-dunes', 3);
    air(apex, X0, 9, 1, { airTime: 0.5 });
    press(apex);
    Sim.step(apex, DT);
    unpress(apex);
    assert.equal(apex.grabs, 1);
    assert.equal(apex.stretchGrabs, 1);
    assert.equal(apex.grabPose, GRAB_POSE_STRETCH);
    assert.equal(apex.spinDir, 0, 'a grab tap does not lock the spin');
    land(apex);
    const grab = required(tricksOf(apex)[0], 'tricks[0]');
    assert.equal(grab.kind, 'grab');
    assert.equal(grab.variant, 'stretch');
    assert.equal(grab.name, 'Saisie tendue');
    assert.equal(grab.points, 180);

    // Rising tap (a plain grab, 2 steps of spin rewound), then a hold after the apex: back flip.
    const mixed = makeRun('aube-des-dunes', 3);
    air(mixed, X0, 20, 9, { airTime: 0.3 });
    press(mixed);
    Sim.step(mixed, DT);
    Sim.step(mixed, DT);
    assert.equal(mixed.spinDir, -1);
    unpress(mixed);
    assert.equal(mixed.grabs, 1);
    assert.equal(mixed.stretchGrabs, 0);
    assert.equal(mixed.spinDir, 0);
    while (mixed.vy > 0) Sim.step(mixed, DT);
    for (let i = 0; i < 60; i++) Sim.step(mixed, DT); // let the grab pose end
    press(mixed);
    for (let t = 0; t < 2 && mixed.airRotation < TURN - 0.3; t += DT) Sim.step(mixed, DT);
    assert.equal(mixed.spinDir, 1);
    unpress(mixed);
    land(mixed);
    const tricks = tricksOf(mixed);
    assert.deepEqual(
        tricks.map((p) => [p.kind, p.direction]),
        [
            ['flip', 'back'],
            ['grab', null],
        ]
    );
    assert.equal(required(tricks[0], 'tricks[0]').name, 'Salto arrière saisi');
    // Flip 275 + grab 120 + « saisi » bonus 200 at stake (+ a boost style link if it landed on a down-face).
    assert.equal(
        mixed.combo.pending,
        275 + 120 + 200 + mixed.combo.style * required(STYLE.boost, 'STYLE.boost').points
    );
    assert.match(mixed.trickCallout.text!, /^Salto arrière saisi/);
});

void test('style links: a down-face landing boost supports a live chain; a clean landing feeds the gauge and pushes the storm', () => {
    const state = makeRun('aube-des-dunes', 3);
    // A descent in the intro for the boost.
    let x = 30;
    while (T.terrainSlope(state.level, x) > -0.15 && x < 230) x += 0.5;
    assert.ok(x < 230, 'a down-face in the intro');
    air(state, x, 0.3, -12, { turns: 1 });
    const gapBefore = state.storm.gap;
    land(state);
    assert.ok(state.lastLandingBoost >= 0.5, `boost ${state.lastLandingBoost}`);
    assert.ok(comboActive(state.combo));
    assert.equal(state.combo.style, 1, 'the boost is a style link');
    assert.equal(state.combo.pending, 250 + required(STYLE.boost, 'STYLE.boost').points);
    assert.ok(
        Math.abs(state.flow.gauge - (FLOW_GAIN.flip + FLOW_GAIN.clean + FLOW_GAIN.boost)) < 1e-9,
        `gauge ${state.flow.gauge}`
    );
    assert.ok(state.storm.gap > gapBefore, 'pushed back');
    assert.equal(tricksOf(state).length, 1);
    assert.equal(state.runStats.bestTrick!.name, 'Salto');
});
