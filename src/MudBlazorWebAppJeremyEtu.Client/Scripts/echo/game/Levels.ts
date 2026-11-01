import { EXPERIENCES, getExperience } from '../Catalog.ts';
import { isScore, scoreLevel } from './Score.ts';
import type { Level, Platform, Pickup, Hazard } from './Simulation.ts';
import type { FoeSpec } from './Foes.ts';

export type Medals = { gold: number; silver: number; bronze: number };
export type CourseLevel = Level & { medals?: Medals };
export type AuthoredLevel = Omit<Level, 'id' | 'title' | 'theme' | 'kind' | 'spawn' | 'portals' | 'revision'>;
export type TrackStep = number | [number, number, Partial<Platform>?];

// Authored, original layouts. XY collision surfaces are also the source of the
// visible terrain: no decorative island can pretend to be a different collider.
const ground = (id: string, x: number, width: number, y = 0, extra: Partial<Platform> = {}): Platform => ({
    id,
    x,
    y: y - 8,
    w: width,
    h: 8,
    kind: 'ground',
    ...extra,
});
const plank = (id: string, x: number, top: number, width: number, extra: Partial<Platform> = {}): Platform => ({
    id,
    x,
    y: top - 0.6,
    w: width,
    h: 0.6,
    kind: 'plank',
    ...extra,
});
const ledge = (id: string, x: number, y: number, width: number, extra: Partial<Platform> = {}): Platform => ({
    id,
    x,
    y: y - 0.38,
    w: width,
    h: 0.38,
    kind: 'ledge',
    oneWay: true,
    ...extra,
});
const PATROL: Record<string, number> = { ronceur: 0.85, carapace: 0.7, tireur: 0, luciole: 2.2, gardien: 0 };
// Les jardins battent à 96 BPM : un temps = 0,625 s. Les rebords et les jets sont calés sur cette pulsation.
const BEAT = 60 / 96;
// Épreuve chronométrée des jardins : durée totale de la course, en secondes, pour une course de 2 à 4 minutes.
// Seuils provisoires : à recaler après des essais avec de vrais joueurs.
const JARDINS_MEDALS = Object.freeze({ gold: 120, silver: 160, bronze: 220 });
const enemy = (id: string, x: number, y: number, kind = 'ronceur', extra: Partial<FoeSpec> = {}): FoeSpec => ({
    id,
    x,
    y,
    kind,
    patrol: PATROL[kind] ?? 0,
    ...extra,
});
// Donkey Kong / Rayman lesson: never a long flat. Long grounds are split into
// walkable hillocks (0.35 m steps, auto-stepped by collideX) with inner gaps so the
// route constantly rises, dips, jumps and climbs instead of running flat.
function rolling(
    prefix: string,
    x: number,
    y: number,
    totalW: number,
    profile: number[] = [0, 0.35, 0],
    extra: Partial<Platform> = {}
) {
    const out: Platform[] = [];
    const w = totalW / profile.length;
    for (let index = 0; index < profile.length; index++)
        out.push(ground(`${prefix}-${index}`, x + index * w, w, y + profile[index], extra));
    return out;
}

function topAt(platforms: Platform[], x: number) {
    // Snap only onto real ground: roofs (planks) and ledges above must never
    // attract a grounded enemy, a hazard or a checkpoint.
    let top = -Infinity;
    for (const item of platforms) {
        if (item.kind !== 'ground' || item.broken) continue;
        if (x >= item.x && x <= item.x + item.w) top = Math.max(top, platformTop({ ...item, motion: null }, 0));
    }
    return top;
}

function snapToGround(platforms: Platform[], x: number, fallback: number, lift = 0) {
    const top = topAt(platforms, x);
    return (top > -Infinity ? top : fallback) + lift;
}

// The gallery hangs the three authored paintings. The other experiences (endless,
// story, rhythm scores) stay playable through direct URLs for tests, but the gallery
// is three paintings: walk in, jump in.
const HUB_WORKS = Object.freeze(
    ['jardins', 'marees', 'orage'].map((id) => {
        const experience = EXPERIENCES.find((item) => item.id === id) ?? EXPERIENCES[0];
        return {
            id: experience.id,
            title: experience.title,
            short: experience.short,
            tag: experience.tag,
            theme: experience.theme,
            bpm: experience.bpm,
            art: experience,
            label: `${experience.bpm} BPM · musical`,
        };
    })
);

