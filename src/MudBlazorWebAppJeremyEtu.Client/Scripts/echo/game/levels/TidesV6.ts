import { ground, guide } from './Builders.ts';
import { createDraft } from './Draft.ts';
import type { Draft } from './Draft.ts';
import { ARENA_FLOOD } from '../BossScript.ts';
import { arenaSteps, leafLifts, skyHop } from './SetPieces.ts';
import type { AuthoredLevel } from './Types.ts';

// Marées, version 6 : l'eau qui monte et descend. Même règles de composition que les Jardins (voir GardensV6.ts) :
// jamais six mètres sans rien, les verbes sur le chemin, rien de mortel avant la crue, chaque idée trois fois.
// Marées bat à 112 BPM : les jets soufflent deux temps sur quatre, la marée fait un cycle en seize temps.
//
//  Acte 1 · Le port       quais en pente, premier bassin (on nage), Pinceurs à renverser en glissant, premiers jets
//  Acte 2 · Les bassins   un courant qui porte, des Sauteurs qui jaillissent entre les pierres, une épave secrète
//  Acte 3 · Les roues     jets en cascade ; une roue à aubes monte vers une route haute (cage, souvenir)
//  Acte 4 · Les conduites tuyaux bas à passer en glissant, canal rapide où le courant pousse
//  Acte 5 · Le récif      pierres au ras de l'eau qui monte et descend, Sauteurs, corniche haute, grotte secrète
//  Acte 6 · La crue       l'eau monte dans la digue : parois et rebords, sans s'arrêter
//  Acte 7 · La Vanne-mère la machine de marée à trois phases, puis l'arche
const BEAT = 60 / 112;
const PUFF = (phase: number) => ({ on: 2 * BEAT, off: 2 * BEAT, phase: phase * BEAT });

// Une pierre plate au ras de l'eau : on saute de l'une à l'autre au-dessus d'un bassin.
function stones(d: Draft, from: number, count: number, gap: number, top: number) {
    for (let index = 0; index < count; index++) d.ledge(from + index * gap, top, 2.4);
}

function actPort(d: Draft) {
    d.event('Le port des marées.', 'Les quais montent et descendent : courez, la pente rend de la vitesse.', 0);
    d.flat(14).checkpoint(3);
    const start = d.x;
    d.slopeTo(8, 1.4).flat(4).slopeTo(8, 0);
    d.trail(start, d.x);
    d.pickup('letter', start + 10, 4.6, 'S');
    d.flat(6);

    d.event(
        'Le premier bassin.',
        'L’eau ne blesse pas. Saut pour remonter, Saut près de la surface pour bondir dehors.',
        d.x - 2
    );
    const basin = d.x;
    d.pool(10, 3.2);
    for (let index = 0; index < 5; index++) d.pickup('shard', basin + 2 + index * 1.4, -1.6);
    d.flat(8).foe('cage', d.x - 4, d.y, { patrol: 0 });

    d.event('Le Pinceur.', 'Son dos rebondit. Bas en pleine course : glissez dedans pour le renverser.', d.x);
    d.flat(14).foe('pinceur', d.x - 5, d.y, { patrol: 1.4 });
    // Au-dessus du premier Pinceur : des fleurs-tremplins vers une gerbe d'éclats.
    skyHop(d, d.x - 8, d.y, 3, 'shards');
    d.slopeTo(6, -1).flat(10);
    d.foe('pinceur', d.x - 6, d.y, { patrol: 1.2 }).foe('pinceur', d.x - 2.5, d.y, { patrol: 0.8 });
    d.slopeTo(6, 0).checkpoint();

    d.event('Les jets.', 'La vapeur souffle au tempo : passez quand elle retombe.', d.x);
    d.flat(16)
        .jet(d.x - 11, PUFF(0))
        .jet(d.x - 5, PUFF(2));
    d.arc(d.x - 12, d.y + 1.6, 4, 0.9, 1.4).arc(d.x - 6, d.y + 1.6, 4, 0.9, 1.4);
    d.spring(d.x + 1.5, 18);
    const deck = d.x;
    d.ledge(deck + 4, 5, 5).ledge(deck + 12, 6.2, 5);
    d.arc(deck + 2, 3, 5, 0.7, 2.5)
        .arc(deck + 13, 7.8, 4, 0.9, 0.6)
        .pickup('memory', deck + 14.5, 8.4);
    d.flat(20)
        .foe('pinceur', deck + 9, 0, { patrol: 1.5 })
        .foe('pinceur', deck + 15, 0, { patrol: 1.2 })
        .pickup('heart', d.x - 2, 1.6)
        .checkpoint();
}

