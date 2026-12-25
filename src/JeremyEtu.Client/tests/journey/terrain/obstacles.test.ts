// Rocks and pillars of the generated terrain: on a readable ground, outside the landing zones, away from the chasms
// and the fork, and always passable from the ground. Then what the runtime does: a wipeout in Libre, a stumble in
// Voyage, a jump over them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STORM } from '../../../Scripts/journey/storm.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { only } from '../support/events.ts';
import type { Phrase, SeededLevel, TerrainLayout, Surface } from './helpers.ts';
import {
    IDS,
    actLayout,
    seededLevel,
    rawLevel,
    SEEDS,
    ACTS,
    DT,
    FOOT,
    slopeOf,
    arc,
    makeRun,
    place,
    step,
    jump,
    HAZARD,
    terrainHeight,
    ACT_LENGTH,
    launchVelocity,
    launchSpeed,
    launchAheadSlope,
    FLOW,
    VOYAGE_FLOW,
} from './helpers.ts';
import { ROCK_MAX_SLOPE } from '../../../Scripts/journey/terrain/constants.ts';

type Rock = TerrainLayout['rocks'][number];

// Looks for the first rock (not a pillar) in [from, to), in acts 2 to 59.
function findRock(level: SeededLevel, from = 0, to = Infinity) {
    for (let act = 2; act < 60; act++) {
        for (const rock of actLayout(level, act).rocks)
            if (rock.kind === 'rock' && rock.x0 >= from && rock.x1 < to) return rock;
    }
    return null;
}

// No landing zone (of a jump, or of a chasm) holds a rock.
function rockOffLandings(rock: Rock, lands: readonly Phrase[], label: string) {
    for (const phrase of lands) {
        const from = phrase.lip ?? phrase.edge;
        assert.ok(
            rock.x1 + 2 < from || rock.x0 - 2 > phrase.land,
            `${label}: on the landing of ${phrase.type} ${from}–${phrase.land}`
        );
    }
}

// A readable place: away from the chasms and the fork, on a gentle slope, with a height within range.
function rockSiteReadable(ground: Surface, layout: TerrainLayout, rock: Rock, label: string) {
    for (const gap of layout.gaps) assert.ok(rock.x1 < gap.x0 - 40 || rock.x0 > gap.x1 + 30, `${label}: near a chasm`);
    if (layout.fork)
        assert.ok(
            rock.x1 < layout.fork.start - 44 || rock.x0 > layout.fork.start + layout.fork.ramp + 6,
            `${label}: fork approach`
        );
    for (let x = rock.x0 - 1; x <= rock.x1 + 1; x += 0.25)
        assert.ok(Math.abs(slopeOf(ground, x)) <= ROCK_MAX_SLOPE + 1e-9, `${label}: slope`);
    assert.ok(rock.height >= 0.7 && rock.height <= 1.2 && rock.top >= ground(rock.x) + rock.height - 1e-9);
}

// A kick (rock) or a half charge (pillar) from the ground passes when a take-off exists 1 to 5 units before.
function tapClearable(ground: Surface, rock: Rock) {
    const charge = rock.kind === 'pillar' ? 0.5 : 0;
    for (let d = 1; d <= 5; d += 0.25) {
        if (floorArcClears(ground, rock, rock.x0 - d, charge)) return true;
    }
    return false;
}

// The flight from the take-off x0 at the lowest speed: true when it misses the rock.
function floorArcClears(ground: Surface, rock: Rock, x0: number, charge: number) {
    const v = FLOW.floor;
    const vy = launchVelocity(
        v,
        slopeOf(ground, x0),
        charge,
        launchAheadSlope((at) => slopeOf(ground, at), x0, launchSpeed(v, charge))
    );
    for (const p of arc({ x: x0, y: ground(x0) + FOOT, vx: launchSpeed(v, charge), vy })) {
        const half = (rock.width * HAZARD.hitbox) / 2;
        if (p.x >= rock.x - half && p.x <= rock.x + half && p.y - FOOT < rock.top - HAZARD.clearTolerance) return false;
        if (p.x > rock.x1) break;
    }
    return true;
}