export function hubLevel(returnX = 3): Level {
    const length = HUB_WORKS.length * 14 + 12;
    return {
        id: 'hub',
        title: 'La galerie des voix',
        theme: 'galerie',
        kind: 'hub',
        length,
        spawn: { x: Math.max(1, Math.min(length - 8, returnX)), y: 0 },
        platforms: [ground('gallery-floor', -12, length + 16)],
        enemies: [],
        hazards: [],
        pickups: [],
        checkpoints: [],
        events: [],
        springs: [],
        updrafts: [],
        // Enter only after a deliberate jump, never a ground walk or respawn.
        portals: HUB_WORKS.map((work, index) => ({ ...work, x: 10 + index * 14, y: 1.1, w: 4.5, h: 4.65 })),
        revision: 0,
    };
}

function arc(pickups: Pickup[], prefix: string, x: number, y: number, count = 7, spacing = 0.58, lift = 1.3) {
    for (let index = 0; index < count; index++)
        pickups.push({
            id: `${prefix}-${index}`,
            x: x + index * spacing,
            y: y + Math.sin((index / Math.max(1, count - 1)) * Math.PI) * lift,
            kind: 'shard',
        });
}

// Tracé continu : un nombre est un vide (en mètres), [largeur, hauteur] est un morceau de sol.
// Les marches entre morceaux voisins restent ≤ 0,35 m : elles se franchissent sans sauter et dessinent des collines.
function track(prefix: string, x: number, steps: TrackStep[]) {
    const out: Platform[] = [];
    let index = 0;
    for (const step of steps) {
        if (typeof step === 'number') {
            x += step;
            continue;
        }
        const [w, top, extra] = step;
        out.push(ground(`${prefix}-${index++}`, x, w, top, extra));
        x += w;
    }
    return out;
}

// Traînée de Lums qui épouse le relief : suit le sol à `base` mètres, fait un arc au-dessus de chaque vide
// (la hauteur de l'arc grandit avec la largeur du vide) et évite les rebords posés au-dessus.
function guide(
    pickups: Pickup[],
    platforms: Platform[],
    prefix: string,
    x0: number,
    x1: number,
    { step = 0.7, base = 1.0, lift = 0.45 }: { step?: number; base?: number; lift?: number } = {}
) {
    const floors = platforms.filter((item) => item.kind === 'ground' && !item.broken).sort((a, b) => a.x - b.x);
    const others = platforms.filter((item) => item.kind !== 'ground');
    let n = 0;
    for (let x = x0; x <= x1 + 1e-6; x += step) {
        let y;
        const top = topAt(platforms, x);
        if (top > -Infinity) y = top + base;
        else {
            const left = [...floors].reverse().find((item) => item.x + item.w <= x);
            const right = floors.find((item) => item.x >= x);
            if (!left || !right) continue;
            const a = left.x + left.w;
            const b = right.x;
            const t = (x - a) / (b - a);
            const lt = left.y + left.h;
            const rt = right.y + right.h;
            y = lt + (rt - lt) * t + base + Math.min(3.4, lift + (b - a) * 0.26) * Math.sin(Math.PI * t);
        }
        if (
            others.some(
                (item) =>
                    x > item.x - 0.3 && x < item.x + item.w + 0.3 && y > item.y - 0.45 && y < item.y + item.h + 0.45
            )
        )
            continue;
        pickups.push({
            id: `${prefix}-${n++}`,
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
            kind: 'shard',
        });
    }
}

