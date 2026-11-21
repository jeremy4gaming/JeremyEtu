// La salle d'essai 3D de l'étape 2 : un coin par verbe, le long d'un chemin qui avance vers +x.
// Mesurée pour le saut d'Odyssey ramené à Brin : 2,26 cases à l'arrêt, 2,73 en pleine course, environ 5 cases
// de long en courant ; on attrape un rebord jusqu'à environ 3,9 cases (4,3 en courant).
// Repère : y vers le haut, une unité = une case, le sol principal en y = 0. Tout est fait de boîtes alignées (plus,
// dans un monde ouvert, le relief : `terrain`, Heightfield.ts). Mécaniques du monde ouvert : MechanicTypes.ts.

import type { Heightfield } from './Heightfield.ts';
import { realmCorner } from './RoomRealm.ts';
import type {
    Bloom,
    Cable,
    Current,
    District,
    Door,
    Dweller,
    Guardian,
    Objective,
    Race,
    Rhythm,
    Switch,
    Updraft,
} from './MechanicTypes.ts';

export interface Box {
    x: number;
    y: number;
    z: number;
    /** Dimensions selon x, y, z ; (x, y, z) est le coin minimal. */
    w: number;
    h: number;
    d: number;
}

export interface Solid extends Box {
    /** Rendu : sol, rocher, bois (salle d'essai) ; dans un niveau, l'habillage (Scenery.ts). */
    kind?: 'ground' | 'rock' | 'wood' | Look;
    /** Champignon-tremplin : hauteur du rebond (cases) quand Brin s'y pose. */
    bounce?: number;
    /**
     * Boîte vivante (plateforme qui bouge, cosse qu'on casse) : la simulation la déplace à chaque pas, le terrain fixe
     * l'ignore (Interactive.ts, Living.ts ; rendu : PlayView.ts).
     */
    live?: boolean;
}

/** Habillage d'une boîte dans un niveau : ce qu'on voit à sa place (la collision reste la boîte). */
export type Look =
    | 'isle' // masse de terre, dessus de mousse et d'herbe
    | 'cliff' // rocher massif, dessus moussu
    | 'stone' // pierre de gué
    | 'pad' // nénuphar
    | 'log' // tronc couché (selon x)
    | 'branch' // branche plate de l'arbre géant
    | 'crown' // dessus de la couronne de l'arbre géant
    | 'mushroom' // champignon-tremplin
    | 'drift' // tronc flottant qui fait la navette (selon x)
    | 'raft' // radeau d'écorce que le courant de la cascade soulève
    | 'husk' // cosse à casser (fragile : elle cède aussi quand on retombe dessus)
    | 'shell' // coque de graine (dure : on monte dessus ; seule une frappe ou une attaque plongeante la casse)
    | 'hidden'; // rien (le décor s'en charge : tronc, arche)

/** Volume d'eau : on s'y noie sous la surface (y + h). */
export type Water = Box;

/** Ronceur : patrouille de `range` cases de part et d'autre de sa place, selon `axis`. */
export interface Foe {
    x: number;
    y: number;
    z: number;
    axis: 'x' | 'z';
    range: number;
}

/** Jalon : on s'y relève après une chute ; `yaw` : le regard en se relevant. */
export interface Checkpoint {
    x: number;
    y: number;
    z: number;
    yaw: number;
    /** Nom de la lanterne (carte, voyage rapide). */
    name?: string;
}

/** Élément de décor (sans collision propre) : arbres, rochers, fleurs, cascade, arche… */
export interface Decor {
    type: string;
    x: number;
    y: number;
    z: number;
    /** Taille, orientation (rad), et paramètres propres au type (hauteur d'une cascade…). */
    scale?: number;
    rot?: number;
    w?: number;
    h?: number;
    d?: number;
}

export interface Corner {
    title: string;
    hint: string;
    /** Point d'entrée (pieds) : on y réapparaît après une chute. */
    x: number;
    y: number;
    z: number;
}

export interface Mark {
    x: number;
    y: number;
    z: number;
    text: string;
}

