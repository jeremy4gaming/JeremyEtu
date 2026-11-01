import type { Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, ground, ledge, plank, rolling, snapToGround } from './Builders.ts';
import type { AuthoredLevel } from './Types.ts';

// Orage : la houle du ciel — plateaux qui montent (0 → 1,8 m), deux falaises à grimper,
// chute verglacée puis gouffre à planer, arène du Gardien sur sol plat.
// s3 is a raised terrace: its marked face must be run up, a four-metre rise no jump can clear.
function stormPlatforms(): Platform[] {
    return [
        ...rolling('s0', -8, 0, 26),
        ...rolling('s1', 21, 0.8, 16),
        ...rolling('s2', 40, 1.8, 18),
        ground('s3', 58, 19, 5.2, { runnable: true, face: 4 }),
        ...rolling('s4', 80, 1.5, 22),
        ...rolling('s5', 105, 0.7, 28, [0, 0.35, 0, 0.35]),
        ...rolling('s6', 136, 0.4, 24, [0, 0.35, 0, 0.35]),
        ledge('star-step', 7, 1.8, 4),
        ledge('star-arch', 14, 3.3, 8),
        ledge('sky-return', 28, 2.3, 5),
        ledge('glass-step', 85, 3, 5),
        ledge('glass-high', 94, 4.7, 6),
        ledge('star-hop', 4, 1.6, 4),
        ledge('dune-hop', 110, 1.7, 5),
        ledge('ridge-hop', 168, 2.0, 5),
        ledge('vale-hop', 252, 2.2, 5),
        // Second half: the far constellation. A second marked wall, a luciole valley and the
        // Gardien's arena at the very end. Carapaces always stand at least 8 m before a gap.
        ...rolling('s7', 163, 1.2, 28, [0, 0.35, 0, 0.35]),
        ...rolling('s8', 194, 1.8, 28, [0, 0.35, 0, 0.35]),
        ground('s9', 225, 19, 5.2, { runnable: true, face: 4 }),
        ...rolling('s10', 247, 2.2, 15, [0, 0.35, 0], { slick: true }),
        ground('s10b', 268, 7, 1.1, { slick: true }),
        ground('s11-arena', 278, 14, 0.4),
        ...rolling('s11b', 292, 0.4, 8),
        ground('s11-boss', 300, 26, 0.4),
        ...rolling('s11c', 326, 0.4, 14),
        ledge('far-glass', 198, 3.4, 7),
        ledge('far-high', 207, 5.0, 6),
        ledge('vale-glass', 250, 3.2, 8),
        // A low glass roof before the arena: jumps capped, the still Carapace inside only falls to a heavy punch.
        plank('glass-roof', 279, 3.2, 11),
    ];
}

function stormPickups(): Pickup[] {
    const pickups: Pickup[] = [];
    for (const [index, x, y] of [
        [0, 16, 1],
        [1, 35, 1.8],
        [2, 53, 2.6],
        [3, 70, 5.9],
        [4, 100, 2.4],
        [5, 131, 1.6],
    ] satisfies [number, number, number][])
        arc(pickups, `star-${index}`, x, y, 8, 0.62, 1.65);
    for (const [index, x, y] of [
        [6, 158, 1.6],
        [7, 189, 2.0],
        [8, 220, 5.9],
        [9, 250, 3.0],
        [10, 273, 2.0],
    ] satisfies [number, number, number][])
        arc(pickups, `star-${index}`, x, y, 8, 0.62, 1.65);
    arc(pickups, 'far-notes', 199, 4.4, 8, 0.7, 0.5);
    arc(pickups, 'chasm-notes', 260, 2.8, 7, 0.7, 1.8);
    pickups.push({ id: 'heart-storm', x: 235, y: 6.1, kind: 'heart' });
    for (const [letter, x, y] of [
        ['S', 24, 1.6],
        ['I', 130, 1.4],
        ['L', 200, 2.2],
        ['E', 320, 1.4],
    ] as [string, number, number][])
        pickups.push({ id: `storm-letter-${letter.toLowerCase()}`, x, y, kind: 'letter', letter });
    pickups.push(
        { id: 'star-memory', x: 18, y: 4.4, kind: 'memory' },
        { id: 'glass-memory', x: 97, y: 5.8, kind: 'memory' },
        { id: 'storm-memory', x: 145, y: 1.15, kind: 'memory' }
    );
    for (const [prefix, x, y] of [
        ['hop-star', 4.2, 2.4],
        ['hop-dune', 110.2, 2.5],
        ['hop-ridge', 168.2, 2.8],
        ['hop-vale', 252.2, 3.0],
    ] as [string, number, number][])
        arc(pickups, prefix, x, y, 4, 0.6, 0.5);
    return pickups;
}

