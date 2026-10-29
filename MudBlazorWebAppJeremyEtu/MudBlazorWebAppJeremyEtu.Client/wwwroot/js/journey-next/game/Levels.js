import { EXPERIENCES, getExperience } from '../Catalog.js';
import { isScore, scoreLevel } from './Score.js';

// Authored, original layouts. XY collision surfaces are also the source of the
// visible terrain: no decorative island can pretend to be a different collider.
const ground = (id, x, width, y = 0, extra = {}) => ({ id, x, y: y - 8, w: width, h: 8, kind: 'ground', ...extra });
const plank = (id, x, top, width, extra = {}) => ({ id, x, y: top - 0.6, w: width, h: 0.6, kind: 'plank', ...extra });
const ledge = (id, x, y, width, extra = {}) => ({ id, x, y: y - 0.38, w: width, h: 0.38, kind: 'ledge', oneWay: true, ...extra });
const PATROL = { ronceur: 0.85, carapace: 0.7, tireur: 0, luciole: 2.2, gardien: 0 };
const enemy = (id, x, y, kind = 'ronceur', extra = {}) => ({ id, x, y, kind, patrol: PATROL[kind] ?? 0, ...extra });
// Donkey Kong / Rayman lesson: never a long flat. Long grounds are split into
// walkable hillocks (0.35 m steps, auto-stepped by collideX) with inner gaps so the
// route constantly rises, dips, jumps and climbs instead of running flat.
function rolling(prefix, x, y, totalW, profile = [0, 0.35, 0], extra = {}) {
    const out = [];
    const w = totalW / profile.length;
    for (let index = 0; index < profile.length; index++) out.push(ground(`${prefix}-${index}`, x + index * w, w, y + profile[index], extra));
    return out;
}

function splitLong(prefix, x, y, totalW, gap = 2.8, extra = {}) {
    // A very long flat becomes two hillocks with a real jump between them (DK phrasing).
    const leftW = Math.floor((totalW - gap) / 2);
    const rightW = totalW - gap - leftW;
    return [...rolling(`${prefix}-L`, x, y, leftW, [0, 0.35, 0], extra), ...rolling(`${prefix}-R`, x + leftW + gap, y, rightW, [0, 0.35, 0], extra)];
}

function topAt(platforms, x) {
    // Snap only onto real ground: roofs (planks) and ledges above must never
    // attract a grounded enemy, a hazard or a checkpoint.
    let top = -Infinity;
    for (const item of platforms) {
        if (item.kind !== 'ground' || item.broken) continue;
        if (x >= item.x && x <= item.x + item.w) top = Math.max(top, platformTop({ ...item, motion: null }, 0));
    }
    return top;
}

function snapToGround(platforms, x, fallback, lift = 0) {
    const top = topAt(platforms, x);
    return (top > -Infinity ? top : fallback) + lift;
}

// The gallery hangs the three authored paintings. The other experiences (endless,
// story, rhythm scores) stay playable through direct URLs for tests, but the gallery
// is three paintings: walk in, jump in.
const HUB_WORKS = Object.freeze(
    ['jardins', 'marees', 'orage'].map(id => {
        const experience = EXPERIENCES.find(item => item.id === id) ?? EXPERIENCES[0];
        return {
            id: experience.id, title: experience.title, short: experience.short, tag: experience.tag,
            theme: experience.theme, bpm: experience.bpm, art: experience, label: `${experience.bpm} BPM · musical`
        };
    })
);

export function hubLevel(returnX = 3) {
    const length = HUB_WORKS.length * 14 + 12;
    return {
        id: 'hub', title: 'La galerie des voix', theme: 'galerie', kind: 'hub', length,
        spawn: { x: Math.max(1, Math.min(length - 8, returnX)), y: 0 },
        platforms: [ground('gallery-floor', -12, length + 16)], enemies: [], hazards: [], pickups: [], checkpoints: [], events: [], springs: [], updrafts: [],
        // Enter only after a deliberate jump, never a ground walk or respawn.
        portals: HUB_WORKS.map((work, index) => ({ ...work, x: 10 + index * 14, y: 1.1, w: 4.5, h: 4.65 })), revision: 0
    };
}

function arc(pickups, prefix, x, y, count = 7, spacing = 0.58, lift = 1.3) {
    for (let index = 0; index < count; index++) pickups.push({ id: `${prefix}-${index}`, x: x + index * spacing, y: y + Math.sin(index / Math.max(1, count - 1) * Math.PI) * lift, kind: 'shard' });
}

