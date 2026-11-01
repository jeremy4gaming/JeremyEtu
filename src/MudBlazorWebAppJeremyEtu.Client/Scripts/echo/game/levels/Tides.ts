import type { Hazard, Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, ledge, plank, rolling, ground, snapToGround } from './Builders.ts';
import type { AuthoredLevel } from './Types.ts';

// Marées : la houle en terrain — plateaux qui montent et descendent (0 → 1,6 m),
// deuxième pont friable sous le feu d'un Tireur, canon du ressac par-dessus le récif.
function tidesFirstAct(crumble: { delay: number; regrow: number }): Platform[] {
    return [
        ...rolling('t0', -8, 0, 29),
        ...rolling('t1', 24, 0.7, 20),
        ...rolling('t2', 47, 1.5, 21),
        plank('plank-a', 68.4, 1, 2.2, { crumble }),
        plank('plank-b', 71.1, 1, 2.2, { crumble }),
        plank('plank-c', 73.8, 1, 2.2, { crumble }),
        ...rolling('t3', 77, 0.6, 18),
        ...rolling('t4', 98, 0.2, 27, [0, 0.35, 0, 0.35]),
        ...rolling('t5', 128, 1.0, 32, [0, 0.35, 0, 0.35]),
        ledge('bell-step', 13, 1.9, 4),
        ledge('bell-bridge', 20, 3.2, 10),
        ledge('wheel-deck', 54, 3.1, 8),
        ledge('tide-lift', 82, 2.8, 4, { motion: { amplitude: 0.6, period: 4, phase: 0 } }),
        ledge('loft', 107, 2.2, 7),
        ledge('spray-hop', 6, 1.6, 4),
        ledge('dock-hop', 102, 1.7, 5),
        ledge('reef-hop', 134, 1.9, 5),
        ledge('far-hop', 234, 2.1, 5),
        ledge('surge-hop', 330, 1.9, 5),
    ];
}

// Second half: the copper current. A second sniper, a second crumbling bridge, an armoured
// pair and a flier over the far pontoons. Carapaces always stand at least 8 m before a gap
// so their jump lands on solid ground.
function tidesSecondAct(crumble: { delay: number; regrow: number }): Platform[] {
    return [
        ...rolling('t6', 163, 1.6, 28, [0, 0.35, 0, 0.35]),
        plank('plank-d', 191.4, 1, 2.2, { crumble }),
        plank('plank-e', 194.1, 1, 2.2, { crumble }),
        plank('plank-f', 196.8, 1, 2.2, { crumble }),
        ...rolling('t7', 199, 0.7, 28, [0, 0.35, 0, 0.35]),
        ...rolling('t8', 230, 1.3, 28, [0, 0.35, 0, 0.35]),
        ledge('tide-lift-2', 206, 3.0, 6, { motion: { amplitude: 0.6, period: 4, phase: 1.5 } }),
        ledge('far-loft', 240, 3.0, 6),
    ];
}

// Third act: the low tide. A copper pipe to crawl under (jumps capped, armour answered
// with a charged punch), then the great surge, a 7 m glide over open water.
// The duelling floor under the pipe stays flat: no step to trip a jump (DK arena rule).
// Raised to 0.9 so the route keeps its swell; the pipe floats higher too.
function tidesThirdAct(): Platform[] {
    return [
        ...rolling('t9', 261, 0.9, 28, [0, 0.35, 0, 0.35]),
        ground('t10-arena', 292, 16, 0.9),
        ...rolling('t10b', 308, 0.6, 12),
        ...rolling('t11', 327, 0.5, 25, [0, 0.35, 0, 0.35], { slick: true }),
        ground('t11b', 362, 10, 0.5),
        ...tidesEscapePlanks(),
        plank('pipe-roof', 296, 3.5, 12),
    ];
}