function actBassins(d: Draft) {
    d.event('Le courant.', 'Le courant porte vers l’avant : laissez-vous emmener, remontez au bout.', d.x - 2);
    d.camera({ from: d.x - 4, to: d.x + 96, zoom: 1.12 });
    const current = d.x;
    d.pool(18, 3.6, 0.7, { x: 2.6, y: 0 });
    d.arc(current + 2, -1.8, 9, 1.6, 0.4);
    d.flat(6);

    // Les pierres : trois sauts au-dessus d'un bassin d'où jaillissent des Sauteurs, à contretemps.
    d.event('Les Sauteurs.', 'Ils jaillissent au tempo : sautez quand ils replongent.', d.x - 2);
    const ford = d.x;
    d.pool(20, 3.4);
    stones(d, ford + 3, 3, 6, -0.3);
    d.foe('sauteur', ford + 8.6, -3.4 + 2.2, { patrol: 0 }).foe('sauteur', ford + 14.6, -3.4 + 2.2, { patrol: 0 });
    d.arc(ford + 0.5, 0.8, 4, 0.8, 1.4)
        .arc(ford + 6.5, 0.8, 4, 0.8, 1.4)
        .arc(ford + 12.5, 0.8, 4, 0.8, 1.4);
    d.pickup('letter', ford + 10, 3.6, 'I');
    d.flat(10);
    const wreck = { x: d.x - 5, y: d.y };
    d.foe('pinceur', d.x - 8, d.y, { patrol: 1 }).checkpoint();

    // Le bassin long : nager sous une rangée de pierres, des éclats au fond.
    const long = d.x;
    d.pool(22, 4.2, 0.7, { x: 1.4, y: 0 });
    stones(d, long + 4, 2, 9, -0.3);
    for (let index = 0; index < 8; index++) d.pickup('shard', long + 3 + index * 2.2, -3.2);
    d.foe('sauteur', long + 9, -4.2 + 2.4, { patrol: 0 });
    // Au-dessus du bassin long : trois pontons-ascenseurs vers un cœur.
    leafLifts(d, long + 5, -0.3, 3, 'heart');
    d.flat(8)
        .pickup('heart', d.x - 3, 1.6)
        .checkpoint();
    return wreck;
}

function actRoues(d: Draft) {
    d.event(
        'Les roues.',
        'Une roue à aubes monte et redescend sans fin : montez sur une aube, sautez en haut.',
        d.x - 2
    );
    const yard = d.x;
    d.flat(10)
        .jet(yard + 4, PUFF(0))
        .jet(yard + 7.5, PUFF(1));
    d.gap(2.6)
        .flat(10)
        .jet(d.x - 6, PUFF(2))
        .jet(d.x - 2.5, PUFF(3));
    d.arc(yard + 10, 1.6, 4, 0.75, 1.5);
    // La roue : à côté du chemin, elle mène à une route haute (cage, souvenir), qui redescend plus loin.
    const wheelX = d.x + 6;
    d.wheel(wheelX, 4.6, 3.6, 16 * BEAT, 4);
    d.ledge(wheelX + 5, 9, 9).ledge(wheelX + 17, 8.2, 6);
    d.foe('cage', wheelX + 9, 9, { patrol: 0 }).pickup('memory', wheelX + 19.5, 9.8);
    d.arc(wheelX + 5.5, 10.2, 8, 1, 0.5);
    d.flat(28)
        .foe('pinceur', wheelX + 4, 0, { patrol: 1.4 })
        .jet(wheelX + 10, PUFF(0))
        .jet(wheelX + 14, PUFF(2))
        .foe('pinceur', wheelX + 18, 0, { patrol: 1.2 });
    d.slopeTo(8, 1.2).flat(5).checkpoint();
}