function gardens() {
    // Level design DK/Rayman : la ROUTE elle-même monte et descend (plateaux 0 → 1,4 m,
    // mur à grimper, descentes en plané), jamais de plat. Les collines marchables (0,35 m)
    // ajoutent le micro-relief ; les set-pieces (ressort, courant, canon, tunnel, vide)
    // ponctuent chaque acte. Ennemis et pièges sont recollés au sol.
    const platforms = [...rolling('g0', -8, 0, 30), ...rolling('g1', 25, 1.0, 22, [0, 0.35, 0.35, 0]), ...rolling('g2', 50, 0.3, 23), ...rolling('g3', 77, 1.3, 28, [0, 0.35, 0, 0.35]), ...rolling('g4', 108, 0.5, 28, [0, 0.35, 0, 0.35]), ...splitLong('g5', 139, 1.5, 37)];
    platforms.push(ledge('fern-step', 12, 1.8, 5), ledge('root-secret', 19, 3.45, 5), ledge('upper-grove', 27, 4.6, 9), ledge('sky-perch', 33, 8.6, 6), ledge('return-branch', 39, 3.3, 6), ledge('draft-perch', 60.5, 7.4, 7), ledge('canopy-step', 84, 2.6, 5), ledge('canopy', 92, 4.4, 7));
    // Balcons bas façon DK : des rebords à 1,6-2,4 m qui invitent au saut sans obliger,
    // avec leurs éclats. Le chemin critique reste en bas, la verticalité est partout.
    platforms.push(ledge('fern-hop', 5, 1.6, 4), ledge('grove-hop', 45, 2.0, 4), ledge('valley-hop', 115, 1.8, 5), ledge('deep-hop', 190, 1.9, 5), ledge('canyon-hop', 370, 1.9, 5), ledge('last-hop', 445, 1.9, 5));
    // Second half: the deep grove. Same vocabulary (carapaces, a sniper, a flier, a second updraft),
    // arranged in longer phrases with a high shard road above the main line.
    platforms.push(...rolling('g6', 179, 0.5, 28, [0, 0.35, 0, 0.35]), ...rolling('g7', 210, 1.4, 28, [0, 0.35, 0, 0.35]), ...rolling('g8', 241, 0.7, 38, [0, 0.35, 0.7, 0.35]));
    platforms.push(ledge('moss-bridge', 183, 2.6, 8), ledge('high-fern', 194, 4.0, 8), ledge('grove-perch', 244, 7.4, 7), ledge('deep-canopy', 262, 3.2, 8));
    // Third act: the high canopy. A second marked root to run up, a springboard ledge with its
    // own perch, a sniper and a final armoured pair. Carapaces always stand at least 8 m before a gap.
    platforms.push(...rolling('g9', 282, 1.2, 28, [0, 0.35, 0, 0.35]), ground('g10', 313, 19, 4.6, { runnable: true, face: 4 }), ...rolling('g11', 335, 1.0, 28, [0, 0.35, 0, 0.35]), ...rolling('g12', 366, 0.8, 38, [0, 0.35, 0.7, 0.35]));
    platforms.push(ledge('moss-springboard', 296, 2.4, 5), ledge('peak-perch', 296, 7.6, 6), ledge('high-road-2', 360, 3.4, 9), ledge('cannon-perch', 349, 4.0, 6));
    const pickups = [];
    arc(pickups, 'intro', 5, 0.95, 6, 0.65, 0.35);
    for (const [index, x, y] of [[0, 20, 1.3], [1, 45, 2.1], [2, 71, 1.5], [3, 103, 2.6], [4, 134, 1.6]]) arc(pickups, `gap-${index}`, x, y, 8, 0.61, 1.7);
    arc(pickups, 'canopy-notes', 28, 5.45, 9, 0.7, 0.45);
    arc(pickups, 'perch-notes', 61.6, 8.4, 6, 0.7, 0.5);
    for (const [index, x, y] of [[5, 174, 2.3], [6, 205, 1.6], [7, 236, 2.8]]) arc(pickups, `gap-${index}`, x, y, 8, 0.61, 1.7);
    arc(pickups, 'high-road', 184, 5.0, 9, 0.7, 0.45);
    arc(pickups, 'grove-lift', 245.5, 8.4, 6, 0.7, 0.5);
    arc(pickups, 'deep-notes', 263, 4.2, 8, 0.7, 0.5);
    for (const [index, x, y] of [[8, 277, 2.0], [9, 308, 5.0], [10, 361, 1.8]]) arc(pickups, `gap-${index}`, x, y, 8, 0.61, 1.7);
    arc(pickups, 'peak-cache', 296.5, 8.6, 10, 0.7, 0.5);
    arc(pickups, 'high-road-2-notes', 361, 4.4, 9, 0.7, 0.45);
    arc(pickups, 'cannon-cache', 349.5, 5.0, 10, 0.55, 0.4);
    // Finale: a low root tunnel where jumping is capped, so the still Carapace inside only falls
    // to a charged heavy punch — then the great void, an 8 m glide with its shard line to follow.
    // Flat duelling floor under the root (DK arena rule), rolling hills everywhere else.
    platforms.push(...rolling('g13a', 407, 0.4, 5), ground('g13-arena', 412, 16, 0.4), ...rolling('g13b', 428, 0.4, 7), ...rolling('g14', 442, 0.4, 40, [0, 0.35, 0.7, 0.35]));
    // The roof floats above head height (no wall to run into) but caps jumps, so the Carapace below only falls to a heavy punch.
    platforms.push(plank('root-roof', 414, 3.2, 12));
    arc(pickups, 'gap-11', 402, 1.2, 8, 0.61, 1.7);
    arc(pickups, 'gap-4-inner', 153.5, 2.9, 8, 0.61, 1.7);
    for (const [prefix, x, y] of [['hop-fern', 5.2, 2.4], ['hop-grove', 45.2, 2.8], ['hop-valley', 115.2, 2.6], ['hop-deep', 190.2, 2.7], ['hop-canyon', 370.2, 2.7], ['hop-last', 445.2, 2.7]]) arc(pickups, prefix, x, y, 4, 0.6, 0.5);
    arc(pickups, 'great-void', 433, 1.6, 10, 0.85, 2.2);
    arc(pickups, 'last-notes', 452, 1.4, 7, 0.62, 1.2);
    arc(pickups, 'finale', 470, 1.5, 9, 0.62, 1.1);
    pickups.push({ id: 'heart-grove', x: 212, y: 2.8, kind: 'heart' });
    for (const [letter, x, y] of [['S', 17, 1.2], ['I', 100, 3.0], ['L', 212, 2.8]]) pickups.push({ id: `letter-${letter.toLowerCase()}`, x, y, kind: 'letter', letter });
    // E on both roads (ground and cannon high road): every route spells SILE, like DK letters.
    pickups.push({ id: 'letter-e-low', x: 360, y: 2.2, kind: 'letter', letter: 'E' }, { id: 'letter-e-high', x: 364, y: 4.3, kind: 'letter', letter: 'E' });
    pickups.push({ id: 'secret-grove', x: 36, y: 9.8, kind: 'memory' }, { id: 'secret-canopy', x: 96, y: 5.5, kind: 'memory' }, { id: 'last-song', x: 157.2, y: 2.9, kind: 'memory' });
    // Snap everything standing on the rolling ground so nobody floats or sinks.
    const groundedKinds = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const enemies = [enemy('r0', 11, 0), enemy('r1', 35, 0.35), enemy('r2', 59, 0.7), enemy('r3', 89, 0.7), enemy('r4', 119, 0.3, 'carapace'), enemy('r5', 151, 0),
        enemy('r6', 186, 0.2), enemy('r7', 194, 0.2, 'carapace'), enemy('r8', 205, 1.2, 'luciole', { bob: 0.4 }), enemy('r9', 222, 0.6, 'tireur'), enemy('r10', 226, 0.6, 'carapace'), enemy('r11', 270, 0.2), enemy('wisp-j0', 100, 1.8, 'wisp', { patrol: 0 }),
        enemy('r12', 290, 0.4), enemy('cage-j0', 20, 0, 'cage', { patrol: 0 }), enemy('cage-j1', 306, 0.4, 'cage', { patrol: 0 }), enemy('r13', 299, 0.4, 'carapace'), enemy('r14', 348, 1.0, 'tireur'), enemy('r15', 357, 1.0, 'ronceur', { charger: true, patrol: 0 }), enemy('r16', 375, 2.6, 'luciole', { bob: 0.4 }), enemy('r17', 392, 0.4, 'carapace'), enemy('r18', 404, 0.4),
        enemy('r19', 414, 0.4), enemy('r20', 420, 0.4, 'carapace', { patrol: 0 }), enemy('r21', 452, 0.4),
        enemy('gate-c0', 232.9, 0.6, 'ronceur', { patrol: 0 }), enemy('gate-r0', 233.0, 0.6, 'ronceur', { patrol: 0 })].map(foe => {
        if (!groundedKinds.has(foe.kind)) return foe;
        return { ...foe, y: snapToGround(platforms, foe.x, foe.y) };
    });
    const hazards = [{ id: 'thorns0', x: 65, y: 0.7, w: 1.3, h: 0.55 }, { id: 'thorns1', x: 126, y: 0.3, w: 1.5, h: 0.55 }, { id: 'thorns3', x: 258, y: 0.2, w: 1.5, h: 0.55 }, { id: 'thorns4', x: 295, y: 0.4, w: 1.4, h: 0.55 }, { id: 'thorns5', x: 383, y: 0.4, w: 1.5, h: 0.55 }, { id: 'thorns6', x: 459, y: 0.4, w: 1.5, h: 0.55 }].map(item => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const checkpoints = [{ x: 5, y: 0 }, { x: 53, y: 0.7 }, { x: 111, y: 0.3 }, { x: 182, y: 0.2 }, { x: 228, y: 0.6 }, { x: 243, y: 0.2 }, { x: 285, y: 0.4 }, { x: 338, y: 1.0 }, { x: 369, y: 0.4 }, { x: 410, y: 0.4 }, { x: 445, y: 0.4 }].map(item => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const cannonY = snapToGround(platforms, 340, 1.0);
    const cannon2Y = snapToGround(platforms, 355, 1.0);
    return {
        platforms, pickups, enemies,
        // A spring on the upper grove throws the player to the sky perch; a column of rising air carries a held leaf-veil to the second perch.
        // Two reed cannons in a row (DK blast barrels): the first reaches the perch, the second carries on to the high road.
        springs: [{ id: 'grove-spring', x: 29, y: 4.6, w: 1.6, power: 19 }, { id: 'peak-spring', x: 298, y: 2.4, w: 1.6, power: 19 }, { id: 'cannon-grove', x: 340, y: cannonY, w: 1.2, power: 19, angle: 35 }, { id: 'cannon-high', x: 355, y: cannon2Y, w: 1.2, power: 19, angle: 35 }], updrafts: [{ id: 'canopy-draft', x: 57, y: 0.7, w: 3, h: 7, lift: 34, cap: 5.5 }, { id: 'grove-draft', x: 244, y: 0.2, w: 3, h: 7.2, lift: 34, cap: 5.5 }],
        hazards,
        checkpoints,
        gates: [{ id: 'gate-grove', x: 232, y: 0.6, w: 0.6, h: 6, foes: ['gate-c0', 'gate-r0'] }], length: 478,
        events: [{ x: 0, text: 'La forêt reprend sa voix.', hint: 'Courez, frappez les Ronceurs et suivez les éclats.' }, { x: 12, text: 'Une clochette dans les fougères…', hint: 'La voie haute cache un souvenir.' }, { x: 77, text: 'Une phrase, une respiration.', hint: 'Maintenez le saut pour déployer le voile de feuilles.' },
            { x: 178, text: 'Le fourré s’épaissit.', hint: 'Les Carapaces se gardent : sautez par-dessus ou chargez votre frappe.' }, { x: 228, text: 'Un mur de ronces.', hint: 'Terrassez ses deux gardiens pour passer.' }, { x: 240, text: 'Un second souffle.', hint: 'Planez dans la colonne d’air pour atteindre le perchoir.' },
            { x: 280, text: 'La canopée haute.', hint: 'Une seconde racine chante : courez contre elle pour grimper.' }, { x: 364, text: 'Dernière ligne droite.', hint: 'Le phare n’est plus loin. Gardez votre souffle.' },
            { x: 406, text: 'Sous la vieille racine.', hint: 'Pas de place pour sauter : maintenez la frappe pour charger le coup lourd.' }, { x: 433, text: 'Le grand vide.', hint: 'Sautez et planez jusqu’au bout en suivant les éclats.' }, { x: 468, text: 'Le phare vous attend !', hint: 'Traversez l’arche.' }]
    };
}

function tides() {
    // Marées : la houle en terrain — plateaux qui montent et descendent (0 → 1,6 m),
    // deuxième pont friable sous le feu d'un Tireur, canon du ressac par-dessus le récif.
    const crumble = { delay: 0.55, regrow: 3.2 };
    const platforms = [...rolling('t0', -8, 0, 29), ...rolling('t1', 24, 0.7, 20), ...rolling('t2', 47, 1.5, 21), plank('plank-a', 68.4, 1, 2.2, { crumble }), plank('plank-b', 71.1, 1, 2.2, { crumble }), plank('plank-c', 73.8, 1, 2.2, { crumble }), ...rolling('t3', 77, 0.6, 18), ...rolling('t4', 98, 0.2, 27, [0, 0.35, 0, 0.35]), ...rolling('t5', 128, 1.0, 32, [0, 0.35, 0, 0.35])];
    platforms.push(ledge('bell-step', 13, 1.9, 4), ledge('bell-bridge', 20, 3.2, 10), ledge('wheel-deck', 54, 3.1, 8), ledge('tide-lift', 82, 2.8, 4, { motion: { amplitude: 0.6, period: 4, phase: 0 } }), ledge('loft', 107, 2.2, 7));
    platforms.push(ledge('spray-hop', 6, 1.6, 4), ledge('dock-hop', 102, 1.7, 5), ledge('reef-hop', 134, 1.9, 5), ledge('far-hop', 234, 2.1, 5), ledge('surge-hop', 330, 1.9, 5));
    // Second half: the copper current. A second sniper, a second crumbling bridge, an armoured
    // pair and a flier over the far pontoons. Carapaces always stand at least 8 m before a gap
    // so their jump lands on solid ground.
    platforms.push(...rolling('t6', 163, 1.6, 28, [0, 0.35, 0, 0.35]), plank('plank-d', 191.4, 1, 2.2, { crumble }), plank('plank-e', 194.1, 1, 2.2, { crumble }), plank('plank-f', 196.8, 1, 2.2, { crumble }), ...rolling('t7', 199, 0.7, 28, [0, 0.35, 0, 0.35]), ...rolling('t8', 230, 1.3, 28, [0, 0.35, 0, 0.35]));
    platforms.push(ledge('tide-lift-2', 206, 3.0, 6, { motion: { amplitude: 0.6, period: 4, phase: 1.5 } }), ledge('far-loft', 240, 3.0, 6));
    // Third act: the low tide. A copper pipe to crawl under (jumps capped, armour answered
    // with a charged punch), then the great surge, a 7 m glide over open water.
    // The duelling floor under the pipe stays flat: no step to trip a jump (DK arena rule).
    // Raised to 0.9 so the route keeps its swell; the pipe floats higher too.
    platforms.push(...rolling('t9', 261, 0.9, 28, [0, 0.35, 0, 0.35]), ground('t10-arena', 292, 16, 0.9), ...rolling('t10b', 308, 0.6, 12), ...rolling('t11', 327, 0.5, 25, [0, 0.35, 0, 0.35], { slick: true }), ground('t11b', 362, 10, 0.5));
    // Escape sprint: five planks that never grow back. Fall, and the checkpoint restores them.
    for (const [key, x] of [['g', 352], ['h', 354], ['i', 356], ['j', 358], ['k', 360]]) platforms.push(plank(`esc-${key}`, x, 0.4, 2, { crumble: { delay: 0.55 } }));
    platforms.push(plank('pipe-roof', 296, 3.5, 12));
    const pickups = [];
    for (const [index, x, y] of [[0, 19, 1], [1, 42, 1.8], [2, 66, 2.4], [3, 93, 1.5], [4, 123, 1.2]]) arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    for (const [index, x, y] of [[5, 158, 1.8], [6, 189, 2.4], [7, 225, 1.6]]) arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    arc(pickups, 'lift-notes', 206, 4.0, 7, 0.7, 0.5);
    for (const [index, x, y] of [[8, 256, 2.2], [9, 287, 1.8]]) arc(pickups, `tide-${index}`, x, y, 8, 0.62, 1.5);
    arc(pickups, 'surge-blast', 248, 2.6, 6, 0.7, 1.6);
    arc(pickups, 'great-surge', 318, 1.6, 10, 0.85, 2.2);
    pickups.push({ id: 'heart-tide', x: 206, y: 1.6, kind: 'heart' });
    for (const [letter, x, y] of [['S', 26, 1.5], ['I', 100, 1.7], ['L', 210, 1.6], ['E', 340, 1.6]]) pickups.push({ id: `tide-letter-${letter.toLowerCase()}`, x, y, kind: 'letter', letter });
    pickups.push({ id: 'copper-memory', x: 25, y: 4.35, kind: 'memory' }, { id: 'wheel-memory', x: 58, y: 4.2, kind: 'memory' }, { id: 'loft-memory', x: 110, y: 3.4, kind: 'memory' });
    for (const [prefix, x, y] of [['hop-spray', 6.2, 2.4], ['hop-dock', 102.2, 2.5], ['hop-reef', 134.2, 2.7], ['hop-far', 234.2, 2.9], ['hop-surge', 330.2, 2.7]]) arc(pickups, prefix, x, y, 4, 0.6, 0.5);
    const tideGrounded = new Set(['ronceur', 'carapace', 'tireur', 'cage']);
    const tideEnemies = [enemy('t-r0', 10, 0), enemy('t-r1', 40, 0.5, 'tireur'), enemy('t-r2', 57, 1), enemy('t-r3', 88, 0.5), enemy('t-r4', 113, 0),
        enemy('t-r5', 188, 0.8, 'tireur'), enemy('t-r6', 182, 0.8, 'carapace'), enemy('t-r7', 208, 0.4, 'ronceur', { charger: true, patrol: 0 }), enemy('t-r8', 215, 2.6, 'luciole', { bob: 0.4 }), enemy('t-r9', 236, 0.8), enemy('wisp-t0', 60, 2.0, 'wisp', { patrol: 0 }), enemy('t-r10', 244, 0.8, 'carapace'),
        enemy('t-r11', 272, 0.6), enemy('t-r12', 282, 0.6, 'carapace'), enemy('t-r13', 299, 0.6, 'carapace', { patrol: 0 }), enemy('t-r14', 309, 0.6), enemy('t-r15', 334, 0.4, 'tireur'), enemy('t-r16', 344, 0.4), enemy('cage-t0', 120, 0.5, 'cage', { patrol: 0 }), enemy('cage-t1', 340, 0.4, 'cage', { patrol: 0 }),
        enemy('gate-c1', 316.9, 0.6, 'ronceur', { patrol: 0 }), enemy('gate-r1', 317.0, 0.6, 'ronceur', { patrol: 0 })].map(foe => tideGrounded.has(foe.kind) ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe);
    const tideHazards = [{ id: 'copper-thorns', x: 136, y: 0.4, w: 1.6, h: 0.55 }, { id: 'forge-jet-0', x: 146, y: 0.4, w: 1.2, h: 1.0, jet: { on: 1.0, off: 1.6, phase: 0 } }, { id: 'forge-jet-1', x: 266, y: 0.6, w: 1.2, h: 1.0, jet: { on: 1.2, off: 1.4, phase: 0.7 } }, { id: 'brass-thorns', x: 220, y: 0.4, w: 1.4, h: 0.55 }, { id: 'reef-thorns', x: 250, y: 0.8, w: 1.5, h: 0.55 },
        { id: 'low-thorns', x: 274, y: 0.6, w: 1.4, h: 0.55 }, { id: 'surge-thorns', x: 349, y: 0.4, w: 1.5, h: 0.55 }].map(item => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const tideCheckpoints = [{ x: 3, y: 0 }, { x: 50, y: 1 }, { x: 101, y: 0 }, { x: 166, y: 0.8 }, { x: 202, y: 0.4 }, { x: 264, y: 0.6 }, { x: 295, y: 0.6 }, { x: 312, y: 0.6 }, { x: 330, y: 0.4 }, { x: 350, y: 0.4 }].map(item => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    // Copper surge cannon (DK barrel): blasts over the reef thorns onto the far pontoon.
    const surgeY = snapToGround(platforms, 247, 1.3);
    return { platforms, pickups, length: 370, enemies: tideEnemies,
        springs: [{ id: 'surge-cannon', x: 247, y: surgeY, w: 1.2, power: 19, angle: 30 }],
        hazards: tideHazards,
        checkpoints: tideCheckpoints,
        gates: [{ id: 'gate-tide', x: 316, y: 0.6, w: 0.6, h: 6, foes: ['gate-c1', 'gate-r1'] }],
        events: [{ x: 0, text: 'Les roues de cuivre chantent.', hint: 'Une nouvelle cadence, des pontons et des cloches.' }, { x: 74, text: 'La marée soulève les notes.', hint: 'La plateforme haute suit une pulsation lente.' },
            { x: 162, text: 'Le courant se resserre.', hint: 'Un second Tireur veille : avancez sous sa garde ou frappez ses graines.' }, { x: 190, text: 'Le pont ne vous attend pas.', hint: 'Courez sur les planches friables sans vous arrêter.' },
            { x: 258, text: 'Marée basse.', hint: 'Le récif est à découvert : épines, crabes et coquilles blindées.' }, { x: 292, text: 'Sous le tuyau.', hint: 'Pas de place pour sauter : un coup lourd chargé perce la garde.' }, { x: 318, text: 'La grande houle.', hint: 'Sautez et planez par-dessus l’eau en suivant les éclats.' }, { x: 324, text: 'Le pont est verglacé.', hint: 'La marée a tout mouillé : gardez votre élan, ne vous arrêtez pas sur les planches.' }, { x: 352, text: 'Fuyez !', hint: 'Le pont s’effondre derrière vous : courez jusqu’à l’arche.' }] };
}

function storm() {
    // Orage : la houle du ciel — plateaux qui montent (0 → 1,8 m), deux falaises à grimper,
    // chute verglacée puis gouffre à planer, arène du Gardien sur sol plat.
    // s3 is a raised terrace: its marked face must be run up, a four-metre rise no jump can clear.
    const platforms = [...rolling('s0', -8, 0, 26), ...rolling('s1', 21, 0.8, 16), ...rolling('s2', 40, 1.8, 18), ground('s3', 58, 19, 5.2, { runnable: true, face: 4 }), ...rolling('s4', 80, 1.5, 22), ...rolling('s5', 105, 0.7, 28, [0, 0.35, 0, 0.35]), ...rolling('s6', 136, 0.4, 24, [0, 0.35, 0, 0.35])];
    platforms.push(ledge('star-step', 7, 1.8, 4), ledge('star-arch', 14, 3.3, 8), ledge('sky-return', 28, 2.3, 5), ledge('glass-step', 85, 3, 5), ledge('glass-high', 94, 4.7, 6));
    platforms.push(ledge('star-hop', 4, 1.6, 4), ledge('dune-hop', 110, 1.7, 5), ledge('ridge-hop', 168, 2.0, 5), ledge('vale-hop', 252, 2.2, 5));
    // Second half: the far constellation. A second marked wall, a luciole valley and the
    // Gardien's arena at the very end. Carapaces always stand at least 8 m before a gap.
    platforms.push(...rolling('s7', 163, 1.2, 28, [0, 0.35, 0, 0.35]), ...rolling('s8', 194, 1.8, 28, [0, 0.35, 0, 0.35]), ground('s9', 225, 19, 5.2, { runnable: true, face: 4 }), ...rolling('s10', 247, 2.2, 15, [0, 0.35, 0], { slick: true }), ground('s10b', 268, 7, 1.1, { slick: true }), ground('s11-arena', 278, 14, 0.4), ...rolling('s11b', 292, 0.4, 8), ground('s11-boss', 300, 26, 0.4), ...rolling('s11c', 326, 0.4, 14));
    platforms.push(ledge('far-glass', 198, 3.4, 7), ledge('far-high', 207, 5.0, 6), ledge('vale-glass', 250, 3.2, 8));
    // A low glass roof before the arena: jumps capped, the still Carapace inside only falls to a heavy punch.
    platforms.push(plank('glass-roof', 279, 3.2, 11));
    const pickups = [];
    for (const [index, x, y] of [[0, 16, 1], [1, 35, 1.8], [2, 53, 2.6], [3, 70, 5.9], [4, 100, 2.4], [5, 131, 1.6]]) arc(pickups, `star-${index}`, x, y, 8, 0.62, 1.65);
    for (const [index, x, y] of [[6, 158, 1.6], [7, 189, 2.0], [8, 220, 5.9], [9, 250, 3.0], [10, 273, 2.0]]) arc(pickups, `star-${index}`, x, y, 8, 0.62, 1.65);
    arc(pickups, 'far-notes', 199, 4.4, 8, 0.7, 0.5);
    arc(pickups, 'chasm-notes', 260, 2.8, 7, 0.7, 1.8);
    pickups.push({ id: 'heart-storm', x: 235, y: 6.1, kind: 'heart' });
    for (const [letter, x, y] of [['S', 24, 1.6], ['I', 130, 1.4], ['L', 200, 2.2], ['E', 320, 1.4]]) pickups.push({ id: `storm-letter-${letter.toLowerCase()}`, x, y, kind: 'letter', letter });
    pickups.push({ id: 'star-memory', x: 18, y: 4.4, kind: 'memory' }, { id: 'glass-memory', x: 97, y: 5.8, kind: 'memory' }, { id: 'storm-memory', x: 145, y: 1.15, kind: 'memory' });
    for (const [prefix, x, y] of [['hop-star', 4.2, 2.4], ['hop-dune', 110.2, 2.5], ['hop-ridge', 168.2, 2.8], ['hop-vale', 252.2, 3.0]]) arc(pickups, prefix, x, y, 4, 0.6, 0.5);
    const stormGrounded = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const stormEnemies = [enemy('s-r0', 10, 0), enemy('s-r1', 29, 0.6), enemy('s-r2', 47, 1.2), enemy('s-r3', 68, 5.2), enemy('s-r4', 91, 2.0, 'luciole', { bob: 0.4 }), enemy('s-r5', 117, 1.3, 'luciole', { bob: 0.4, haunt: true }),
        enemy('s-r6', 170, 0.8, 'luciole', { bob: 0.4 }), enemy('s-r7', 183, 0.8, 'carapace'), enemy('s-r8', 205, 1.2, 'tireur'), enemy('s-haunt', 208, 1.5, 'luciole', { bob: 0.4, haunt: true }), enemy('s-r9', 214, 1.2, 'ronceur', { charger: true, patrol: 0 }), enemy('s-r10', 255, 2.0, 'luciole', { bob: 0.4 }), enemy('s-r11', 272, 2.0, 'luciole', { bob: 0.4 }), enemy('s-r12', 285, 0.4, 'carapace', { patrol: 0 }), enemy('wisp-s0', 150, 1.6, 'wisp', { patrol: 0 }), enemy('cage-s0', 250, 1.1, 'cage', { patrol: 0 }),
        enemy('s-boss', 312, 0.4, 'gardien', { arena: { from: 301, to: 324 } })].map(foe => stormGrounded.has(foe.kind) ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe);
    const stormHazards = [{ id: 'glass-thorns', x: 124, y: 0.4, w: 1.5, h: 0.55 }, { id: 'far-thorns', x: 293, y: 0.4, w: 1.5, h: 0.55 }].map(item => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const stormCheckpoints = [{ x: 3, y: 0 }, { x: 61, y: 5.2 }, { x: 108, y: 0.4 }, { x: 138, y: 0.4 }, { x: 197, y: 1.2 }, { x: 250, y: 1.1 }, { x: 281, y: 0.4 }].map(item => {
        if (item.x === 61) return item;
        return { ...item, y: snapToGround(platforms, item.x, item.y) };
    });
    return { platforms, pickups, length: 336, enemies: stormEnemies, gateX: 329,
        hazards: stormHazards,
        checkpoints: stormCheckpoints,
        events: [{ x: 0, text: 'Une constellation sous les pas.', hint: 'Sauts précis, frappes courtes, réceptions éclairées.' }, { x: 46, text: 'La paroi chante.', hint: 'Courez contre la paroi aux repères lumineux pour l’escalader.' }, { x: 80, text: 'Une lumière au-dessus de la voie.', hint: 'La voie haute est facultative, mais elle raconte une autre histoire.' },
            { x: 160, text: 'La nuit s’épaissit.', hint: 'Un second Tireur et des Lucioles gardent la voie lointaine.' }, { x: 222, text: 'La paroi chante encore.', hint: 'Même geste, plus haut : courez, grimpez, enjambez.' }, { x: 244, text: 'Verglas.', hint: 'La glace ne pardonne pas l’hésitation : gardez votre vitesse.' }, { x: 294, text: 'Le Gardien-racine veille l’arche.', hint: 'Sautez par-dessus ses ondes, frappez-le quand il vacille.' }] };
}

function story() {
    const result = gardens();
    result.length = 150;
    result.enemies = result.enemies.filter(foe => foe.x < 142);
    result.pickups = result.pickups.filter(pickup => pickup.kind !== 'memory');
    result.pickups.push({ id: 'story-a', x: 18, y: 1.1, kind: 'memory' }, { id: 'story-b', x: 82, y: 1.8, kind: 'memory' }, { id: 'story-c', x: 144, y: 1.15, kind: 'memory' });
    result.events = [{ x: 0, text: 'I · Le silence', hint: 'Les îles avaient oublié leur chanson.' }, { x: 53, text: 'II · La rencontre', hint: 'Une note attendait dans un roseau de cuivre.' }, { x: 111, text: 'III · Le réveil', hint: 'Il a suffi de répondre. Le phare vous attend.' }];
    return result;
}

export function infiniteChunk(index, seed = 20261002) {
    const tier = Math.min(2, Math.floor(index / 8));
    const hash = ((seed >>> 0) ^ Math.imul(index + 1, 2654435761)) >>> 0;
    const x = index * 40;
    const gap = 2.4 + (hash % 5) * 0.15 + tier * 0.1;
    // Dérive vallonnée façon DK : chaque tronçon monte ou descend d'une marche, jamais plat.
    // Marches de 0,25 m (exactes en binaire, sans erreur d'arrondi) et marchables.
    const y0 = (hash % 3) * 0.25;
    const y1 = Math.max(0, y0 + (((hash >>> 3) % 3) - 1) * 0.25);
    const platforms = [ground(`i${index}-a`, x, 25, y0), ground(`i${index}-b`, x + 25 + gap, 15 - gap, y1)];
    const pickups = [];
    arc(pickups, `i${index}-notes`, x + 23, Math.min(y0, y1) + 1.0, 8, 0.6, 1.7);
    // The first phrases stay plain; from the second tier on, armour, snipers and fliers join in.
    const roll = (hash >>> 8) % 6;
    const kind = tier === 0 || roll < 2 ? 'ronceur' : roll === 2 ? 'carapace' : roll === 3 ? 'tireur' : tier > 1 ? 'luciole' : 'ronceur';
    const foeY = kind === 'luciole' ? y0 + 0.9 : y0;
    return { platforms, pickups, enemies: [enemy(`i${index}-r`, x + 12, foeY, kind, kind === 'luciole' ? { bob: 0.4 } : {})], hazards: tier > 0 ? [{ id: `i${index}-h`, x: x + 34, y: y1, w: 1.2, h: 0.55 }] : [], tier };
}

export function courseLevel(id, seed = 20261002) {
    if (isScore(id)) return scoreLevel(id);
    const experience = getExperience(id);
    const authored = experience.id === 'marees' ? tides() : experience.id === 'orage' ? storm() : experience.id === 'histoire' ? story() : gardens();
    const level = { ...authored, id: experience.id, title: experience.title, theme: experience.theme, kind: experience.kind, bpm: experience.bpm, spawn: { x: 2, y: 0 }, portals: [], springs: authored.springs ?? [], updrafts: authored.updrafts ?? [], seed: (seed >>> 0) || 1, revision: 0 };
    if (id === 'infini') {
        Object.assign(level, { length: Infinity, platforms: [], pickups: [], enemies: [], hazards: [], checkpoints: [], events: [{ x: 0, text: 'La dérive n’a pas de fin.', hint: 'Les phrases changent, les réceptions restent honnêtes.' }], firstChunk: 0, lastChunk: -1 });
        appendInfinite(level, 0, 4);
    }
    return level;
}

export function appendInfinite(level, from, to) {
    for (let index = from; index <= to; index++) {
        const chunk = infiniteChunk(index, level.seed);
        for (const name of ['platforms', 'pickups', 'enemies', 'hazards']) level[name].push(...chunk[name]);
        level.lastChunk = index;
    }
    level.revision++;
}

export function platformTop(platform, time = 0) {
    const motion = platform.motion;
    return platform.y + platform.h + (motion ? Math.sin(time / motion.period * Math.PI * 2 + motion.phase) * motion.amplitude : 0);
}
