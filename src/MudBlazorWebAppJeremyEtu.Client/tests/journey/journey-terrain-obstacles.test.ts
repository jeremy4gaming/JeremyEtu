// Rochers et piliers du terrain généré : sol lisible, hors zones d'atterrissage, loin des chasms et de la
// fourche, franchissables au sol ; comportement runtime (wipeout en Libre, trébuchement en Voyage, saut).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { required } from '../../Scripts/shared/required.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { Phrase, SeededLevel, TerrainLayout, Surface } from './journey-terrain-helpers.ts';
import {
    T,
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
    DEFAULT_FEATURES,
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
} from './journey-terrain-helpers.ts';

type Rock = TerrainLayout['rocks'][number];

// Recherche le premier rocher « rock » (non pilier) dans [from, to) sur les actes 2 à 59.
function findRock(level: SeededLevel, from = 0, to = Infinity) {
    for (let act = 2; act < 60; act++) {
        for (const rock of actLayout(level, act).rocks)
            if (rock.kind === 'rock' && rock.x0 >= from && rock.x1 < to) return rock;
    }
    return null;
}

// Aucune zone d'atterrissage (saut ou bord de chasm) ne doit porter un rocher.
function rockOffLandings(rock: Rock, lands: readonly Phrase[], label: string) {
    for (const phrase of lands) {
        const from = phrase.lip ?? phrase.edge;
        assert.ok(
            rock.x1 + 2 < from || rock.x0 - 2 > phrase.land,
            `${label}: on the landing of ${phrase.type} ${from}–${phrase.land}`
        );
    }
}

// Lisibilité du site : loin des chasms et de la fourche, pente du sol bornée, hauteur dans la plage.
function rockSiteReadable(ground: Surface, layout: TerrainLayout, rock: Rock, label: string) {
    for (const gap of layout.gaps) assert.ok(rock.x1 < gap.x0 - 40 || rock.x0 > gap.x1 + 30, `${label}: near a chasm`);
    if (layout.fork)
        assert.ok(
            rock.x1 < layout.fork.start - 44 || rock.x0 > layout.fork.start + layout.fork.ramp + 6,
            `${label}: fork approach`
        );
    for (let x = rock.x0 - 1; x <= rock.x1 + 1; x += 0.25)
        assert.ok(Math.abs(slopeOf(ground, x)) <= T.ROCK_MAX_SLOPE + 1e-9, `${label}: slope`);
    assert.ok(rock.height >= 0.7 && rock.height <= 1.2 && rock.top >= ground(rock.x) + rock.height - 1e-9);
}

// Un coup de pied (rocher) ou une demi-charge (pilier) au sol passe si un décollage existe 1 à 5 u avant.
function tapClearable(ground: Surface, rock: Rock) {
    const charge = rock.kind === 'pillar' ? 0.5 : 0;
    for (let d = 1; d <= 5; d += 0.25) {
        if (floorArcClears(ground, rock, rock.x0 - d, charge)) return true;
    }
    return false;
}

// Trajectoire depuis le décollage x0 à la vitesse plancher : vrai si elle évite le rocher.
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

// Voyage : doux (≤ 1 petit rocher par acte, avant sa zone de jointure) ; Zen : aucun.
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
                const lands = layout.phrases.filter((p) => p.land !== undefined && p.type !== 'chasm');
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
    assert.equal(DEFAULT_FEATURES.obstacles, true, 'the obstacles flag ships with V2');
});

// Fait avancer le rider jusqu'à la fin du rocher ; renvoie la vitesse avant et après le premier choc.
function rideThroughRock(run: JourneyState, rock: Rock) {
    let hit: { before: number; after: number } | null = null;
    for (let i = 0; i < 120 && run.x < rock.x1 + 2; i++) {
        const before = run.speed;
        step(run, DT);
        if (hit === null && run.obstacleHits) hit = { before, after: run.speed };
    }
    return hit;
}

// Au sol, dans le rocher : coup (wipeout avant obstacle:hit), vitesse réduite.
function riddenIntoRock(libre: SeededLevel, rock: Rock) {
    const hit = makeRun(libre);
    place(hit, rock.x0 - 3, 14);
    hit.obstacleCursor = rock.id - 1;
    const hitSpeed = rideThroughRock(hit, rock);
    const types = hit.events_.map(([type]) => type);
    assert.ok(types.includes('obstacle:hit') && types.includes('wipeout'), types.join(','));
    assert.ok(types.indexOf('wipeout') < types.indexOf('obstacle:hit'), 'STEP_ORDER: wipeout before obstacle:hit');
    const wipeoutEvent = hit.events_.find(([type]) => type === 'wipeout');
    assert.ok(wipeoutEvent);
    assert.equal(wipeoutEvent[1]['cause'], rock.kind);
    assert.ok(
        hitSpeed && hitSpeed.after <= Math.max(FLOW.floor, hitSpeed.before * HAZARD.rockKeep) + 0.05 && hit.wipeout > 0,
        JSON.stringify(hitSpeed)
    );
    assert.equal(hit.obstacleClears, 0);
}

// En l'air au-dessus du rocher : franchi par un saut, obstacle:clear.
function jumpedOverRock(libre: SeededLevel, rock: Rock) {
    const over = makeRun(libre);
    place(over, rock.x0 - 2.5, 12);
    over.obstacleCursor = rock.id - 1;
    jump(over);
    for (let i = 0; i < 240 && over.x < rock.x1 + 2; i++) step(over, DT);
    const clear = over.events_.find(([type]) => type === 'obstacle:clear');
    assert.ok(clear, 'obstacle:clear');
    assert.deepEqual([clear[1]['kind'], clear[1]['method']], [rock.kind, 'jump']);
    assert.equal(over.obstacleHits, 0);
}

// Voyage : un trébuchement garde la chaîne et n'émet aucun wipeout.
function voyageStumbles() {
    const voyageLevel = seededLevel(rawLevel('aube-des-dunes'), 11, 'voyage');
    const soft = findRock(voyageLevel);
    assert.ok(soft);
    const stumble = makeRun(voyageLevel, 'voyage');
    place(stumble, soft.x0 - 3, 14);
    stumble.obstacleCursor = soft.id - 1;
    const stumbleSpeed = rideThroughRock(stumble, soft);
    const soft_types = stumble.events_.map(([type]) => type);
    assert.ok(soft_types.includes('obstacle:hit') && !soft_types.includes('wipeout'), soft_types.join(','));
    assert.ok(stumbleSpeed);
    assert.ok(
        stumbleSpeed.after >= VOYAGE_FLOW.floor && stumbleSpeed.after <= stumbleSpeed.before * HAZARD.stumbleKeep + 0.05
    );
    assert.ok(stumble.wipeout > 0 && stumble.wipeout <= HAZARD.stumble);
}

// V6 (ISS-042): an early Libre rock (x < HAZARD.softUntil) is a stumble too,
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
    assert.ok(run.storm);
    const surged = run.storm.surged;
    const speeds = rideThroughRock(run, early);
    const eventTypes = run.events_.map(([type]) => type);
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
    assert.ok(run.storm.surged > surged, 'the storm surges');
    return true;
}

void test('obstacles (runtime): riding into one is a wipeout (Libre) or a stumble (Voyage); jumping it emits obstacle:clear', () => {
    const libre = seededLevel(rawLevel('aube-des-dunes'), 11);
    // V6: past the forgiving opening (HAZARD.softUntil) a Libre rock is a wipeout.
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
