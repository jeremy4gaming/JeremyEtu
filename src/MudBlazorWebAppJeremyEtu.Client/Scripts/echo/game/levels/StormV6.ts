import type { Platform } from '../Simulation.ts';
import { ground, guide, ledge } from './Builders.ts';
import { createDraft } from './Draft.ts';
import type { Draft } from './Draft.ts';
import { arenaSteps, skyHop } from './SetPieces.ts';
import type { AuthoredLevel } from './Types.ts';

// Orage, version 6 : le vent et la foudre. Le troisième monde punit davantage (de vrais vides), mais prévient toujours :
// une rafale se voit avant de pousser, un paratonnerre éteint se lit de loin, une planche d'éclair clignote au tempo.
// L'orage bat à 128 BPM : rafales et planches d'éclair tournent sur des mesures de quatre temps.
//
//  Acte 1 · La constellation  pentes de roche, vent de dos qui allonge les sauts
//  Acte 2 · Les rafales       vent de face par rafales : on saute dans l'accalmie ; premières Nuées
//  Acte 3 · Les paratonnerres frapper un paratonnerre allume un pont d'éclairs au-dessus du vide
//  Acte 4 · Le verglas        pentes de glace, rochers bas à passer en glissant, Givreurs
//  Acte 5 · La nuit           planches d'éclair qui n'existent qu'au temps fort ; un abri secret
//  Acte 6 · La tour           parois et rebords, vent latéral, sommet
//  Acte 7 · La tempête        le mur d'orage poursuit sur la glace ; le décor cède ; grand plané
//  Acte 8 · Le Cœur de l'orage boss à trois phases, puis l'arche
const BEAT = 60 / 128;
const ICE: Partial<Platform> = { slick: true };
// Rafale de face : souffle deux temps, se tait deux temps. Le déphasage décale deux rafales voisines.
const GUST = (phase: number) => ({ on: 2 * BEAT, off: 2 * BEAT, phase: phase * BEAT });
// Planche d'éclair : présente six temps sur huit (2,8 s), de quoi traverser une rangée en partant au bon moment.
const FLASH = (phase: number) => ({ on: 6 * BEAT, off: 2 * BEAT, phase: phase * BEAT });

function actConstellation(d: Draft) {
    d.event('L’orage.', 'Le vent souffle dans le dos : il allonge vos sauts.', 0);
    d.flat(14).checkpoint(3);
    const start = d.x;
    d.slopeTo(8, 1.4).flat(4);
    d.wind(start - 4, -2, 60, 12, 3.2);
    d.arc(d.x - 0.4, d.y + 1.6, 6, 0.95, 1.5).pickup('letter', d.x + 2.5, d.y + 3.6, 'S');
    d.gap(5)
        .flat(5)
        .slopeTo(8, 0.4)
        .trail(start, start + 12);
    d.foe('ronceur', d.x - 3).flat(6);
    // Portées par le vent de dos : trois fleurs-tremplins vers une gerbe d'éclats.
    skyHop(d, d.x - 4, d.y, 3, 'shards');
    d.arc(d.x - 0.4, d.y + 1.6, 6, 0.95, 1.5)
        .gap(5.5)
        .flat(8);
    d.foe('cage', d.x - 4, d.y, { patrol: 0 }).checkpoint();
}

function actRafales(d: Draft) {
    d.event('Les rafales.', 'Le vent de face souffle par rafales : sautez dans l’accalmie.', d.x - 2);
    const from = d.x;
    d.flat(8);
    // Trois vides sous des rafales de face. La traînée de vent se voit avant de pousser.
    for (let index = 0; index < 3; index++) {
        d.wind(d.x - 2, d.y - 2, 9, 9, -6, GUST(index * 2));
        d.arc(d.x - 0.4, d.y + 1.7, 5, 0.95, 1.5)
            .gap(4.6)
            .flat(6);
    }
    d.foe('nuee', from + 22, d.y + 6.5, { patrol: 2 });
    d.event('La Nuée.', 'Une lueur au sol prévient la foudre : passez après, ou sautez-lui dessus.', from + 18);
    d.slopeTo(8, d.y + 1.6).flat(10);
    d.foe('ronceur', d.x - 6).foe('ronceur', d.x - 3);
    d.pickup('letter', d.x - 5, d.y + 3.4, 'I').checkpoint();
    // Une fourche : ressort vers des rebords hauts (souvenir) au-dessus d'une seconde Nuée.
    d.spring(d.x + 1.6, 18);
    const fork = d.x;
    d.ledge(fork + 4, d.y + 5, 4)
        .ledge(fork + 11, d.y + 6, 4)
        .ledge(fork + 18, d.y + 5, 4);
    d.arc(fork + 4.4, d.y + 6.3, 4, 0.9, 0.5)
        .arc(fork + 11.4, d.y + 7.3, 4, 0.9, 0.5)
        .pickup('memory', fork + 19.5, d.y + 6.6);
    d.flat(24)
        .foe('nuee', fork + 13, d.y + 9.5, { patrol: 1.5 })
        .foe('ronceur', fork + 9)
        .foe('ronceur', fork + 17);
    d.pickup('heart', d.x - 2, d.y + 1.6).checkpoint();
}

