import type { Level, Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, guide, snapToGround } from './Builders.ts';

// Les éclats dessinent la trajectoire : une ligne au sol sur la route principale, un arc au-dessus de chaque
// saut, une traînée vers chaque route facultative. Rien n'est posé au hasard.
export function gardenPickups(platforms: Platform[]): Pickup[] {
    const pickups: Pickup[] = [];
    for (const [from, to] of [
        [4, 26],
        [32, 56],
        [64, 80],
        [90, 104],
        [108, 126],
        [133, 148],
        [156, 166],
        [170, 186],
        [200, 250],
        [272, 282],
        [298, 328],
        [338, 361],
        [373, 379],
        [387, 438],
        [524, 538],
        [596, 616],
    ] satisfies [number, number][])
        guide(pickups, platforms, `g${from}`, from, to, { step: 1.3 });
    // Arcs des sauts et des routes hautes : [x, y, nombre, espacement, flèche].
    for (const [x, y, count, spacing, lift] of [
        [15.6, 3.4, 4, 0.9, 0.5],
        [21.6, 5.4, 6, 0.9, 0.6],
        [84, 2.5, 5, 0.9, 4.2],
        [109.6, 5.6, 4, 0.9, 0.5],
        [116.6, 6.2, 4, 0.9, 0.5],
        [123.6, 6.8, 4, 0.9, 0.5],
        [149, 6.6, 6, 0.9, 1.2],
        [172.6, 13.2, 5, 0.9, 0.5],
        [189, 12.2, 8, 1.4, 1.2],
        [201, 10, 8, 0.9, 0.5],
        [214.6, 10.6, 6, 0.9, 0.5],
        [224.4, 11.6, 3, 0.9, 0.3],
        [231.4, 12, 3, 0.9, 0.3],
        [239, 11, 8, 0.9, 0.5],
        [250.5, 9.6, 5, 1.1, 0.8],
        [364, 4.9, 8, 1.0, 0.4],
        [380.4, 5.2, 6, 1.0, 1.6],
        [453.4, 10.6, 3, 0.9, 1.2],
        [461.4, 12.6, 3, 0.9, 1.2],
        [469.4, 14.6, 3, 0.9, 1.2],
    ] satisfies [number, number, number, number, number][])
        arc(pickups, `a${x}`, x, y, count, spacing, lift);
    // Le grand plané : les éclats suivent la pente réelle du voile lancé en courant depuis le sommet.
    for (let index = 0; index < 26; index++) {
        const x = 489 + index * 2;
        pickups.push({ id: `glide-${index}`, x, y: Math.round((18.7 - (x - 490) * 0.34) * 100) / 100, kind: 'shard' });
    }
    pickups.push(
        { id: 'heart-terrace', x: 102, y: 5.6, kind: 'heart' },
        { id: 'heart-cliff', x: 184, y: 11.6, kind: 'heart' },
        { id: 'heart-lantern', x: 274, y: 4.6, kind: 'heart' },
        { id: 'heart-door', x: 326, y: 4.6, kind: 'heart' },
        { id: 'heart-summit', x: 483, y: 16.6, kind: 'heart' },
        { id: 'heart-arena', x: 544, y: 1.6, kind: 'heart' },
        { id: 'letter-s', x: 44, y: 1.9, kind: 'letter', letter: 'S' },
        { id: 'letter-i', x: 79, y: 1.5, kind: 'letter', letter: 'I' },
        { id: 'letter-l', x: 300, y: 4.6, kind: 'letter', letter: 'L' },
        { id: 'letter-e', x: 548, y: 1.6, kind: 'letter', letter: 'E' },
        { id: 'memory-cliff', x: 181.5, y: 15.5, kind: 'memory' },
        { id: 'memory-canopy', x: 246, y: 11.4, kind: 'memory' },
        { id: 'memory-summit', x: 480.5, y: 18.5, kind: 'memory' }
    );
    return pickups;
}

export function gardenEnemies(platforms: Platform[]) {
    const grounded = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const fly = (id: string, x: number, y: number) => enemy(id, x, y, 'luciole', { bob: 0.35, patrol: 0 });
    return [
        // L'orée : un Ronceur à écraser, une luciole au-dessus du grand vide.
        enemy('r1', 36, 0),
        enemy('r2', 53, 0),
        fly('f1', 60.5, 1.5),
        // Les terrasses : la Carapace se brise au coup lourd, les lucioles font la route haute.
        enemy('k1', 97, 0, 'carapace'),
        fly('f2', 114.5, 6.2),
        fly('f3', 121.5, 6.8),
        enemy('r3', 116, 0),
        enemy('c1', 142, 0, 'ronceur', { charger: true, patrol: 0, hp: 2 }),
        enemy('r4', 161, 0),
        // La canopée : une cage sur le long rebord ; le sous-bois est gardé.
        fly('f4', 210.5, 10.6),
        enemy('cage-canopy', 243, 10, 'cage', { patrol: 0 }),
        enemy('r5', 216, 0),
        enemy('t1', 236, 0, 'tireur', { hp: 2 }),
        enemy('r6', 262, 0),
        // La lanterne
        enemy('r7', 278, 0),
        enemy('t2', 322, 0, 'tireur', { hp: 2 }),
        // La fuite : rien qui arrête, tout se saute ou s'écrase.
        enemy('r8', 349, 0),
        fly('f5', 383, 5.0),
        enemy('r9', 411, 0),
        // L'ascension et le plané
        fly('f6', 462, 13.4),
        enemy('r10', 478, 0),
        fly('f7', 499, 11.5),
        enemy('wisp-glide', 506, 9.5, 'wisp', { patrol: 0 }),
        // L'arène
        enemy('r11', 532, 0),
        enemy('g-boss', 572, 0, 'gardien', { arena: { from: 562, to: 586 } }),
    ].map((foe) => (grounded.has(foe.kind) ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe));
}

export function gardenEvents(): Level['events'] {
    return [
        {
            x: 0,
            text: 'Les jardins suspendus.',
            hint: 'Courez, sautez. Tomber sur un Ronceur l’écrase et vous relance.',
        },
        {
            x: 75,
            text: 'Les terrasses.',
            hint: 'La fleur-ressort lance vers la terrasse. En haut, les rebords ; en bas, les épines.',
        },
        { x: 150, text: 'La falaise.', hint: 'Courez contre la paroi marquée pour la gravir.' },
        { x: 188, text: 'La canopée.', hint: 'Maintenez le saut dans le courant d’air : le voile vous porte.' },
        { x: 270, text: 'La lanterne.', hint: 'Frappez-la : elle ouvre la porte, mais arme les épines derrière.' },
        { x: 330, text: 'Les ronces se réveillent.', hint: 'Fuyez ! Ne vous arrêtez pas, les planches cèdent.' },
        { x: 441, text: 'L’ascension.', hint: 'La paroi, puis les piliers jusqu’au sommet.' },
        {
            x: 484,
            text: 'Le grand plané.',
            hint: 'Sautez et gardez le voile ouvert : les courants d’air vous portent à l’arène.',
        },
        { x: 540, text: 'Le Gardien-racine.', hint: 'Sautez ses ondes. Frappez-le quand il vacille.' },
    ];
}
