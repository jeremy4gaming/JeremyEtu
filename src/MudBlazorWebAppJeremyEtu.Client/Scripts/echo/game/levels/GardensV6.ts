import { ground, guide } from './Builders.ts';
import { createDraft } from './Draft.ts';
import type { Draft } from './Draft.ts';
import { arenaSteps, leafLifts, skyHop } from './SetPieces.ts';
import type { AuthoredLevel } from './Types.ts';

// Les jardins suspendus, version 7 (`?level=jardins6`) : l'élan végétal.
// Règles de composition, tirées de l'échec de la version précédente (vide, plate, nouveautés hors du chemin) :
//   1. Jamais plus de 6 m sans rien : chaque battement fait courir, sauter, rebondir, glisser ou se balancer.
//   2. Les verbes sont SUR le chemin : la racine se passe en glissant, la ravine en liane, le tronc à la main.
//   3. Rien n'est puni de mort avant la poursuite : un creux se remonte, une liane ratée mène à un fond sûr.
//   4. Chaque idée vient trois fois : seule, puis pressée, puis mêlée à une autre.
//   5. Les éclats dessinent le geste : arc d'un saut, creux d'un balancier, ligne d'une glissade.
//
//  Acte 1 · L'orée        courir, premier saut, rebondir de souche en souche, glisser sous la racine, fourche au ressort
//  Acte 2 · Les lianes    une liane, puis deux, puis trois ; le fond des ravines cache une cage et une porte
//  Acte 3 · Le tronc      paroi à courir, deux rétablissements à la main, sommet ; puis la grande glissade et l'envol
//  Acte 4 · La fuite      les ronces poursuivent : pentes, racine à glisser, planches qui cèdent
//  Acte 5 · L'arène       le Gardien-racine à trois phases, puis l'arche
const ROPE_UP = 8.6;
const ROPE_LENGTH = 6.6;
const ROPE_FIRST = 4.6;
const ROPE_NEXT = 8.5;
const PIT = 6;

// Une ravine à lianes : `count` lianes au-dessus d'un fond sûr, dont on ressort par un ressort.
function ropePit(d: Draft, count: number) {
    const edge = d.x;
    const width = ROPE_FIRST + (count - 1) * ROPE_NEXT + 6.4;
    for (let index = 0; index < count; index++) {
        const x = edge + ROPE_FIRST + index * ROPE_NEXT;
        d.rope(x, d.y + ROPE_UP, ROPE_LENGTH);
        // Les éclats dessinent le creux du balancier.
        d.arc(x - 3, d.y + 3.4, 7, 1, -1.5);
    }
    d.dip(width, PIT);
    d.spring(edge + width - 1.6, 21, d.y - PIT);
    return { edge, width, floor: d.y - PIT };
}

function actOree(d: Draft) {
    d.event('Les jardins suspendus.', 'Courez : les pentes rendent de la vitesse.', 0);
    d.flat(14).checkpoint(3);
    const start = d.x;
    d.slopeTo(9, -1.6).flat(3);
    d.arc(d.x - 0.4, d.y + 1.6, 5, 0.85, 1.3).pickup('letter', d.x + 1.5, d.y + 3.2, 'S');
    d.gap(3).flat(4).slopeTo(7, 0.6);
    d.trail(start, start + 11).trail(start + 16, d.x);
    d.foe('ronceur', d.x + 2.6).flat(5);

    // Les souches : trois piliers au-dessus d'un creux sans danger. Écraser un Ronceur relance vers le suivant.
    d.event('Les souches.', 'Tomber sur un Ronceur l’écrase et vous relance.', d.x - 2);
    const stumps = d.x;
    for (let index = 0; index < 3; index++) {
        const hop = stumps + index * 6.3;
        d.arc(hop - 0.2, d.y + 2, 4, 0.85, 1.1).dip(2.8, 3.4);
        if (index < 2) d.foe('ronceur', hop + 2.8 + 1.75, d.y, { patrol: 0 }).flat(3.5);
    }
    d.foe('cage', stumps + 1.4, d.y - 3.4, { patrol: 0 });
    d.flat(6)
        .pickup('heart', d.x - 2, d.y + 1.6)
        .checkpoint();

    // La racine : on prend de la vitesse dans la descente, on glisse dessous. Sauter par-dessus est permis.
    d.event('La racine.', 'Bas en pleine course : glissez sous la racine.', d.x);
    const descent = d.x;
    d.slopeTo(10, d.y - 3).trail(descent, descent + 10);
    const root = d.x + 3;
    d.root(root, 5);
    for (let index = 0; index < 5; index++) d.pickup('shard', root + 0.5 + index, d.y + 0.6);
    d.pickup('letter', root + 2.5, d.y + 3.4, 'I');
    d.flat(13).foe('cage', root + 7, d.y, { patrol: 0 });
    // Au-dessus de la sortie de la racine : trois fleurs-tremplins, un cœur au bout.
    skyHop(d, root + 12, d.y, 3, 'heart');

    // La fourche : le ressort mène aux rebords (souvenir), le sol passe entre épines et Ronceurs.
    d.spring(d.x + 1.6, 17);
    const fork = d.x;
    d.ledge(fork + 3.6, d.y + 4.6, 4)
        .ledge(fork + 9.6, d.y + 5.5, 4)
        .ledge(fork + 15.6, d.y + 4.6, 4);
    d.arc(fork + 1.8, d.y + 2.4, 5, 0.6, 2.4)
        .arc(fork + 4, d.y + 5.8, 4, 0.9, 0.5)
        .arc(fork + 10, d.y + 6.7, 4, 0.9, 0.5)
        .arc(fork + 16, d.y + 5.8, 4, 0.9, 0.5)
        .pickup('memory', fork + 11.6, d.y + 7.6);
    d.flat(22)
        .thorn(fork + 6)
        .foe('ronceur', fork + 10)
        .thorn(fork + 14)
        .foe('ronceur', fork + 18.5);
    d.checkpoint();
}