// Un pont d'éclairs : un paratonnerre à frapper, puis quatre planches qui n'existent qu'une fois allumé.
function rodBridge(d: Draft, name: string, span: number) {
    d.flat(8).lever(d.x - 2.4, name);
    const edge = d.x;
    const planks = Math.round(span / 3);
    for (let index = 0; index < planks; index++)
        d.parts.platforms.push(ledge(`${name}-bridge-${index}`, edge + 0.5 + index * 3, d.y, 2.6, { when: name }));
    d.arc(edge + 0.5, d.y + 1.2, planks * 2, 1.5, 0.8);
    d.gap(span);
}

function actParatonnerres(d: Draft) {
    d.event('Les paratonnerres.', 'Frappez le paratonnerre : il allume un pont d’éclairs.', d.x - 2);
    rodBridge(d, 'rod-1', 12);
    d.flat(8).foe('ronceur', d.x - 4);
    rodBridge(d, 'rod-2', 15);
    d.flat(6)
        .foe('cage', d.x - 3, d.y, { patrol: 0 })
        .checkpoint();
    // Le troisième pont passe sous une Nuée.
    rodBridge(d, 'rod-3', 15);
    d.foe('nuee', d.x - 8, d.y + 6.5, { patrol: 3 });
    d.flat(10)
        .pickup('letter', d.x - 5, d.y + 3.2, 'L')
        .checkpoint();
}

function actVerglas(d: Draft) {
    d.event('Le verglas.', 'La glace ne freine pas : glissez dans la pente, sous les rochers.', d.x - 2);
    const top = d.x;
    d.camera({ from: top - 2, to: top + 70, zoom: 1.15, lead: 0.24 });
    d.slopeTo(14, d.y - 4, ICE).trail(top, top + 14);
    d.flat(5, ICE);
    const rock = d.x;
    d.root(rock, 5);
    for (let index = 0; index < 5; index++) d.pickup('shard', rock + 0.5 + index, d.y + 0.6);
    // Au-dessus du rocher, pour qui saute au lieu de glisser.
    d.pickup('memory', rock + 2.5, d.y + 3.6);
    d.flat(12, ICE).foe('givreur', d.x - 2, d.y, { patrol: 0 });
    d.slopeTo(10, d.y + 2.5)
        .flat(6)
        .checkpoint();
    const second = d.x;
    d.slopeTo(12, d.y - 3, ICE).trail(second, second + 12);
    d.flat(4, ICE);
    d.root(d.x, 6);
    for (let index = 0; index < 6; index++) d.pickup('shard', d.x + 0.5 + index, d.y + 0.6);
    d.flat(14, ICE).foe('ronceur', d.x - 4, d.y, { patrol: 0 });
    d.slopeTo(8, d.y + 2)
        .flat(6)
        .foe('givreur', d.x - 2, d.y, { patrol: 0 });
    d.pickup('heart', d.x - 4, d.y + 1.6).checkpoint();
}

function actNuit(d: Draft) {
    d.event('La nuit.', 'Les planches d’éclair n’existent qu’au rythme de l’orage : regardez, puis sautez.', d.x - 2);
    d.camera({ from: d.x - 4, to: d.x + 60, zoom: 1.15 });
    d.flat(4);
    for (let row = 0; row < 2; row++) {
        const edge = d.x;
        for (let index = 0; index < 3; index++) d.blink(edge + 0.6 + index * 3.4, d.y, 2.6, FLASH(0));
        d.arc(edge + 0.6, d.y + 1.4, 6, 1.7, 0.6);
        d.gap(10.6).flat(7);
        if (row === 0) d.foe('cage', d.x - 3, d.y, { patrol: 0 }).checkpoint();
    }
    const shelter = { x: d.x - 4, y: d.y };
    d.flat(5).checkpoint();
    return shelter;
}

function actTour(d: Draft) {
    d.event('La tour.', 'Courez contre les parois marquées ; le vent pousse sur le côté.', d.x - 2);
    const foot = d.x;
    d.camera({ from: foot - 2, to: foot + 40, zoom: 1.3, lift: 3 });
    d.flat(5);
    for (let index = 0; index < 4; index++) d.pickup('shard', d.x - 0.9, d.y + 1.5 + index * 1.4);
    d.wall(7, 6).foe('ronceur', d.x - 2.5);
    d.wind(foot + 8, d.y - 2, 14, 12, 2.4, GUST(0));
    d.arc(d.x - 2, d.y + 2.2, 4, 0.45, 1.6)
        .step(3.6)
        .flat(5);
    d.ledge(d.x - 9.5, d.y + 2.6, 3).foe('cage', d.x - 8, d.y + 2.6, { patrol: 0 });
    for (let index = 0; index < 4; index++) d.pickup('shard', d.x - 0.9, d.y + 1.5 + index * 1.4);
    d.wall(7, 8).pickup('memory', d.x - 4, d.y + 2.4);
    d.pickup('heart', d.x - 2, d.y + 1.6).checkpoint();
}