export interface Target {
    x: number;
    y: number;
    z: number;
    radius: number;
    height: number;
    /** Plaque au sol : seule une attaque plongeante l'enfonce. */
    plate?: boolean;
}

/**
 * À ramasser : éclat (petit, en lignes qui dessinent les sauts), souvenir (aux endroits durs ou cachés) ou éclat de
 * rosée (le parcours d'un défi, d'une autre couleur : il n'existe que pendant le défi et ne compte pas parmi les
 * éclats).
 */
export interface Pickup {
    /** `drop` : Goutte de Source (objectif `objective`) ; `item` : objet de quête (`item`). */
    kind: 'shard' | 'memory' | 'dew' | 'drop' | 'item';
    x: number;
    y: number;
    z: number;
    /** Caché dans la cachette n° `inside` (cosse, buisson) : il en jaillit quand on l'ouvre. */
    inside?: number;
    /** Éclat de rosée du défi n° `trial`, ou prix (souvenir) qui apparaît quand ce défi est réussi. */
    trial?: number;
    prize?: number;
    /** Goutte de Source : l'`id` de son objectif (journal). */
    objective?: string;
    /** Objet de quête : son nom (`Quest.item`). */
    item?: string;
    /** N'apparaît qu'une fois ce drapeau levé (`race:0`, `quest:pepin`, `group:1`, `guardian:roc`, `trial:2`). */
    after?: string;
}

/**
 * Cachette : cosse ou coque (une boîte qu'on casse et qui disparaît), ou buisson (sans collision : frappé, il
 * frissonne et lâche ce qu'il cache, une seule fois).
 */
export interface Cache {
    kind: 'husk' | 'shell' | 'bush';
    x: number;
    y: number;
    z: number;
    /** Cosse ou coque : index de sa boîte dans `solids`. Dorée : elle cache un souvenir. */
    solid?: number;
    golden?: boolean;
}

/** Défi : une fleur-interrupteur ; la toucher ou la frapper fait éclore ses éclats de rosée pour `time` secondes. */
export interface Trial {
    x: number;
    y: number;
    z: number;
    time: number;
}

/**
 * Plateforme vivante, posée sur la boîte n° `solid` de `solids` (sa place de départ : `home`).
 * - `sink` : nénuphar qui s'enfonce doucement sous le poids de Brin (jusqu'à `depth`), puis remonte ;
 * - `ferry` : va de sa place à sa place + (dx, dy, dz) en `travel` secondes, attend `wait` secondes à chaque bout,
 *   et revient (`offset` : décalage de son cycle). Elle porte Brin.
 */
export interface Live {
    kind: 'sink' | 'ferry';
    solid: number;
    home: { x: number; y: number; z: number };
    depth?: number;
    dx?: number;
    dy?: number;
    dz?: number;
    travel?: number;
    wait?: number;
    offset?: number;
}

export interface Room {
    /** Identifiant du niveau (sauvegarde de la progression) ; sans lui, rien n'est enregistré. */
    id?: string;
    solids: Solid[];
    /** Relief (champs de hauteurs) : sol marchable jusqu'à 45°, glissade au-delà. */
    terrain?: Heightfield[];
    districts?: District[];
    updrafts?: Updraft[];
    cables?: Cable[];
    blooms?: Bloom[];
    currents?: Current[];
    rhythms?: Rhythm[];
    switches?: Switch[];
    doors?: Door[];
    races?: Race[];
    dwellers?: Dweller[];
    guardians?: Guardian[];
    objectives?: Objective[];
    targets: Target[];
    pickups?: Pickup[];
    water?: Water[];
    foes?: Foe[];
    caches?: Cache[];
    trials?: Trial[];
    lives?: Live[];
    checkpoints?: Checkpoint[];
    /** Arrivée du niveau. */
    goal?: { x: number; y: number; z: number; radius: number };
    decor?: Decor[];
    /** Thème visuel d'un niveau (absent : salle d'essai). */
    theme?: 'foret';
    title?: string;
    corners: Corner[];
    marks: Mark[];
    spawn: { x: number; y: number; z: number };
    killY: number;
}