function actConduites(d: Draft) {
    d.event(
        'Les conduites.',
        'Les tuyaux sont bas : glissez dessous, et renversez ce qui se trouve derrière.',
        d.x - 2
    );
    const pipes = d.x;
    d.slopeTo(10, -1.5).trail(pipes, pipes + 10);
    d.flat(6);
    const first = d.x;
    d.root(first, 5);
    for (let index = 0; index < 5; index++) d.pickup('shard', first + 0.5 + index, d.y + 0.6);
    d.flat(14).foe('pinceur', first + 8, d.y, { patrol: 0 });
    d.flat(6);
    const second = d.x;
    d.root(second, 6);
    for (let index = 0; index < 6; index++) d.pickup('shard', second + 0.5 + index, d.y + 0.6);
    d.pickup('letter', second + 3, d.y + 3.6, 'L');
    d.flat(12).foe('pinceur', second + 9.5, d.y, { patrol: 0 });
    d.checkpoint();

    // Le canal : un long bassin peu profond où le courant file ; on y glisse plus qu'on n'y nage.
    d.event('Le canal.', 'Le courant file : plongez, il vous emporte.', d.x - 2);
    const canal = d.x;
    d.pool(26, 2.6, 0.7, { x: 4.2, y: 0 });
    d.arc(canal + 2, d.y - 1.4, 12, 1.9, 0.3);
    // Au-dessus du courant : deux pierres pour qui préfère sauter, et un arc d'éclats entre elles.
    stones(d, canal + 7, 2, 10, d.y - 0.2);
    d.arc(canal + 9.6, d.y + 1.4, 8, 1, 1.6);
    d.flat(8)
        .slopeTo(8, 0)
        .flat(4)
        .pickup('heart', d.x - 2, 1.6)
        .checkpoint();
}

function actRecif(d: Draft) {
    d.event('Le récif.', 'La marée couvre et découvre les pierres. Les Sauteurs jaillissent au tempo.', d.x - 2);
    d.camera({ from: d.x - 4, to: d.x + 48, zoom: 1.2, lift: 1.5 });
    const reef = d.x;
    d.pool(30, 4.4);
    stones(d, reef + 3, 4, 6.5, -0.55);
    d.foe('sauteur', reef + 12.4, -4.4 + 2.6, { patrol: 0 }).foe('sauteur', reef + 19, -4.4 + 2.6, { patrol: 0 });
    // La corniche haute, au bout des pierres : un saut et un rétablissement.
    d.ledge(reef + 24, 2.2, 5)
        .foe('cage', reef + 26, 2.2, { patrol: 0 })
        .pickup('memory', reef + 28, 3.4);
    d.arc(reef + 0.5, 0.9, 4, 0.9, 1.4)
        .arc(reef + 7, 0.9, 4, 0.9, 1.4)
        .arc(reef + 13.5, 0.9, 4, 0.9, 1.4);
    d.flat(10);
    const grotto = { x: d.x - 5, y: d.y };
    d.foe('pinceur', d.x - 7.5, d.y, { patrol: 0.6 }).checkpoint();
    return grotto;
}

function actCrue(d: Draft) {
    d.event('La crue.', 'L’eau monte dans la digue : grimpez sans vous arrêter !', d.x - 1);
    const foot = d.x;
    d.camera({ from: foot - 2, to: foot + 60, zoom: 1.3, lift: 3 });
    d.flat(6);
    for (let index = 0; index < 4; index++) d.pickup('shard', d.x - 0.9, d.y + 1.5 + index * 1.4);
    d.wall(6, 6).jet(d.x - 3, PUFF(0));
    d.step(3.4).flat(5);
    d.arc(d.x - 6.9, d.y - 1, 4, 0.45, 1.6);
    d.wall(6, 7).foe('pinceur', d.x - 3, d.y, { patrol: 0.8 });
    d.step(3.4).flat(5);
    d.arc(d.x - 6.9, d.y - 1, 4, 0.45, 1.6);
    for (let index = 0; index < 4; index++) d.pickup('shard', d.x - 0.9, d.y + 1.5 + index * 1.4);
    d.wall(6, 10)
        .pickup('letter', d.x - 5, d.y + 2.2, 'E')
        .foe('cage', d.x - 2, d.y, { patrol: 0 });
    const top = d.y;
    // La crue remplit la digue : l'eau visible suit le danger (worldview/Water.ts, buildFlood).
    d.parts.chases.push({ id: 'flood', from: foot + 4, to: d.x - 1, speed: 1.5, lead: 5, axis: 'y', rubber: true });
    d.checkpoint();
    // Redescente vers l'arène : une longue pente, éclats à la volée.
    const descent = d.x;
    d.slopeTo(30, top - 12).trail(descent, descent + 30);
    d.foe('pinceur', descent + 12, 0, { patrol: 0 }).foe('pinceur', descent + 22, 0, { patrol: 0 });
    d.flat(6);
}