// Escape sprint: five planks that never grow back. Fall, and the checkpoint restores them.
function tidesEscapePlanks(): Platform[] {
    const planks: Platform[] = [];
    for (const [key, x] of [
        ['g', 352],
        ['h', 354],
        ['i', 356],
        ['j', 358],
        ['k', 360],
    ] as [string, number][])
        planks.push(plank(`esc-${key}`, x, 0.4, 2, { crumble: { delay: 0.55 } }));
    return planks;
}

function tidesPlatforms(): Platform[] {
    const crumble = { delay: 0.55, regrow: 3.2 };
    return [...tidesFirstAct(crumble), ...tidesSecondAct(crumble), ...tidesThirdAct()];
}

function tidesPickups(): Pickup[] {
    const pickups: Pickup[] = [];
    for (const [index, x, y] of [
        [0, 19, 1],
        [1, 42, 1.8],
        [2, 66, 2.4],
        [3, 93, 1.5],
        [4, 123, 1.2],
    ] satisfies [number, number, number][])
        arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    for (const [index, x, y] of [
        [5, 158, 1.8],
        [6, 189, 2.4],
        [7, 225, 1.6],
    ] satisfies [number, number, number][])
        arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    arc(pickups, 'lift-notes', 206, 4.0, 7, 0.7, 0.5);
    for (const [index, x, y] of [
        [8, 256, 2.2],
        [9, 287, 1.8],
    ] satisfies [number, number, number][])
        arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    arc(pickups, 'surge-blast', 248, 2.6, 6, 0.7, 1.6);
    arc(pickups, 'great-surge', 318, 1.6, 10, 0.85, 2.2);
    pickups.push({ id: 'heart-tide', x: 206, y: 1.6, kind: 'heart' });
    for (const [letter, x, y] of [
        ['S', 26, 1.5],
        ['I', 100, 1.7],
        ['L', 210, 1.6],
        ['E', 340, 1.6],
    ] as [string, number, number][])
        pickups.push({ id: `tide-letter-${letter.toLowerCase()}`, x, y, kind: 'letter', letter });
    pickups.push(
        { id: 'copper-memory', x: 25, y: 4.35, kind: 'memory' },
        { id: 'wheel-memory', x: 58, y: 4.2, kind: 'memory' },
        { id: 'loft-memory', x: 110, y: 3.4, kind: 'memory' }
    );
    for (const [prefix, x, y] of [
        ['hop-spray', 6.2, 2.4],
        ['hop-dock', 102.2, 2.5],
        ['hop-reef', 134.2, 2.7],
        ['hop-far', 234.2, 2.9],
        ['hop-surge', 330.2, 2.7],
    ] as [string, number, number][])
        arc(pickups, prefix, x, y, 4, 0.6, 0.5);
    return pickups;
}

function tidesEnemies(platforms: Platform[]) {
    const tideGrounded = new Set(['ronceur', 'carapace', 'tireur', 'cage']);
    return [
        enemy('t-r0', 10, 0),
        enemy('t-r1', 40, 0.5, 'tireur'),
        enemy('t-r2', 57, 1),
        enemy('t-r3', 88, 0.5),
        enemy('t-r4', 113, 0),
        enemy('t-r5', 188, 0.8, 'tireur'),
        enemy('t-r6', 182, 0.8, 'carapace'),
        enemy('t-r7', 208, 0.4, 'ronceur', { charger: true, patrol: 0 }),
        enemy('t-r8', 215, 2.6, 'luciole', { bob: 0.4 }),
        enemy('t-r9', 236, 0.8),
        enemy('wisp-t0', 60, 2.0, 'wisp', { patrol: 0 }),
        enemy('t-r10', 244, 0.8, 'carapace'),
        enemy('t-r11', 272, 0.6),
        enemy('t-r12', 282, 0.6, 'carapace'),
        enemy('t-r13', 299, 0.6, 'carapace', { patrol: 0 }),
        enemy('t-r14', 309, 0.6),
        enemy('t-r15', 334, 0.4, 'tireur'),
        enemy('t-r16', 344, 0.4),
        enemy('cage-t0', 120, 0.5, 'cage', { patrol: 0 }),
        enemy('cage-t1', 340, 0.4, 'cage', { patrol: 0 }),
        enemy('gate-c1', 316.9, 0.6, 'ronceur', { patrol: 0 }),
        enemy('gate-r1', 317.0, 0.6, 'ronceur', { patrol: 0 }),
    ].map((foe) => (tideGrounded.has(foe.kind) ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe));
}

