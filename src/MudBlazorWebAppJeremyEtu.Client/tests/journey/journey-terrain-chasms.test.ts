// Chasms du terrain généré : chaque vide est franchissable sur la trajectoire garantie, et le runtime réel
// (détenteur qui relâche au bord, passager qui tombe puis réapparaît) se comporte comme prévu.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChasmGap } from '../../Scripts/journey/Terrain.ts';
import type { SeededLevel, Surface } from './journey-terrain-helpers.ts';
import {
    T,
    IDS,
    ORIGINAL,
    actLayout,
    seededLevel,
    rawLevel,
    ACTS,
    DT,
    FOOT,
    slopeOf,
    guaranteedLine,
    arc,
    makeRun,
    place,
    step,
    jump,
    HAZARD,
    terrainHeight,
    ACT_LENGTH,
    FLOW,
} from './journey-terrain-helpers.ts';

void test('chasms: every generated gap is cleared by a rider holding from the floor through the approach', () => {
    let gaps = 0,
        widest = 0;
    for (const id of IDS) {
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 4242, 0xdeadbeef]) {
            const level = seededLevel(rawLevel(id), seed, 'libre'),
                ground: Surface = (x) => terrainHeight(level, x);
            for (let act = 0; act < ACTS; act++) {
                const layout = actLayout(level, act);
                for (const gap of layout.gaps) {
                    gaps++;
                    widest = Math.max(widest, gap.width);
                    const label = `${id} seed ${seed} act ${act} gap ${gap.x0}–${gap.x1}`;
                    assert.ok(gap.width >= T.GAP_MIN && gap.width <= T.GAP_MAX + 1e-9, label);
                    assert.ok(gap.width <= T.GAP_SAFETY * gap.reach + 1e-9, `${label}: margin`);
                    assert.ok(
                        act >= 2 && gap.x0 - act * ACT_LENGTH >= 24 && gap.x1 - act * ACT_LENGTH <= 216,
                        `${label}: calm start, seams`
                    );
                    assert.ok(
                        !layout.fork || gap.x0 > layout.fork.end || gap.x1 < layout.fork.start - 34,
                        `${label}: never under a fork`
                    );
                    assert.ok(
                        !layout.rocks.some((rock) => rock.x1 > gap.start && rock.x0 < gap.x1 + 30),
                        `${label}: free approach`
                    );
                    // Edges are readable: the pit is deep, the far lip is a crest.
                    assert.ok(ground((gap.x0 + gap.x1) / 2) < gap.lipY0 - 5, `${label}: visible pit`);
                    assert.ok(Math.abs(slopeOf(ground, gap.x1 + 0.3)) < 0.6, `${label}: far lip`);
                    const launch = guaranteedLine(level, gap.start, gap.x0 - T.RELEASE_EARLY);
                    let cleared = false;
                    for (const point of arc(launch)) {
                        if (point.x > gap.x0 && point.x < gap.x1) {
                            assert.ok(
                                point.y > ground(point.x) + FOOT,
                                `${label}: the line touches the pit at ${point.x.toFixed(2)}`
                            );
                        }
                        if (point.x >= gap.x1 + T.GAP_LAND_MARGIN) {
                            assert.ok(
                                point.y - FOOT >= gap.lipY1 + T.GAP_CLEAR_MARGIN - 1e-6,
                                `${label}: short by ${(gap.lipY1 + T.GAP_CLEAR_MARGIN - point.y + FOOT).toFixed(2)}`
                            );
                            cleared = true;
                            break;
                        }
                    }
                    assert.ok(cleared, `${label}: cleared`);
                }
            }
        }
    }
    assert.ok(gaps > 300, `gaps checked: ${gaps}`);
    assert.ok(widest > 10, `widest gap ${widest}`);
});

// Holder: press from the approach start at the floor, release .5 u before the lip.
function holderClears(id: string, level: SeededLevel, gap: ChasmGap) {
    const holder = makeRun(level);
    place(holder, gap.start, FLOW.floor);
    holder.obstacleCursor = Infinity;
    holder.pressed = true;
    let released = false;
    for (let i = 0; i < 4000 && holder.x < gap.x1 + 12; i++) {
        if (!released && holder.x >= gap.x0 - T.RELEASE_EARLY) {
            holder.pressed = false;
            jump(holder);
            released = true;
        }
        step(holder, DT);
        assert.ok(holder.speed >= FLOW.floor && holder.speed <= FLOW.cap + 1e-9);
    }
    assert.ok(released && holder.x >= gap.x1 + 12, `${id} gap ${gap.x0}: run completed`);
    assert.equal(holder.chasmFalls, 0, `${id} gap ${gap.x0}: the holder clears`);
}

// Passive rider at the floor: rolls off the lip and (for a real gap) falls.
function passiveFalls(id: string, level: SeededLevel, gap: ChasmGap) {
    const passive = makeRun(level);
    place(passive, gap.x0 - 6, FLOW.floor);
    passive.obstacleCursor = Infinity;
    let respawn = null;
    for (let i = 0; i < 1200 && passive.x < gap.x1 + 10; i++) {
        const before = passive.chasmFalls,
            speed = passive.speed;
        step(passive, DT);
        if (passive.chasmFalls > before) respawn = { x: passive.x, speed, after: passive.speed };
        assert.ok(!(passive.x > gap.x0 && passive.x < gap.x1 && passive.grounded), 'never grounded over the void');
    }
    assert.ok(respawn, `${id} gap ${gap.x0} (${gap.width} u): the passive rider falls`);
    assert.ok(Math.abs(respawn.x - (gap.x1 + HAZARD.respawnAfter)) < 1e-9, 'respawn just after the gap');
    // V6: inside the forgiving opening (HAZARD.softUntil) the fall keeps more speed.
    const keep = respawn.x < HAZARD.softUntil ? HAZARD.softChasmKeep : HAZARD.chasmKeep;
    assert.ok(respawn.after <= Math.max(FLOW.floor, respawn.speed * keep) + 1e-9, 'heavy speed loss');
    const wipeout = passive.events_.find(([type, p]) => type === 'wipeout' && p['cause'] === 'chasm');
    assert.ok(wipeout, 'wipeout event with its cause');
    assert.ok(passive.wipeout > 0 || passive.x > respawn.x, 'tumble');
}

void test('chasms (runtime): a holder releasing at the lip clears; a passive rider falls, wipes out and respawns past the gap', () => {
    let cleared = 0,
        fell = 0;
    for (const id of ORIGINAL) {
        const level = seededLevel(rawLevel(id), 7);
        const gaps = [];
        for (let act = 2; act < 40 && gaps.length < 6; act++) gaps.push(...actLayout(level, act).gaps);
        assert.ok(gaps.length >= 3, `${id}: gaps to test`);
        for (const gap of gaps) {
            holderClears(id, level, gap);
            cleared++;
            if (gap.width < 8) continue;
            passiveFalls(id, level, gap);
            fell++;
        }
    }
    assert.ok(cleared >= 12 && fell >= 2, `cleared ${cleared}, fell ${fell}`);
});