function stormEnemies(platforms: Platform[]) {
    const stormGrounded = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    return [
        enemy('s-r0', 10, 0),
        enemy('s-r1', 29, 0.6),
        enemy('s-r2', 47, 1.2),
        enemy('s-r3', 68, 5.2),
        enemy('s-r4', 91, 2.0, 'luciole', { bob: 0.4 }),
        enemy('s-r5', 117, 1.3, 'luciole', { bob: 0.4, haunt: true }),
        enemy('s-r6', 170, 0.8, 'luciole', { bob: 0.4 }),
        enemy('s-r7', 183, 0.8, 'carapace'),
        enemy('s-r8', 205, 1.2, 'tireur'),
        enemy('s-haunt', 208, 1.5, 'luciole', { bob: 0.4, haunt: true }),
        enemy('s-r9', 214, 1.2, 'ronceur', { charger: true, patrol: 0 }),
        enemy('s-r10', 255, 2.0, 'luciole', { bob: 0.4 }),
        enemy('s-r11', 272, 2.0, 'luciole', { bob: 0.4 }),
        enemy('s-r12', 285, 0.4, 'carapace', { patrol: 0 }),
        enemy('wisp-s0', 150, 1.6, 'wisp', { patrol: 0 }),
        enemy('cage-s0', 250, 1.1, 'cage', { patrol: 0 }),
        enemy('s-boss', 312, 0.4, 'gardien', { arena: { from: 301, to: 324 } }),
    ].map((foe) => (stormGrounded.has(foe.kind) ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe));
}

export function storm(): AuthoredLevel {
    const platforms = stormPlatforms();
    const pickups = stormPickups();
    const enemies = stormEnemies(platforms);
    const stormHazards = [
        { id: 'glass-thorns', x: 124, y: 0.4, w: 1.5, h: 0.55 },
        { id: 'far-thorns', x: 293, y: 0.4, w: 1.5, h: 0.55 },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const stormCheckpoints = [
        { x: 3, y: 0 },
        { x: 61, y: 5.2 },
        { x: 108, y: 0.4 },
        { x: 138, y: 0.4 },
        { x: 197, y: 1.2 },
        { x: 250, y: 1.1 },
        { x: 281, y: 0.4 },
    ].map((item) => {
        if (item.x === 61) return item;
        return { ...item, y: snapToGround(platforms, item.x, item.y) };
    });
    return {
        platforms,
        pickups,
        length: 336,
        enemies,
        gateX: 329,
        hazards: stormHazards,
        checkpoints: stormCheckpoints,
        events: [
            {
                x: 0,
                text: 'Une constellation sous les pas.',
                hint: 'Sauts précis, frappes courtes, réceptions éclairées.',
            },
            { x: 46, text: 'La paroi chante.', hint: 'Courez contre la paroi aux repères lumineux pour l’escalader.' },
            {
                x: 80,
                text: 'Une lumière au-dessus de la voie.',
                hint: 'La voie haute est facultative, mais elle raconte une autre histoire.',
            },
            {
                x: 160,
                text: 'La nuit s’épaissit.',
                hint: 'Un second Tireur et des Lucioles gardent la voie lointaine.',
            },
            { x: 222, text: 'La paroi chante encore.', hint: 'Même geste, plus haut : courez, grimpez, enjambez.' },
            { x: 244, text: 'Verglas.', hint: 'La glace ne pardonne pas l’hésitation : gardez votre vitesse.' },
            {
                x: 294,
                text: 'Le Gardien-racine veille l’arche.',
                hint: 'Sautez par-dessus ses ondes, frappez-le quand il vacille.',
            },
        ],
    };
}