function tidesHazards(platforms: Platform[]): Hazard[] {
    return [
        { id: 'copper-thorns', x: 136, y: 0.4, w: 1.6, h: 0.55 },
        { id: 'forge-jet-0', x: 146, y: 0.4, w: 1.2, h: 1.0, jet: { on: 1.0, off: 1.6, phase: 0 } },
        { id: 'forge-jet-1', x: 266, y: 0.6, w: 1.2, h: 1.0, jet: { on: 1.2, off: 1.4, phase: 0.7 } },
        { id: 'brass-thorns', x: 220, y: 0.4, w: 1.4, h: 0.55 },
        { id: 'reef-thorns', x: 250, y: 0.8, w: 1.5, h: 0.55 },
        { id: 'low-thorns', x: 274, y: 0.6, w: 1.4, h: 0.55 },
        { id: 'surge-thorns', x: 349, y: 0.4, w: 1.5, h: 0.55 },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
}

function tidesCheckpoints(platforms: Platform[]) {
    return [
        { x: 3, y: 0 },
        { x: 50, y: 1 },
        { x: 101, y: 0 },
        { x: 166, y: 0.8 },
        { x: 202, y: 0.4 },
        { x: 264, y: 0.6 },
        { x: 295, y: 0.6 },
        { x: 312, y: 0.6 },
        { x: 330, y: 0.4 },
        { x: 350, y: 0.4 },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
}

export function tides(): AuthoredLevel {
    const platforms = tidesPlatforms();
    const pickups = tidesPickups();
    const enemies = tidesEnemies(platforms);
    const hazards = tidesHazards(platforms);
    const checkpoints = tidesCheckpoints(platforms);
    // Copper surge cannon (DK barrel): blasts over the reef thorns onto the far pontoon.
    const surgeY = snapToGround(platforms, 247, 1.3);
    return {
        platforms,
        pickups,
        length: 370,
        enemies,
        springs: [{ id: 'surge-cannon', x: 247, y: surgeY, w: 1.2, power: 19, angle: 30 }],
        hazards,
        checkpoints,
        gates: [{ id: 'gate-tide', x: 316, y: 0.6, w: 0.6, h: 6, foes: ['gate-c1', 'gate-r1'] }],
        events: [
            { x: 0, text: 'Les roues de cuivre chantent.', hint: 'Une nouvelle cadence, des pontons et des cloches.' },
            { x: 74, text: 'La marée soulève les notes.', hint: 'La plateforme haute suit une pulsation lente.' },
            {
                x: 162,
                text: 'Le courant se resserre.',
                hint: 'Un second Tireur veille : avancez sous sa garde ou frappez ses graines.',
            },
            {
                x: 190,
                text: 'Le pont ne vous attend pas.',
                hint: 'Courez sur les planches friables sans vous arrêter.',
            },
            { x: 258, text: 'Marée basse.', hint: 'Le récif est à découvert : épines, crabes et coquilles blindées.' },
            { x: 292, text: 'Sous le tuyau.', hint: 'Pas de place pour sauter : un coup lourd chargé perce la garde.' },
            { x: 318, text: 'La grande houle.', hint: 'Sautez et planez par-dessus l’eau en suivant les éclats.' },
            {
                x: 324,
                text: 'Le pont est verglacé.',
                hint: 'La marée a tout mouillé : gardez votre élan, ne vous arrêtez pas sur les planches.',
            },
            { x: 352, text: 'Fuyez !', hint: 'Le pont s’effondre derrière vous : courez jusqu’à l’arche.' },
        ],
    };
}