const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    kind: Solid['kind'] = 'rock'
): Solid => ({
    x,
    y,
    z,
    w,
    h,
    d,
    kind,
});

/** Dalle de sol de 4 cases d'épaisseur, dessus en y0, de x0 à x1 et de -half à +half en z. */
const ground = (x0: number, x1: number, half = 7, y0 = 0): Solid =>
    box(x0, y0 - 4, -half, x1 - x0, 4, half * 2, 'ground');

export function buildRoom(): Room {
    const solids: Solid[] = [];
    const marks: Mark[] = [];
    const corners: Corner[] = [];
    const targets: Target[] = [];
    const corner = (title: string, hint: string, x: number, y = 0) => corners.push({ title, hint, x, y, z: 0 });
    const pickups: Pickup[] = [];
    const shard = (x: number, y: number, z = 0) => pickups.push({ kind: 'shard', x, y, z });
    const memory = (x: number, y: number, z = 0) => pickups.push({ kind: 'memory', x, y, z });

    // 1. Course : une grande esplanade, des poteaux tous les 5 cases sur le bord.
    corner('Course', 'Départ, freinage, demi-tour, virages', 0);
    solids.push(ground(-8, 34, 10));
    for (let x = 5; x <= 30; x += 5) {
        solids.push(box(x - 0.15, 0, -9.6, 0.3, 1.2, 0.3, 'wood'));
        marks.push({ x, y: 1.6, z: -9.45, text: `${x}` });
    }
    for (let x = 8; x <= 22; x += 2) shard(x, 0.6, Math.sin(x / 3) * 2); // un ruban qui ondule

    // 2. Hauteurs : 0,75, 1,5 et 2,25 cases (saut complet), puis 3,25 (seulement en s'accrochant au bord).
    corner('Hauteurs', 'Petit saut, grand saut, puis s’accrocher', 35);
    solids.push(ground(34, 60));
    [0.75, 1.5, 2.25, 3.25].forEach((h, i) => {
        solids.push(box(38 + i * 5, 0, -1.5, 2.5, h, 3));
        marks.push({ x: 39.25 + i * 5, y: h + 0.5, z: 1.5, text: `${h}`.replace('.', ',') });
        if (i < 3) shard(39.25 + i * 5, h + 0.7);
    });
    memory(54.25, 3.25 + 0.9); // au sommet de la marche qu'on n'atteint qu'en s'accrochant

    // 3. Vides de 2, 3, 4 et 5 cases au-dessus d'une fosse (fond à -3, marches pour remonter) ; 5 en courant.
    corner('Vides', '2, 3, 4 et 5 cases (5 : en courant)', 61);
    let x = 60;
    for (const gap of [2, 3, 4, 5]) {
        solids.push(ground(x, x + 4, 3));
        solids.push(ground(x + 4, x + 4 + gap, 3, -3));
        solids.push(box(x + 4 + gap - 1.5, -3, -3, 1.5, 1.5, 6));
        marks.push({ x: x + 4 + gap / 2, y: 0.6, z: 3, text: `${gap}` });
        // Un arc d'éclats au-dessus de chaque vide : la trajectoire du saut.
        for (const k of [0.2, 0.5, 0.8]) shard(x + 4 + gap * k, 0.9 + Math.sin(k * Math.PI) * 0.9);
        x += 4 + gap;
    }
    solids.push(ground(x, x + 6, 5));
    x += 6;

    // 4. Plané : une tour en escalier (marches de 1,5, sommet à 4,5), puis 12 cases de vide ; marches pour remonter.
    corner('Plané', 'Sauter et garder saut appuyé', x + 1);
    solids.push(ground(x, x + 6, 5));
    solids.push(box(x, 0, -2, 6, 1.5, 4), box(x + 2, 1.5, -2, 4, 1.5, 4), box(x + 4, 3, -2, 2, 1.5, 4));
    solids.push(ground(x + 6, x + 18, 5, -6));
    solids.push(box(x + 13.5, -6, -2, 1.5, 1.5, 4), box(x + 15, -6, -2, 1.5, 3, 4), box(x + 16.5, -6, -2, 1.5, 4.5, 4));
    marks.push({ x: x + 12, y: 0.6, z: 0, text: '12' });
    for (let k = 0; k < 6; k += 1) shard(x + 7.5 + k * 2, 4.6 - k * 0.7); // la ligne du plané
    x += 18;
    solids.push(ground(x, x + 6, 5));
    x += 6;

    // 5. Saut au mur : deux murs face à face, 3 cases d'écart, 9 de haut ; on entre par le côté.
    corner('Saut au mur', 'Contre le mur, sauter de l’un à l’autre', x + 1);
    solids.push(ground(x, x + 16, 5));
    solids.push(box(x + 4, 0, -2, 1, 9, 4));
    solids.push(box(x + 8, 0, -2, 1, 9, 4));
    solids.push(box(x + 9, 8, -2, 5, 1, 4)); // palier d'arrivée
    marks.push({ x: x + 11.5, y: 9.6, z: 0, text: '9' });
    for (const y of [2.5, 4.5, 6.5]) shard(x + 6.5, y);
    memory(x + 12, 9.9); // sur le palier, en haut des murs
    x += 16;

    // 6. Rebords : deux corniches trop hautes pour un saut simple.
    corner('Rebords', 'Toucher le bord en sautant, puis pousser vers lui', x + 1);
    solids.push(ground(x, x + 18, 5));
    solids.push(box(x + 4, 0, -2, 3, 3.4, 4));
    solids.push(box(x + 10, 0, -2, 3, 6.8, 4));
    marks.push({ x: x + 5.5, y: 4, z: 0, text: '3,4' }, { x: x + 11.5, y: 7.4, z: 0, text: '6,8' });
    shard(x + 5.5, 4.2);
    memory(x + 11.5, 7.9); // sur la plus haute corniche
    x += 18;

    // 7. Frappe : trois mannequins, dont un sur une estrade.
    corner('Frappe', 'Au sol et en l’air', x + 1);
    solids.push(ground(x, x + 18, 8));
    targets.push(
        { x: x + 6, y: 0, z: -2, radius: 0.45, height: 1.4 },
        { x: x + 9, y: 0, z: 2, radius: 0.45, height: 1.4 }
    );
    solids.push(box(x + 12, 0, -2, 4, 1.5, 4, 'wood'));
    targets.push({ x: x + 14, y: 1.5, z: 0, radius: 0.45, height: 1.4 });
    x += 18;

    // 8. Attaque plongeante : des plaques à enfoncer, au sol et sur un bloc ; du bloc, sauter et s'accrocher à la corniche.
    corner('Attaque plongeante', 'En l’air : s’accroupir pour enfoncer les plaques', x + 1);
    solids.push(ground(x, x + 18, 6));
    targets.push(
        { x: x + 5, y: 0, z: -2, radius: 0.6, height: 0.15, plate: true },
        { x: x + 5, y: 0, z: 2, radius: 0.6, height: 0.15, plate: true }
    );
    solids.push(box(x + 9, 0, -1.5, 3, 2, 3));
    targets.push({ x: x + 10.5, y: 2, z: 0, radius: 0.6, height: 0.15, plate: true });
    solids.push(box(x + 14, 0, -3, 4, 4.4, 6));
    marks.push({ x: x + 16, y: 5, z: 0, text: '4,4' });
    for (const z of [-1.5, 0, 1.5]) shard(x + 16, 5.1, z);
    x += 18;

    // 9. Monde ouvert : relief et mécaniques (RoomRealm.ts).
    const realm = realmCorner(solids, pickups, corners, marks, x);

    return { ...realm, solids, targets, pickups, corners, marks, spawn: { x: 2, y: 0, z: 0 }, killY: -16 };
}

/** Le coin où se trouve x (le dernier dont l'entrée est à gauche de x). */
export function cornerAt(room: Room, x: number): Corner {
    let found = room.corners[0] as Corner;
    for (const c of room.corners) if (c.x - 1 <= x) found = c;
    return found;
}