function actTempete(d: Draft) {
    d.event('La tempête.', 'Le mur d’orage avance : courez, glissez, ne regardez pas derrière.', d.x);
    const from = d.x;
    d.camera({ from, to: from + 110, zoom: 1.2 });
    d.flat(8)
        .slopeTo(12, d.y - 4, ICE)
        .trail(from + 8, from + 20);
    d.flat(5, ICE);
    const rock = d.x + 2;
    d.root(rock, 4);
    for (let index = 0; index < 4; index++) d.pickup('shard', rock + 0.5 + index, d.y + 0.6);
    d.flat(12, ICE)
        .arc(d.x - 0.4, d.y + 1.6, 5, 0.9, 1.3)
        .gap(3.5)
        .flat(6);
    const bridge = d.x;
    for (let index = 0; index < 4; index++) d.plank(bridge + index * 2.2, d.y, 2.2, { crumble: { delay: 0.5 } });
    d.gap(8.8)
        .flat(8)
        .slopeTo(10, d.y - 3, ICE)
        .trail(d.x - 10, d.x);
    d.flat(4)
        .arc(d.x - 0.4, d.y + 1.6, 5, 0.9, 1.3)
        .gap(3.5)
        .flat(8);
    d.pickup('letter', d.x - 4, d.y + 3, 'E');
    d.parts.chases.push({
        id: 'stormwall',
        from: from + 6,
        to: d.x - 4,
        speed: 8.2,
        lead: 9,
        rubber: true,
        breaks: true,
    });
    d.checkpoint();
    // Le grand plané : du bord, deux courants d'air portent au-dessus du gouffre vers l'arène.
    d.event('Le gouffre.', 'Ouvrez le voile au-dessus du vide : les courants d’air vous portent.', d.x - 4);
    d.flat(6);
    const lip = d.x;
    d.updraft(lip + 3, d.y - 4, 5, 10).updraft(lip + 12, d.y - 6, 5, 10);
    d.flight({ x: lip, y: d.y, vx: 9, vy: 8, gravity: 12, step: 1.4, until: d.y - 3, limit: 14 });
    d.gap(20).step(-2).flat(10);
}

function actCoeur(d: Draft) {
    d.flat(4)
        .pickup('heart', d.x - 2, d.y + 1.6)
        .checkpoint();
    const arena = d.x;
    d.event(
        'Le Cœur de l’orage.',
        'Sautez ses ondes de foudre. Frappez-le quand il vacille. Renvoyez ses éclats.',
        arena + 4
    );
    d.camera({ from: arena - 2, to: arena + 64, zoom: 1.25 });
    d.flat(62);
    arenaSteps(d, arena, d.y);
    d.foe('gardien', arena + 34, d.y, { hp: 8, script: 'coeur-orage', arena: { from: arena + 22, to: arena + 46 } });
    d.parts.checkpoints.push({ x: arena + 4, y: d.y });
    d.flat(22);
    return { gateX: arena + 56 };
}

// Deux salles secrètes : l'abri (planches d'éclair) et le belvédère (rafales).
function secretRooms(d: Draft, doors: { x: number; y: number }[]) {
    const rooms = [
        { id: 'abri', from: 915, to: 965 },
        { id: 'belvedere', from: 995, to: 1045 },
    ];
    const door = (name: string, x: number, y: number, to: string) => ({ id: name, x, y, w: 1.2, h: 2, to });
    rooms.forEach(({ id, from, to }, index) => {
        const entry = doors[index];
        if (!entry) return;
        d.parts.platforms.push(ground(`${id}-floor-a`, from - 3, 16, 0), ground(`${id}-floor-b`, from + 23, 30, 0));
        d.parts.rooms.push({ id, from, to });
        d.parts.doors.push(
            door(`door-${id}`, entry.x, entry.y, `door-${id}-in`),
            door(`door-${id}-in`, from + 3, 0, `door-${id}`)
        );
        // Au milieu, un vide de 10 m : deux planches d'éclair (abri) ou des rebords sous rafale (belvédère).
        if (index === 0) for (const offset of [14.4, 18.4]) d.blink(from + offset, 0, 2.4, FLASH(offset));
        else {
            d.ledge(from + 15, 0.6, 3).ledge(from + 19.5, 1.2, 2.5);
            d.wind(from + 13, -2, 10, 8, -4, GUST(0));
        }
        for (const offset of [10, 30, 40]) d.foe('cage', from + offset, 0, { patrol: 0 });
        d.foe('ronceur', from + 35, 0);
        guide(d.parts.pickups, d.parts.platforms, `${id}-shards`, from + 6, from + 46, { step: 1.5 });
    });
}

export function stormV6(): AuthoredLevel {
    const d = createDraft();
    actConstellation(d);
    actRafales(d);
    actParatonnerres(d);
    actVerglas(d);
    const shelter = actNuit(d);
    actTour(d);
    const lookout = { x: d.x - 4, y: d.y };
    actTempete(d);
    const { gateX } = actCoeur(d);
    const end = d.x;
    secretRooms(d, [shelter, lookout]);
    const parts = d.finish();
    return { ...parts, pits: [{ from: -20, to: end + 20, y: -24 }], length: end - 10, gateX };
}
