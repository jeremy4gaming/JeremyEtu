// La salle d'essai de l'étape 2 : un coin par verbe, rien d'autre. Repère : x vers la droite, y vers le haut,
// une unité = une case, le sol principal en y = 0.

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Solid extends Rect {
    /** Traversable par-dessous, on s'y pose seulement en tombant. */
    oneWay?: boolean;
}

export interface Corner {
    /** Début du coin (x) : on y réapparaît après une chute. */
    x: number;
    spawnY: number;
    title: string;
    hint: string;
}

export interface Mark {
    x: number;
    y: number;
    text: string;
}

export interface Room {
    solids: Solid[];
    targets: Rect[];
    corners: Corner[];
    marks: Mark[];
    spawn: { x: number; y: number };
    killY: number;
    bounds: { left: number; right: number; top: number };
}

const box = (x: number, y: number, w: number, h: number, oneWay = false): Solid =>
    oneWay ? { x, y, w, h, oneWay } : { x, y, w, h };

/** Sol de y0 - 4 à y0, de x0 à x1. */
const floor = (x0: number, x1: number, y0 = 0): Solid => box(x0, y0 - 4, x1 - x0, 4);

export function buildRoom(): Room {
    const solids: Solid[] = [];
    const marks: Mark[] = [];
    const corners: Corner[] = [];
    const targets: Rect[] = [];

    // Bord gauche.
    solids.push(box(-6, -4, 4, 30));

    // 1. Course : 30 cases de plat, repères tous les 5.
    corners.push({ x: 0, spawnY: 0, title: 'Course', hint: 'Départ, freinage, demi-tour' });
    solids.push(floor(-2, 32));
    for (let x = 5; x <= 30; x += 5) marks.push({ x, y: 0, text: `${x}` });

    // 2. Hauteurs : marches de 1, 2, 3 et 4 cases.
    corners.push({ x: 33, spawnY: 0, title: 'Hauteurs', hint: 'Petit saut, grand saut' });
    solids.push(floor(32, 58));
    [1, 2, 3, 4].forEach((h, i) => {
        solids.push(box(36 + i * 5, 0, 2.5, h));
        marks.push({ x: 37.25 + i * 5, y: h, text: `${h}` });
    });

    // 3. Vides de 3, 5, 7 et 9 cases ; fond à -3, une marche pour remonter.
    corners.push({ x: 59, spawnY: 0, title: 'Vides', hint: '3, 5, 7 et 9 cases' });
    let x = 58;
    for (const gap of [3, 5, 7, 9]) {
        solids.push(floor(x, x + 4));
        solids.push(floor(x + 4, x + 4 + gap, -3));
        solids.push(box(x + 4 + gap - 1.5, -3, 1.5, 1.5));
        marks.push({ x: x + 4 + gap / 2, y: 0.4, text: `${gap}` });
        x += 4 + gap;
    }
    solids.push(floor(x, x + 6));
    x += 6;

    // 4. Plané : une tour de 6 cases, puis 16 cases de vide jusqu'à l'autre bord.
    corners.push({ x: x + 1, spawnY: 0, title: 'Plané', hint: 'Sauter, puis rappuyer sur saut et le garder' });
    solids.push(box(x, 0, 6, 2), box(x + 3, 2, 3, 2), box(x + 4, 4, 2, 2));
    solids.push(floor(x, x + 6));
    solids.push(floor(x + 6, x + 22, -6));
    solids.push(box(x + 20.5, -6, 1.5, 3), box(x + 19, -6, 1.5, 1.5));
    marks.push({ x: x + 14, y: 0.4, text: '16' });
    x += 22;
    solids.push(floor(x, x + 6));
    x += 6;

    // 5. Saut au mur : un puits de 3 cases de large et 12 de haut, sortie en haut à droite.
    corners.push({ x: x + 1, spawnY: 0, title: 'Saut au mur', hint: 'Contre le mur, sauter de l’un à l’autre' });
    solids.push(floor(x, x + 14));
    solids.push(box(x + 4, 1.6, 1, 12)); // mur gauche, laisse passer en bas
    solids.push(box(x + 8, 0, 1, 12)); // mur droit
    solids.push(box(x + 9, 11, 5, 1)); // palier d'arrivée
    marks.push({ x: x + 11.5, y: 12, text: '12' });
    x += 14;

    // 6. Rebords : deux corniches trop hautes pour un saut simple, qu'on attrape du bout des mains.
    corners.push({ x: x + 1, spawnY: 0, title: 'Rebords', hint: 'Toucher le bord en sautant ; haut pour monter, bas pour lâcher' });
    solids.push(floor(x, x + 18));
    solids.push(box(x + 4, 0, 3, 4.4));
    solids.push(box(x + 10, 0, 3, 8.6));
    marks.push({ x: x + 5.5, y: 4.4, text: '4,4' }, { x: x + 11.5, y: 8.6, text: '8,6' });
    x += 18;

    // 7. Frappe : trois mannequins, dont un en hauteur sur une passerelle.
    corners.push({ x: x + 1, spawnY: 0, title: 'Frappe', hint: 'Au sol et en l’air' });
    solids.push(floor(x, x + 18));
    targets.push({ x: x + 5, y: 0, w: 0.8, h: 1.4 }, { x: x + 9, y: 0, w: 0.8, h: 1.4 });
    solids.push(box(x + 12, 2.6, 4, 0.4, true));
    targets.push({ x: x + 13.6, y: 3, w: 0.8, h: 1.4 });
    x += 18;
    solids.push(box(x, -4, 4, 30)); // bord droit

    return {
        solids,
        targets,
        corners,
        marks,
        spawn: { x: 2, y: 0 },
        killY: -14,
        bounds: { left: -2, right: x, top: 20 },
    };
}

/** Le coin où se trouve x (le dernier dont le début est à gauche de x). */
export function cornerAt(room: Room, x: number): Corner {
    let found = room.corners[0] as Corner;
    for (const corner of room.corners) if (corner.x - 1 <= x) found = corner;
    return found;
}
