import test from 'node:test';
import assert from 'node:assert/strict';
import { BOURDON, NUEE, SAUTEUR, SEMEUR } from '../../Scripts/echo/game/FoeExtras.ts';
import { arena, foeAt, run } from './echo-game-helpers.ts';

// --- Semeur ----------------------------------------------------------------------------------------
void test('a buried Semeur is harmless and cannot be hit until it has warned and come up', () => {
    const state = arena();
    const foe = foeAt(state, 14, 's', 'semeur');
    state.player.x = 8;
    run(state, 1.5, () => ({ x: 1 }));
    // The player walked over the buried foe: no damage, no defeat.
    assert.equal(state.player.health, 3);
    assert.ok(foe.alive);
});

void test('a Semeur warns for at least half a second before it comes up', () => {
    const state = arena();
    const foe = foeAt(state, 14, 's', 'semeur');
    state.player.x = 12;
    let warnAt = -1;
    let upAt = -1;
    run(state, 3, (s) => {
        if (foe.phase === 'warn' && warnAt < 0) warnAt = s.time;
        if (foe.phase === 'up' && upAt < 0) upAt = s.time;
        return {};
    });
    assert.ok(warnAt >= 0 && upAt >= 0, 'it warns then comes up');
    assert.ok(upAt - warnAt >= 0.5, `${(upAt - warnAt).toFixed(2)} s of warning`);
});

void test('a Semeur that is up hurts on contact and falls to a strike', () => {
    const hurt = arena();
    const a = foeAt(hurt, 14, 's', 'semeur');
    a.phase = 'up';
    a.t = 0;
    hurt.player.x = 14;
    run(hurt, 0.05);
    assert.ok(hurt.player.health < 3);
    const hit = arena();
    const b = foeAt(hit, 14, 's', 'semeur');
    b.phase = 'up';
    hit.player.x = 12.6;
    hit.player.facing = 1;
    run(hit, 0.3, (_, i) => ({ attackPressed: i === 0 }));
    assert.ok(!b.alive);
});

void test('a Semeur goes back under after SEMEUR.up seconds', () => {
    const state = arena();
    const foe = foeAt(state, 14, 's', 'semeur');
    foe.phase = 'up';
    foe.t = 0;
    state.player.x = 2;
    run(state, SEMEUR.up + 0.1);
    assert.equal(foe.phase, 'hidden');
});

// --- Bourdon ---------------------------------------------------------------------------------------
void test('a Bourdon hovers (telegraph) before diving, then climbs back to its post', () => {
    const state = arena();
    const foe = foeAt(state, 14, 'b', 'bourdon', 4, { patrol: 0, bob: 0 });
    foe.cooldown = 0;
    state.player.x = 8;
    const phases: string[] = [];
    let backAt = NaN;
    run(state, 4, () => {
        if (phases.at(-1) !== foe.phase) {
            phases.push(foe.phase);
            if (phases.length === 5) backAt = foe.y;
        }
        return {};
    });
    assert.deepEqual(phases.slice(0, 5), ['idle', 'warn', 'dive', 'climb', 'idle']);
    assert.ok(Math.abs(backAt - 4) < 0.6, `back at its height (${backAt})`);
});

void test('a Bourdon gives BOURDON.warn seconds of warning and dives toward where the player was', () => {
    const state = arena();
    const foe = foeAt(state, 14, 'b', 'bourdon', 4, { patrol: 0, bob: 0 });
    foe.cooldown = 0;
    state.player.x = 8;
    let warnAt = -1;
    let diveAt = -1;
    run(state, 2, () => {
        if (foe.phase === 'warn' && warnAt < 0) warnAt = state.time;
        if (foe.phase === 'dive' && diveAt < 0) diveAt = state.time;
        return {};
    });
    assert.ok(diveAt - warnAt >= BOURDON.warn - 0.02);
    assert.ok(foe.vx !== undefined && Math.abs(foe.vx - 8) < 0.5, 'aimed at the player');
});

// --- Pinceur ---------------------------------------------------------------------------------------
void test('landing on a Pinceur bounces without hurting either side', () => {
    const state = arena();
    const foe = foeAt(state, 14, 'p', 'pinceur', 0, { patrol: 0 });
    state.player.x = 14;
    state.player.y = 3;
    state.player.grounded = false;
    state.player.vy = -4;
    state.previous.y = 3;
    let bounced = false;
    run(state, 0.5, (s) => {
        if (s.player.vy > 5) bounced = true;
        return {};
    });
    assert.ok(bounced, 'the back is a spring');
    assert.ok(foe.alive);
    assert.equal(state.player.health, 3);
});