// Voyage is gentle (at most one small rock for each act, before its joint); Zen has none.
function checkGentleModes(id: string, seed: number) {
    const voyage = seededLevel(rawLevel(id), seed, 'voyage'),
        zen = seededLevel(rawLevel(id), seed, 'zen');
    for (let act = 0; act < ACTS; act++) {
        const v = actLayout(voyage, act);
        assert.ok(
            v.rocks.length <= 1 && v.gaps.length === 0 && (v.fork?.gaps.length ?? 0) === 0 && v.fork,
            `${id} voyage act ${act}`
        );
        for (const rock of v.rocks)
            assert.ok(rock.height <= 0.6 && rock.x - act * ACT_LENGTH <= 180 && rock.kind === 'rock');
        const z = actLayout(zen, act);
        assert.ok(z.rocks.length === 0 && z.gaps.length === 0 && (z.fork?.gaps.length ?? 0) === 0 && z.tier === 0);
    }
}

void test('obstacles: readable ground, never on landing zones, near chasms or the fork approach; tap-clearable', () => {
    let rocks = 0,
        pillars = 0;
    for (const id of IDS) {
        for (const seed of SEEDS) {
            const level = seededLevel(rawLevel(id), seed, 'libre'),
                ground: Surface = (x) => terrainHeight(level, x);
            for (let act = 0; act < ACTS; act++) {
                const layout = actLayout(level, act),
                    base = act * ACT_LENGTH;
                if (act < 2) assert.equal(layout.rocks.length, 0, 'calm first 400 m');
                const lands = layout.phrases.filter((p) => 'land' in p && p.type !== 'chasm');
                for (const [i, rock] of layout.rocks.entries()) {
                    const label = `${id} ${seed} act ${act} ${rock.kind} ${rock.x}`;
                    if (rock.kind === 'pillar') pillars++;
                    else rocks++;
                    if (i > 0) {
                        const previous = required(layout.rocks[i - 1], 'layout.rocks[i - 1]');
                        assert.ok(rock.x - previous.x >= 36 && rock.id > previous.id, `${label}: spacing`);
                    }
                    assert.ok(rock.x - base >= 24 && rock.x - base <= 216, `${label}: act seams`);
                    rockOffLandings(rock, lands, label);
                    rockSiteReadable(ground, layout, rock, label);
                    assert.ok(tapClearable(ground, rock), `${label}: tap-clearable at the floor`);
                }
            }
            checkGentleModes(id, seed);
        }
    }
    assert.ok(rocks > 200 && pillars > 20, `rocks ${rocks}, pillars ${pillars}`);
});

// Moves the rider to the end of the rock; returns the speed before and after the first hit.
function rideThroughRock(run: ReturnType<typeof makeRun>, rock: Rock) {
    let hit: { before: number; after: number; surge: number } | null = null;
    for (let i = 0; i < 120 && run.x < rock.x1 + 2; i++) {
        const before = run.speed,
            front = run.storm.x;
        step(run, DT);
        if (hit === null && only(run.recorded, 'obstacle:hit').length)
            hit = { before, after: run.speed, surge: run.storm.x - front };
    }
    return hit;
}

// On the ground, into the rock: a hit (the wipeout comes before obstacle:hit) and a lower speed.
function riddenIntoRock(libre: SeededLevel, rock: Rock) {
    const hit = makeRun(libre);
    place(hit, rock.x0 - 3, 14);
    hit.obstacleCursor = rock.id - 1;
    const hitSpeed = rideThroughRock(hit, rock);
    const types = hit.recorded.map(({ type }) => type);
    assert.ok(types.includes('obstacle:hit') && types.includes('wipeout'), types.join(','));
    assert.ok(types.indexOf('wipeout') < types.indexOf('obstacle:hit'), 'STEP_ORDER: wipeout before obstacle:hit');
    assert.equal(only(hit.recorded, 'wipeout')[0]?.cause, rock.kind);
    assert.ok(
        hitSpeed && hitSpeed.after <= Math.max(FLOW.floor, hitSpeed.before * HAZARD.rockKeep) + 0.05 && hit.wipeout > 0,
        JSON.stringify(hitSpeed)
    );
    assert.equal(only(hit.recorded, 'obstacle:clear').length, 0);
}