function gardens(): AuthoredLevel {
    // Les jardins suspendus, version 4 : huit pièces courtes, à la manière des niveaux du dépôt de référence.
    // Chaque pièce combine quelques éléments ; un interrupteur ouvre une porte et arme les épines derrière.
    //  1 Antichambre (0–45)     courir, un vide de 3 m, un Ronceur.
    //  2 Passerelle (45–79)     un vide de 6 m, deux Ronceurs, une Ronce qui charge.
    //  3 Puits (79–104)         deux rebords qui montent, un souvenir au sommet, une luciole.
    //  4 Halle (104–154)        une Carapace, un Tireur, des épines, un vide de 4 m.
    //  5 Porte (154–210)        une lanterne ouvre la porte ; les épines derrière s'arment.
    //  6 Pont (210–270)         des rebords qui oscillent, des planches friables, une cage, un Tireur.
    //  7 Arène (270–350)        le Gardien-racine, puis l'arche.
    const platforms = [
        ...track('a', -8, [[30, 0], 3, [20, 0]]),
        ...track('b', 45, [[12, 0], 6, [16, 0]]),
        ...track('c', 79, [[25, 0]]),
        ...track('e', 104, [[30, 0], 4, [16, 0]]),
        ...track('f', 154, [[24, 0]]),
        ...track('g', 178, [[32, 0]]),
        ...track('h', 210, [[20, 0], 6, [14, 0]]),
        plank('leaf-a', 250.2, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        plank('leaf-b', 252.4, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        plank('leaf-c', 254.6, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        plank('leaf-d', 256.8, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        ground('g3', 259, 11, 0),
        ground('arena', 270, 62, 0),
        ground('finish', 332, 18, 0),
    ];
    platforms.push(ledge('shaft-1', 86, 2.2, 6), ledge('shaft-2', 95, 4.4, 6));
    platforms.push(
        ledge('sway-a', 230.4, 2.0, 2.4, { motion: { amplitude: 0.5, period: 2 * BEAT, phase: 0 } }),
        ledge('sway-b', 233.6, 2.0, 2.4, { motion: { amplitude: 0.5, period: 2 * BEAT, phase: Math.PI } })
    );
    const pickups: Pickup[] = [];
    arc(pickups, 'pit-a', 22.4, 1.0, 5, 0.55, 1.4);
    arc(pickups, 'gap-b', 57.4, 1.2, 6, 0.7, 1.6);
    arc(pickups, 'gap-e', 134.4, 1.0, 4, 0.8, 1.2);
    arc(pickups, 'gap-h', 230.4, 3.2, 5, 0.6, 1.2);
    arc(pickups, 'shaft-notes', 87, 3.0, 4, 0.7, 0.4);
    for (const [from, to] of [
        [3, 20],
        [46, 56],
        [64, 78],
        [106, 132],
        [139, 152],
        [156, 176],
        [212, 228],
        [238, 248],
        [262, 268],
        [272, 330],
    ])
        guide(pickups, platforms, `l${from}`, from, to, { step: 1.2 });
    pickups.push(
        { id: 'heart-hall', x: 116, y: 1.8, kind: 'heart' },
        { id: 'heart-boss', x: 272, y: 1.8, kind: 'heart' },
        { id: 'heart-pont', x: 246, y: 1.8, kind: 'heart' },
        { id: 'letter-s', x: 20, y: 1.6, kind: 'letter', letter: 'S' },
        { id: 'letter-i', x: 52, y: 1.6, kind: 'letter', letter: 'I' },
        { id: 'letter-l', x: 214, y: 1.6, kind: 'letter', letter: 'L' },
        { id: 'letter-e', x: 262, y: 1.6, kind: 'letter', letter: 'E' },
        { id: 'memory-shaft', x: 98, y: 4.8, kind: 'memory' },
        { id: 'memory-door', x: 206, y: 1.8, kind: 'memory' },
        { id: 'memory-sway', x: 242, y: 2.6, kind: 'memory' }
    );
    const groundedKinds = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const enemies = [
        enemy('r1', 36, 0),
        enemy('r2', 52, 0),
        enemy('r3', 66, 0),
        enemy('c1', 74, 0, 'ronceur', { charger: true, patrol: 0, hp: 2 }),
        enemy('l1', 90, 5.2, 'luciole', { bob: 0.4 }),
        enemy('k1', 122, 0, 'carapace'),
        enemy('t1', 130, 0, 'tireur', { hp: 2 }),
        enemy('r4', 146, 0),
        enemy('tp', 218, 0, 'tireur', { hp: 2 }),
        enemy('wisp-6', 226, 3.0, 'wisp', { patrol: 0 }),
        enemy('cage-6', 240, 0, 'cage', { patrol: 0 }),
        enemy('l6', 242, 3.2, 'luciole', { bob: 0.4 }),
        enemy('r6', 266, 0),
        enemy('g-boss', 300, 0, 'gardien', { arena: { from: 292, to: 314 } }),
    ].map((foe) =>
        groundedKinds.has(foe.kind) && foe.y < 4 ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe
    );
    const hazards: Hazard[] = [
        { id: 'thorns-hall', x: 108, y: 0, w: 1.4, h: 0.55 },
        { id: 'thorns-h', x: 216, y: 0, w: 1.4, h: 0.55 },
        { id: 'trap-1', x: 184, y: 0, w: 1.4, h: 0.55, when: 'lamp' },
        { id: 'trap-2', x: 192, y: 0, w: 1.4, h: 0.55, when: 'lamp' },
        { id: 'trap-3', x: 200, y: 0, w: 1.4, h: 0.55, when: 'lamp' },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const switches = [{ id: 'lamp', x: 162.5, y: 0, w: 1.2, h: 1.2 }];
    const gates = [{ id: 'door', x: 178, y: 0, w: 0.6, h: 6, foes: [], switch: 'lamp' }];
    const checkpoints = [
        { x: 3, y: 0 },
        { x: 50, y: 0 },
        { x: 82, y: 0 },
        { x: 104, y: 0 },
        { x: 140, y: 0 },
        { x: 170, y: 0 },
        { x: 212, y: 0 },
        { x: 262, y: 0 },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    return {
        platforms,
        pickups,
        enemies,
        hazards,
        switches,
        gates,
        checkpoints,
        length: 350,
        gateX: 318,
        events: [
            {
                x: 0,
                text: 'Les jardins suspendus.',
                hint: 'Courez (Maj) et sautez le vide. Les éclats montrent la route.',
            },
            { x: 45, text: 'La passerelle.', hint: 'Une Ronce charge : sautez pendant sa mise en garde.' },
            { x: 79, text: 'Le puits.', hint: 'Montez par les rebords. Le souvenir est au sommet.' },
            { x: 104, text: 'La halle.', hint: 'Les Carapaces se brisent au coup lourd : maintenez la frappe.' },
            { x: 154, text: 'Une lanterne.', hint: 'Frappez-la : elle ouvre la porte, mais arme les épines derrière.' },
            { x: 178, text: 'La porte.', hint: 'Sautez les épines armées. Le souvenir est au bout.' },
            { x: 210, text: 'Le pont.', hint: 'Les rebords oscillent, les planches cèdent : ne vous arrêtez pas.' },
            { x: 270, text: 'Le Gardien-racine.', hint: 'Esquivez ses ondes en sautant. Frappez-le quand il vacille.' },
        ],
    };
}

function tides(): AuthoredLevel {
    // Marées : la houle en terrain — plateaux qui montent et descendent (0 → 1,6 m),
    // deuxième pont friable sous le feu d'un Tireur, canon du ressac par-dessus le récif.
    const crumble = { delay: 0.55, regrow: 3.2 };
    const platforms = [
        ...rolling('t0', -8, 0, 29),
        ...rolling('t1', 24, 0.7, 20),
        ...rolling('t2', 47, 1.5, 21),
        plank('plank-a', 68.4, 1, 2.2, { crumble }),
        plank('plank-b', 71.1, 1, 2.2, { crumble }),
        plank('plank-c', 73.8, 1, 2.2, { crumble }),
        ...rolling('t3', 77, 0.6, 18),
        ...rolling('t4', 98, 0.2, 27, [0, 0.35, 0, 0.35]),
        ...rolling('t5', 128, 1.0, 32, [0, 0.35, 0, 0.35]),
    ];
    platforms.push(
        ledge('bell-step', 13, 1.9, 4),
        ledge('bell-bridge', 20, 3.2, 10),
        ledge('wheel-deck', 54, 3.1, 8),
        ledge('tide-lift', 82, 2.8, 4, { motion: { amplitude: 0.6, period: 4, phase: 0 } }),
        ledge('loft', 107, 2.2, 7)
    );
    platforms.push(
        ledge('spray-hop', 6, 1.6, 4),
        ledge('dock-hop', 102, 1.7, 5),
        ledge('reef-hop', 134, 1.9, 5),
        ledge('far-hop', 234, 2.1, 5),
        ledge('surge-hop', 330, 1.9, 5)
    );
    // Second half: the copper current. A second sniper, a second crumbling bridge, an armoured
    // pair and a flier over the far pontoons. Carapaces always stand at least 8 m before a gap
    // so their jump lands on solid ground.
    platforms.push(
        ...rolling('t6', 163, 1.6, 28, [0, 0.35, 0, 0.35]),
        plank('plank-d', 191.4, 1, 2.2, { crumble }),
        plank('plank-e', 194.1, 1, 2.2, { crumble }),
        plank('plank-f', 196.8, 1, 2.2, { crumble }),
        ...rolling('t7', 199, 0.7, 28, [0, 0.35, 0, 0.35]),
        ...rolling('t8', 230, 1.3, 28, [0, 0.35, 0, 0.35])
    );
    platforms.push(
        ledge('tide-lift-2', 206, 3.0, 6, { motion: { amplitude: 0.6, period: 4, phase: 1.5 } }),
        ledge('far-loft', 240, 3.0, 6)
    );
    // Third act: the low tide. A copper pipe to crawl under (jumps capped, armour answered
    // with a charged punch), then the great surge, a 7 m glide over open water.
    // The duelling floor under the pipe stays flat: no step to trip a jump (DK arena rule).
    // Raised to 0.9 so the route keeps its swell; the pipe floats higher too.
    platforms.push(
        ...rolling('t9', 261, 0.9, 28, [0, 0.35, 0, 0.35]),
        ground('t10-arena', 292, 16, 0.9),
        ...rolling('t10b', 308, 0.6, 12),
        ...rolling('t11', 327, 0.5, 25, [0, 0.35, 0, 0.35], { slick: true }),
        ground('t11b', 362, 10, 0.5)
    );
    // Escape sprint: five planks that never grow back. Fall, and the checkpoint restores them.
    for (const [key, x] of [
        ['g', 352],
        ['h', 354],
        ['i', 356],
        ['j', 358],
        ['k', 360],
    ] as [string, number][])
        platforms.push(plank(`esc-${key}`, x, 0.4, 2, { crumble: { delay: 0.55 } }));
    platforms.push(plank('pipe-roof', 296, 3.5, 12));
    const pickups: Pickup[] = [];
    for (const [index, x, y] of [
        [0, 19, 1],
        [1, 42, 1.8],
        [2, 66, 2.4],
        [3, 93, 1.5],
        [4, 123, 1.2],
    ])
        arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    for (const [index, x, y] of [
        [5, 158, 1.8],
        [6, 189, 2.4],
        [7, 225, 1.6],
    ])
        arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    arc(pickups, 'lift-notes', 206, 4.0, 7, 0.7, 0.5);
    for (const [index, x, y] of [
        [8, 256, 2.2],
        [9, 287, 1.8],
    ])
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
    const tideGrounded = new Set(['ronceur', 'carapace', 'tireur', 'cage']);
    const tideEnemies = [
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
    const tideHazards: Hazard[] = [
        { id: 'copper-thorns', x: 136, y: 0.4, w: 1.6, h: 0.55 },
        { id: 'forge-jet-0', x: 146, y: 0.4, w: 1.2, h: 1.0, jet: { on: 1.0, off: 1.6, phase: 0 } },
        { id: 'forge-jet-1', x: 266, y: 0.6, w: 1.2, h: 1.0, jet: { on: 1.2, off: 1.4, phase: 0.7 } },
        { id: 'brass-thorns', x: 220, y: 0.4, w: 1.4, h: 0.55 },
        { id: 'reef-thorns', x: 250, y: 0.8, w: 1.5, h: 0.55 },
        { id: 'low-thorns', x: 274, y: 0.6, w: 1.4, h: 0.55 },
        { id: 'surge-thorns', x: 349, y: 0.4, w: 1.5, h: 0.55 },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const tideCheckpoints = [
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
    // Copper surge cannon (DK barrel): blasts over the reef thorns onto the far pontoon.
    const surgeY = snapToGround(platforms, 247, 1.3);
    return {
        platforms,
        pickups,
        length: 370,
        enemies: tideEnemies,
        springs: [{ id: 'surge-cannon', x: 247, y: surgeY, w: 1.2, power: 19, angle: 30 }],
        hazards: tideHazards,
        checkpoints: tideCheckpoints,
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

function storm(): AuthoredLevel {
    // Orage : la houle du ciel — plateaux qui montent (0 → 1,8 m), deux falaises à grimper,
    // chute verglacée puis gouffre à planer, arène du Gardien sur sol plat.
    // s3 is a raised terrace: its marked face must be run up, a four-metre rise no jump can clear.
    const platforms = [
        ...rolling('s0', -8, 0, 26),
        ...rolling('s1', 21, 0.8, 16),
        ...rolling('s2', 40, 1.8, 18),
        ground('s3', 58, 19, 5.2, { runnable: true, face: 4 }),
        ...rolling('s4', 80, 1.5, 22),
        ...rolling('s5', 105, 0.7, 28, [0, 0.35, 0, 0.35]),
        ...rolling('s6', 136, 0.4, 24, [0, 0.35, 0, 0.35]),
    ];
    platforms.push(
        ledge('star-step', 7, 1.8, 4),
        ledge('star-arch', 14, 3.3, 8),
        ledge('sky-return', 28, 2.3, 5),
        ledge('glass-step', 85, 3, 5),
        ledge('glass-high', 94, 4.7, 6)
    );
    platforms.push(
        ledge('star-hop', 4, 1.6, 4),
        ledge('dune-hop', 110, 1.7, 5),
        ledge('ridge-hop', 168, 2.0, 5),
        ledge('vale-hop', 252, 2.2, 5)
    );
    // Second half: the far constellation. A second marked wall, a luciole valley and the
    // Gardien's arena at the very end. Carapaces always stand at least 8 m before a gap.
    platforms.push(
        ...rolling('s7', 163, 1.2, 28, [0, 0.35, 0, 0.35]),
        ...rolling('s8', 194, 1.8, 28, [0, 0.35, 0, 0.35]),
        ground('s9', 225, 19, 5.2, { runnable: true, face: 4 }),
        ...rolling('s10', 247, 2.2, 15, [0, 0.35, 0], { slick: true }),
        ground('s10b', 268, 7, 1.1, { slick: true }),
        ground('s11-arena', 278, 14, 0.4),
        ...rolling('s11b', 292, 0.4, 8),
        ground('s11-boss', 300, 26, 0.4),
        ...rolling('s11c', 326, 0.4, 14)
    );
    platforms.push(ledge('far-glass', 198, 3.4, 7), ledge('far-high', 207, 5.0, 6), ledge('vale-glass', 250, 3.2, 8));
    // A low glass roof before the arena: jumps capped, the still Carapace inside only falls to a heavy punch.
    platforms.push(plank('glass-roof', 279, 3.2, 11));
    const pickups: Pickup[] = [];
    for (const [index, x, y] of [
        [0, 16, 1],
        [1, 35, 1.8],
        [2, 53, 2.6],
        [3, 70, 5.9],
        [4, 100, 2.4],
        [5, 131, 1.6],
    ])
        arc(pickups, `star-${index}`, x, y, 8, 0.62, 1.65);
    for (const [index, x, y] of [
        [6, 158, 1.6],
        [7, 189, 2.0],
        [8, 220, 5.9],
        [9, 250, 3.0],
        [10, 273, 2.0],
    ])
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
    const stormGrounded = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const stormEnemies = [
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
        enemies: stormEnemies,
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

function story(): AuthoredLevel {
    const result = gardens();
    result.length = 150;
    result.gates = [];
    result.enemies = result.enemies.filter((foe) => foe.x < 142);
    result.pickups = result.pickups.filter((pickup) => pickup.kind !== 'memory');
    result.pickups.push(
        { id: 'story-a', x: 18, y: 1.1, kind: 'memory' },
        { id: 'story-b', x: 82, y: 1.8, kind: 'memory' },
        { id: 'story-c', x: 144, y: 1.15, kind: 'memory' }
    );
    result.events = [
        { x: 0, text: 'I · Le silence', hint: 'Les îles avaient oublié leur chanson.' },
        { x: 53, text: 'II · La rencontre', hint: 'Une note attendait dans un roseau de cuivre.' },
        { x: 111, text: 'III · Le réveil', hint: 'Il a suffi de répondre. Le phare vous attend.' },
    ];
    return result;
}

export function infiniteChunk(
    index: number,
    seed = 20261002
): { platforms: Platform[]; pickups: Pickup[]; enemies: FoeSpec[]; hazards: Hazard[]; tier: number } {
    const tier = Math.min(2, Math.floor(index / 8));
    const hash = ((seed >>> 0) ^ Math.imul(index + 1, 2654435761)) >>> 0;
    const x = index * 40;
    const gap = 2.4 + (hash % 5) * 0.15 + tier * 0.1;
    // Dérive vallonnée façon DK : chaque tronçon monte ou descend d'une marche, jamais plat.
    // Marches de 0,25 m (exactes en binaire, sans erreur d'arrondi) et marchables.
    const y0 = (hash % 3) * 0.25;
    const y1 = Math.max(0, y0 + (((hash >>> 3) % 3) - 1) * 0.25);
    const platforms = [ground(`i${index}-a`, x, 25, y0), ground(`i${index}-b`, x + 25 + gap, 15 - gap, y1)];
    const pickups: Pickup[] = [];
    arc(pickups, `i${index}-notes`, x + 23, Math.min(y0, y1) + 1.0, 8, 0.6, 1.7);
    // The first phrases stay plain; from the second tier on, armour, snipers and fliers join in.
    const roll = (hash >>> 8) % 6;
    const kind =
        tier === 0 || roll < 2
            ? 'ronceur'
            : roll === 2
              ? 'carapace'
              : roll === 3
                ? 'tireur'
                : tier > 1
                  ? 'luciole'
                  : 'ronceur';
    const foeY = kind === 'luciole' ? y0 + 0.9 : y0;
    return {
        platforms,
        pickups,
        enemies: [enemy(`i${index}-r`, x + 12, foeY, kind, kind === 'luciole' ? { bob: 0.4 } : {})],
        hazards: tier > 0 ? [{ id: `i${index}-h`, x: x + 34, y: y1, w: 1.2, h: 0.55 }] : [],
        tier,
    };
}

export function courseLevel(id: string, seed = 20261002): CourseLevel {
    if (isScore(id)) return scoreLevel(id);
    const experience = getExperience(id);
    const authored =
        experience.id === 'marees'
            ? tides()
            : experience.id === 'orage'
              ? storm()
              : experience.id === 'histoire'
                ? story()
                : gardens();
    const level: CourseLevel = {
        ...authored,
        id: experience.id,
        title: experience.title,
        theme: experience.theme,
        kind: experience.kind,
        bpm: experience.bpm,
        spawn: { x: 2, y: 0 },
        portals: [],
        springs: authored.springs ?? [],
        updrafts: authored.updrafts ?? [],
        seed: seed >>> 0 || 1,
        revision: 0,
    };
    if (experience.id === 'jardins') level.medals = JARDINS_MEDALS;
    if (id === 'infini') {
        Object.assign(level, {
            length: Infinity,
            platforms: [],
            pickups: [],
            enemies: [],
            hazards: [],
            checkpoints: [],
            events: [
                {
                    x: 0,
                    text: 'La dérive n’a pas de fin.',
                    hint: 'Les phrases changent, les réceptions restent honnêtes.',
                },
            ],
            firstChunk: 0,
            lastChunk: -1,
        });
        appendInfinite(level, 0, 4);
    }
    return level;
}

export function appendInfinite(level: Level, from: number, to: number) {
    for (let index = from; index <= to; index++) {
        const chunk = infiniteChunk(index, level.seed);
        level.platforms.push(...chunk.platforms);
        level.pickups.push(...chunk.pickups);
        level.enemies.push(...chunk.enemies);
        level.hazards.push(...chunk.hazards);
        level.lastChunk = index;
    }
    level.revision++;
}

export function platformTop(platform: { y: number; h: number; motion?: Platform['motion'] }, time = 0) {
    const motion = platform.motion;
    return (
        platform.y +
        platform.h +
        (motion ? Math.sin((time / motion.period) * Math.PI * 2 + motion.phase) * motion.amplitude : 0)
    );
}