function actVanne(d: Draft) {
    d.flat(10)
        .pickup('heart', d.x - 4, d.y + 1.6)
        .checkpoint();
    const arena = d.x;
    d.event(
        'La Vanne-mère.',
        'Sautez ses lames d’eau. Frappez-la quand elle crache sa vapeur. Renvoyez ses boulets.',
        arena + 4
    );
    d.camera({ from: arena - 2, to: arena + 64, zoom: 1.25 });
    d.flat(62);
    arenaSteps(d, arena, d.y);
    d.foe('gardien', arena + 34, d.y, { hp: 8, script: 'vanne-mere', arena: { from: arena + 22, to: arena + 46 } });
    // L'eau de l'arène, vide au départ : la Vanne-mère la fait monter à sa deuxième phase.
    d.parts.waters.push({ id: ARENA_FLOOD, x: arena + 1, y: d.y, w: 60, h: 0 });
    d.parts.checkpoints.push({ x: arena + 4, y: d.y });
    d.flat(22);
    return { gateX: arena + 56 };
}

// Deux salles secrètes : l'épave (un bassin à traverser sous des pierres) et la grotte (des jets au tempo).
function secretRooms(d: Draft, doors: { x: number; y: number }[]) {
    const rooms = [
        { id: 'epave', from: 915, to: 965 },
        { id: 'grotte', from: 995, to: 1045 },
    ];
    const door = (name: string, x: number, y: number, to: string) => ({ id: name, x, y, w: 1.2, h: 2, to });
    rooms.forEach(({ id, from, to }, index) => {
        const entry = doors[index];
        if (!entry) return;
        d.parts.platforms.push(ground(`${id}-floor-a`, from - 3, 16, 0), ground(`${id}-floor-b`, from + 25, 28, 0));
        d.parts.rooms.push({ id, from, to });
        d.parts.doors.push(
            door(`door-${id}`, entry.x, entry.y, `door-${id}-in`),
            door(`door-${id}-in`, from + 3, 0, `door-${id}`)
        );
        if (index === 0) {
            d.parts.platforms.push(ground(`${id}-pool`, from + 13, 12, -3));
            d.water(from + 13, -3, 12, 2.3);
            d.ledge(from + 15.5, -0.2, 2.2).ledge(from + 20.5, -0.2, 2.2);
        } else {
            d.parts.platforms.push(ground(`${id}-mid`, from + 13, 12, 0));
            for (const offset of [16, 20]) d.jet(from + offset, PUFF(offset / 2), 0);
        }
        for (const offset of [10, 30, 40]) d.foe('cage', from + offset, 0, { patrol: 0 });
        d.foe('pinceur', from + 35, 0, { patrol: 0.6 });
        guide(d.parts.pickups, d.parts.platforms, `${id}-shards`, from + 6, from + 46, { step: 1.5 });
    });
}

export function tidesV6(): AuthoredLevel {
    const d = createDraft();
    actPort(d);
    const wreck = actBassins(d);
    actRoues(d);
    actConduites(d);
    const grotto = actRecif(d);
    actCrue(d);
    const { gateX } = actVanne(d);
    const end = d.x;
    secretRooms(d, [wreck, grotto]);
    const parts = d.finish();
    return {
        ...parts,
        tide: { period: 16 * BEAT, low: -0.35, high: 0.35 },
        pits: [{ from: -20, to: end + 20, y: -24 }],
        length: end - 10,
        gateX,
    };
}