// In the air above the rock: a jump over it, obstacle:clear.
function jumpedOverRock(libre: SeededLevel, rock: Rock) {
    const over = makeRun(libre);
    place(over, rock.x0 - 2.5, 12);
    over.obstacleCursor = rock.id - 1;
    jump(over);
    for (let i = 0; i < 240 && over.x < rock.x1 + 2; i++) step(over, DT);
    const [clear] = only(over.recorded, 'obstacle:clear');
    assert.deepEqual([clear?.kind, clear?.method], [rock.kind, 'jump']);
    assert.equal(only(over.recorded, 'obstacle:hit').length, 0);
}

// Voyage: a stumble keeps the chain and sends no wipeout.
function voyageStumbles() {
    const voyageLevel = seededLevel(rawLevel('aube-des-dunes'), 11, 'voyage');
    const soft = findRock(voyageLevel);
    assert.ok(soft);
    const stumble = makeRun(voyageLevel, 'voyage');
    place(stumble, soft.x0 - 3, 14);
    stumble.obstacleCursor = soft.id - 1;
    const stumbleSpeed = rideThroughRock(stumble, soft);
    const soft_types = stumble.recorded.map(({ type }) => type);
    assert.ok(soft_types.includes('obstacle:hit') && !soft_types.includes('wipeout'), soft_types.join(','));
    assert.ok(stumbleSpeed);
    assert.ok(
        stumbleSpeed.after >= VOYAGE_FLOW.floor && stumbleSpeed.after <= stumbleSpeed.before * HAZARD.stumbleKeep + 0.05
    );
    assert.ok(stumble.wipeout > 0 && stumble.wipeout <= HAZARD.stumble);
}

// An early Libre rock (x < HAZARD.softUntil) is a stumble too,
// but the live chain is lost and the storm surges like a hard landing.
function earlyRockStumbles(seed: number) {
    const level = seededLevel(rawLevel('aube-des-dunes'), seed);
    const early = findRock(level, 0, HAZARD.softUntil);
    if (!early) return false;
    const run = makeRun(level);
    place(run, early.x0 - 3, 20);
    run.obstacleCursor = early.id - 1;
    run.combo.links = 3;
    run.combo.tricks = 1;
    run.combo.pending = 500;
    run.combo.grace = 5;
    const speeds = rideThroughRock(run, early);
    const eventTypes = run.recorded.map(({ type }) => type);
    assert.ok(
        eventTypes.includes('obstacle:hit') && !eventTypes.includes('wipeout'),
        `seed ${seed}: ${eventTypes.join(',')}`
    );
    assert.ok(
        eventTypes.indexOf('combo:lost') >= 0 && eventTypes.indexOf('combo:lost') < eventTypes.indexOf('obstacle:hit'),
        'chain lost, STEP_ORDER'
    );
    assert.equal(run.combo.links, 0);
    assert.ok(speeds);
    assert.ok(Math.abs(speeds.after - speeds.before * HAZARD.softKeep) < 0.05, JSON.stringify(speeds));
    assert.ok(speeds.after > 15, 'a rock at the start never drops the rider to the floor');
    assert.ok(run.wipeout > 0 && run.wipeout <= HAZARD.stumble);
    assert.ok(speeds.surge >= STORM.surge.difficult, 'the storm surges');
    return true;
}

void test('obstacles (runtime): riding into one is a wipeout (Libre) or a stumble (Voyage); jumping it emits obstacle:clear', () => {
    const libre = seededLevel(rawLevel('aube-des-dunes'), 11);
    // Past the forgiving opening (HAZARD.softUntil) a Libre rock is a wipeout.
    const rock = findRock(libre, HAZARD.softUntil);
    assert.ok(rock);
    riddenIntoRock(libre, rock);
    jumpedOverRock(libre, rock);
    voyageStumbles();
    let early_hits = 0;
    for (const seed of [11, 2026, 7]) {
        if (earlyRockStumbles(seed)) early_hits++;
    }
    assert.equal(early_hits, 3, 'an early rock on every seed');
});