function actLianes(d: Draft) {
    d.event('Les lianes.', 'Sautez vers la liane, poussez dans le sens du balancier, relâchez le saut.', d.x - 2);
    d.camera({ from: d.x - 4, to: d.x + 100, zoom: 1.15 });
    d.flat(4);
    ropePit(d, 1);
    d.foe('ronceur', d.x + 4)
        .flat(8)
        .checkpoint();

    const two = ropePit(d, 2);
    d.foe('cage', two.edge + 6, two.floor, { patrol: 0 }).foe('luciole', two.edge + 9, d.y + 5.5, {
        patrol: 0,
        bob: 0.35,
    });
    d.pickup('letter', two.edge + ROPE_FIRST + 4.2, d.y + 4.6, 'L');
    d.foe('ronceur', d.x + 3)
        .foe('ronceur', d.x + 5.5)
        .flat(9)
        .checkpoint();

    const three = ropePit(d, 3);
    d.pickup('memory', three.edge + ROPE_FIRST + ROPE_NEXT * 1.5, d.y + 6.4);
    d.foe('semeur', three.edge + 12, three.floor);
    const door = { x: three.edge + 18, y: three.floor };
    d.flat(8)
        .pickup('heart', d.x - 3, d.y + 1.6)
        .checkpoint();
    return door;
}

function actTronc(d: Draft) {
    d.event('Le tronc creux.', 'Courez contre la paroi marquée. Un saut trop court se rattrape au bord.', d.x - 2);
    const foot = d.x;
    d.camera({ from: foot - 2, to: foot + 34, zoom: 1.3, lift: 2.5 });
    d.flat(5);
    // Paroi à courir, deux rétablissements à la main, seconde paroi : 20 m de montée.
    for (let index = 0; index < 4; index++) d.pickup('shard', d.x - 0.9, d.y + 1.5 + index * 1.5);
    d.wall(7, 6).foe('ronceur', d.x - 2.5);
    d.arc(d.x - 1.9, d.y + 2.2, 4, 0.45, 1.6)
        .step(3.6)
        .flat(5);
    d.ledge(d.x - 9.5, d.y + 2.6, 3).pickup('memory', d.x - 8, d.y + 4);
    d.arc(d.x - 1.9, d.y + 2.2, 4, 0.45, 1.6)
        .step(3.6)
        .flat(5)
        .foe('luciole', d.x - 2.5, d.y + 2.4, { patrol: 0, bob: 0.3 });
    for (let index = 0; index < 4; index++) d.pickup('shard', d.x - 0.9, d.y + 1.5 + index * 1.4);
    d.wall(6, 9)
        .foe('cage', d.x - 5, d.y, { patrol: 0 })
        .pickup('heart', d.x - 2.5, d.y + 1.6)
        .checkpoint();

    // La grande glissade : 36 m de pente, des Ronceurs à renverser, un tremplin, l'envol porté par le courant d'air.
    d.event(
        'La grande glissade.',
        'Bas pour glisser : la pente ne freine pas. Sautez au tremplin et ouvrez le voile.',
        d.x - 2
    );
    const top = d.x;
    d.camera({ from: top - 2, to: top + 62, zoom: 1.25, lead: 0.26 });
    d.slopeTo(36, d.y - 18).trail(top + 1, top + 36);
    d.foe('ronceur', top + 12, 0, { patrol: 0 })
        .foe('ronceur', top + 20, 0, { patrol: 0 })
        .foe('ronceur', top + 28, 0, { patrol: 0 });
    d.slopeTo(4, d.y + 1.4);
    const kicker = d.x;
    d.flight({ x: kicker, y: d.y, vx: 11, vy: 9, step: 1.3, until: d.y - 0.5, limit: 14, lift: 1.4 });
    d.pickup('letter', kicker + 8, d.y + 4.4, 'E');
    d.updraft(kicker + 5, d.y - 3, 6, 9)
        .gap(15)
        .step(-1.4)
        .flat(12);
    // À l'atterrissage : deux feuilles-ascenseurs vers une gerbe d'éclats.
    leafLifts(d, d.x - 11, d.y, 2, 'shards');
    const door = { x: d.x - 5, y: d.y };
    d.foe('carapace', d.x - 8).checkpoint();
    return door;
}