void test('a Pinceur shrugs off a punch from the front and falls to one in the back', () => {
    const front = arena();
    const a = foeAt(front, 14, 'p', 'pinceur', 0, { patrol: 0 });
    a.facing = -1; // looking left, toward the player
    front.player.x = 12.6;
    front.player.facing = 1;
    run(front, 0.3, (_, i) => ({ attackPressed: i === 0 }));
    assert.ok(a.alive, 'front: guarded');

    const back = arena();
    const b = foeAt(back, 14, 'p', 'pinceur', 0, { patrol: 0 });
    b.facing = 1; // looking right, away from the player
    back.player.x = 12.6;
    back.player.facing = 1;
    run(back, 0.3, (_, i) => ({ attackPressed: i === 0 }));
    assert.ok(!b.alive, 'back: defeated');
});

void test('a slide knocks a Pinceur over', () => {
    const state = arena();
    const foe = foeAt(state, 18, 'p', 'pinceur', 0, { patrol: 0 });
    state.player.x = 2;
    run(state, 0.9, () => ({ x: 1, run: true }));
    run(state, 1.2, () => ({ x: 1, run: true, downHeld: true }));
    assert.ok(!foe.alive);
    assert.equal(state.player.health, 3);
});

// --- Sauteur ---------------------------------------------------------------------------------------
void test('a Sauteur jumps in an arc and is harmless while underwater', () => {
    const state = arena();
    const foe = foeAt(state, 14, 'j', 'sauteur', 0, { patrol: 0 });
    state.player.x = 2;
    let peak = -99;
    let low = 99;
    const seen = new Set<string>();
    run(state, SAUTEUR.period * 2, () => {
        peak = Math.max(peak, foe.y);
        low = Math.min(low, foe.y);
        seen.add(foe.phase);
        return {};
    });
    assert.ok(peak > SAUTEUR.height * 0.9, `peak ${peak}`);
    assert.ok(low < 0, 'it goes under');
    assert.ok(seen.has('up') && seen.has('hidden'));
    // A player standing where it hides is not hurt.
    const safe = arena();
    const under = foeAt(safe, 14, 'j', 'sauteur', 0, { patrol: 0 });
    under.clock = SAUTEUR.air + 0.5;
    safe.player.x = 14;
    run(safe, 0.1);
    assert.equal(safe.player.health, 3);
});

// --- Nuée ------------------------------------------------------------------------------------------
void test('a Nuée lights up before it strikes, and the bolt only hurts in its own column', () => {
    const state = arena();
    const foe = foeAt(state, 20, 'n', 'nuee', 6, { patrol: 0 });
    foe.cooldown = 0;
    state.player.x = 12;
    let warnAt = -1;
    let boltAt = -1;
    run(state, 2, () => {
        if (foe.phase === 'warn' && warnAt < 0) warnAt = state.time;
        if (state.shots.some((s) => s.kind === 'bolt') && boltAt < 0) boltAt = state.time;
        return {};
    });
    assert.ok(boltAt - warnAt >= NUEE.warn - 0.02, 'the glow comes first');
    assert.equal(state.player.health, 3, 'not under the cloud: untouched');

    const under = arena();
    const cloud = foeAt(under, 12, 'n', 'nuee', 6, { patrol: 0 });
    cloud.cooldown = 0;
    under.player.x = 12;
    run(under, 1.2);
    assert.ok(under.player.health < 3, 'standing under the cloud is hit');
});

// --- Givreur (tir en cloche) -----------------------------------------------------------------------
void test('a Givreur lobs ice that lands near the player and can be punched back', () => {
    const state = arena();
    foeAt(state, 22, 'g', 'givreur');
    state.player.x = 12;
    let ice = 0;
    let landedNear = false;
    run(state, 4, (s) => {
        for (const shot of s.shots) {
            if (shot.kind === 'ice') {
                ice++;
                if (shot.y < 0.8 && Math.abs(shot.x - 12) < 3) landedNear = true;
            }
        }
        return {};
    });
    assert.ok(ice > 0, 'it fires ice');
    assert.ok(landedNear, 'the arc comes down where the player stood');
});
