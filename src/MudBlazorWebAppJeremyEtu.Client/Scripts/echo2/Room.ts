// La salle d'essai 3D de l'étape 2 : un coin par verbe, le long d'un chemin qui avance vers +x.
// Repère : y vers le haut, une unité = une case, le sol principal en y = 0. Tout est fait de boîtes alignées.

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
    /** Couleur de rendu : sol, rocher ou bois. */
    kind?: 'ground' | 'rock' | 'wood';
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
}

export interface Room {
    solids: Solid[];
    targets: Target[];
    corners: Corner[];
    marks: Mark[];
    spawn: { x: number; y: number; z: number };
    killY: number;
}

const box = (x: number, y: number, z: number, w: number, h: number, d: number, kind: Solid['kind'] = 'rock'): Solid => ({
    x,
    y,
    z,
    w,
    h,
    d,
    kind,
});

/** Dalle de sol de 4 cases d'épaisseur, dessus en y0, de x0 à x1 et de -half à +half en z. */
const ground = (x0: number, x1: number, half = 7, y0 = 0): Solid => box(x0, y0 - 4, -half, x1 - x0, 4, half * 2, 'ground');

export function buildRoom(): Room {
    const solids: Solid[] = [];
    const marks: Mark[] = [];
    const corners: Corner[] = [];
    const targets: Target[] = [];
    const corner = (title: string, hint: string, x: number, y = 0) => corners.push({ title, hint, x, y, z: 0 });

    // 1. Course : une grande esplanade, des poteaux tous les 5 cases sur le bord.
    corner('Course', 'Départ, freinage, demi-tour, virages', 0);
    solids.push(ground(-8, 34, 10));
    for (let x = 5; x <= 30; x += 5) {
        solids.push(box(x - 0.15, 0, -9.6, 0.3, 1.2, 0.3, 'wood'));
        marks.push({ x, y: 1.6, z: -9.45, text: `${x}` });
    }

    // 2. Hauteurs : blocs de 1, 2, 3 et 4 cases.
    corner('Hauteurs', 'Petit saut, grand saut', 35);
    solids.push(ground(34, 60));
    [1, 2, 3, 4].forEach((h, i) => {
        solids.push(box(38 + i * 5, 0, -1.5, 2.5, h, 3));
        marks.push({ x: 39.25 + i * 5, y: h + 0.5, z: 1.5, text: `${h}` });
    });

    // 3. Vides de 3, 5, 7 et 9 cases au-dessus d'une fosse (fond à -3, marches pour remonter).
    corner('Vides', '3, 5, 7 et 9 cases', 61);
    let x = 60;
    for (const gap of [3, 5, 7, 9]) {
        solids.push(ground(x, x + 4, 3));
        solids.push(ground(x + 4, x + 4 + gap, 3, -3));
        solids.push(box(x + 4 + gap - 1.5, -3, -3, 1.5, 1.5, 6));
        marks.push({ x: x + 4 + gap / 2, y: 0.6, z: 3, text: `${gap}` });
        x += 4 + gap;
    }
    solids.push(ground(x, x + 6, 5));
    x += 6;

    // 4. Plané : une tour en escalier (2, 4, 6), puis 16 cases de vide.
    corner('Plané', 'Sauter et garder saut appuyé', x + 1);
    solids.push(ground(x, x + 6, 5));
    solids.push(box(x, 0, -2, 6, 2, 4), box(x + 2, 2, -2, 4, 2, 4), box(x + 4, 4, -2, 2, 2, 4));
    solids.push(ground(x + 6, x + 22, 5, -6));
    solids.push(box(x + 19, -6, -2, 1.5, 1.5, 4), box(x + 20.5, -6, -2, 1.5, 3, 4));
    marks.push({ x: x + 14, y: 0.6, z: 0, text: '16' });
    x += 22;
    solids.push(ground(x, x + 6, 5));
    x += 6;

    // 5. Saut au mur : deux murs face à face, 3 cases d'écart, 12 de haut ; on entre par le côté.
    corner('Saut au mur', 'Contre le mur, sauter de l’un à l’autre', x + 1);
    solids.push(ground(x, x + 16, 5));
    solids.push(box(x + 4, 0, -2, 1, 12, 4));
    solids.push(box(x + 8, 0, -2, 1, 12, 4));
    solids.push(box(x + 9, 11, -2, 5, 1, 4)); // palier d'arrivée
    marks.push({ x: x + 11.5, y: 12.6, z: 0, text: '12' });
    x += 16;

    // 6. Rebords : deux corniches trop hautes pour un saut simple.
    corner('Rebords', 'Toucher le bord en sautant, puis pousser vers lui', x + 1);
    solids.push(ground(x, x + 18, 5));
    solids.push(box(x + 4, 0, -2, 3, 4.2, 4));
    solids.push(box(x + 10, 0, -2, 3, 8.2, 4));
    marks.push({ x: x + 5.5, y: 4.8, z: 0, text: '4,2' }, { x: x + 11.5, y: 8.8, z: 0, text: '8,2' });
    x += 18;

    // 7. Frappe : trois mannequins, dont un sur une estrade.
    corner('Frappe', 'Au sol et en l’air', x + 1);
    solids.push(ground(x, x + 18, 8));
    targets.push({ x: x + 6, y: 0, z: -2, radius: 0.45, height: 1.4 }, { x: x + 9, y: 0, z: 2, radius: 0.45, height: 1.4 });
    solids.push(box(x + 12, 0, -2, 4, 2.5, 4, 'wood'));
    targets.push({ x: x + 14, y: 2.5, z: 0, radius: 0.45, height: 1.4 });

    return { solids, targets, corners, marks, spawn: { x: 2, y: 0, z: 0 }, killY: -16 };
}

/** Le coin où se trouve x (le dernier dont l'entrée est à gauche de x). */
export function cornerAt(room: Room, x: number): Corner {
    let found = room.corners[0] as Corner;
    for (const c of room.corners) if (c.x - 1 <= x) found = c;
    return found;
}