function actFuite(d: Draft) {
    d.event(
        'Les ronces se réveillent.',
        'Fuyez ! Glissez, sautez, ne vous arrêtez pas : tout cède derrière vous.',
        d.x
    );
    const from = d.x;
    d.camera({ from, to: from + 100, zoom: 1.18 });
    d.flat(9)
        .slopeTo(10, d.y - 2)
        .trail(from + 9, from + 19);
    d.flat(4)
        .arc(d.x - 0.4, d.y + 1.6, 5, 0.85, 1.3)
        .gap(3)
        .flat(4);
    // La racine vient 7 m après la réception : le temps de reprendre la course pour glisser.
    const root = d.x + 7;
    d.root(root, 4);
    for (let index = 0; index < 4; index++) d.pickup('shard', root + 0.5 + index, d.y + 0.6);
    d.flat(14)
        .slopeTo(8, d.y + 1.5)
        .flat(3);
    // Planches qui cèdent au-dessus du vide : la réapparition les restaure.
    const bridge = d.x;
    for (let index = 0; index < 4; index++) d.plank(bridge + index * 2.2, d.y, 2.2, { crumble: { delay: 0.5 } });
    d.gap(8.8)
        .flat(6)
        .arc(d.x - 0.4, d.y + 1.6, 5, 0.9, 1.3)
        .gap(3.5)
        .flat(5);
    const dive = d.x;
    d.slopeTo(10, d.y - 2.5)
        .trail(dive, dive + 10)
        .flat(4)
        .thorn(d.x - 2)
        .arc(d.x - 0.4, d.y + 1.6, 5, 0.85, 1.3)
        .gap(3)
        .flat(8);
    d.parts.chases.push({
        id: 'brambles',
        from: from + 6,
        to: d.x - 4,
        speed: 8.2,
        lead: 9,
        rubber: true,
        breaks: true,
    });
    d.checkpoint();
}

function actArene(d: Draft) {
    d.flat(10)
        .pickup('heart', d.x - 4, d.y + 1.6)
        .checkpoint();
    const arena = d.x;
    d.event('Le Gardien-racine.', 'Sautez ses ondes. Frappez-le quand il vacille. Renvoyez ses graines.', arena + 4);
    d.flat(62);
    arenaSteps(d, arena, d.y);
    d.foe('gardien', arena + 34, d.y, { hp: 7, script: 'gardien-v6', arena: { from: arena + 22, to: arena + 46 } });
    d.parts.checkpoints.push({ x: arena + 4, y: d.y });
    d.flat(22);
    return { gateX: arena + 56 };
}

// Deux salles secrètes loin à droite : trois cages chacune, gardées par des Ronceurs.
const ROOMS = [
    { id: 'grotte', from: 915, to: 965, floor: 912 },
    { id: 'serre', from: 995, to: 1045, floor: 992 },
];

function secretRooms(d: Draft, doors: { x: number; y: number }[]) {
    const door = (name: string, x: number, y: number, to: string) => ({ id: name, x, y, w: 1.2, h: 2, to });
    ROOMS.forEach(({ id, from, to, floor }, index) => {
        const entry = doors[index];
        if (!entry) return;
        d.parts.platforms.push(ground(`${id}-floor`, floor, 56, 0));
        d.parts.rooms.push({ id, from, to });
        d.parts.doors.push(
            door(`door-${id}`, entry.x, entry.y, `door-${id}-in`),
            door(`door-${id}-in`, from + 3, 0, `door-${id}`)
        );
        for (const offset of [14, 24, 36]) d.foe('cage', from + offset, 0, { patrol: 0 });
        d.foe('ronceur', from + 19, 0).foe('ronceur', from + 30, 0);
        guide(d.parts.pickups, d.parts.platforms, `${id}-shards`, from + 6, from + 46, { step: 1.5 });
    });
}

export function gardensV6(): AuthoredLevel {
    const d = createDraft();
    actOree(d);
    const grotte = actLianes(d);
    const serre = actTronc(d);
    actFuite(d);
    const { gateX } = actArene(d);
    const end = d.x;
    secretRooms(d, [grotte, serre]);
    const parts = d.finish();
    return {
        ...parts,
        // Aucune chute n'est mortelle hors des vrais vides : la ligne de mort est bien sous les ravines.
        pits: [{ from: -20, to: end + 20, y: -24 }],
        length: end - 10,
        gateX,
    };
}
