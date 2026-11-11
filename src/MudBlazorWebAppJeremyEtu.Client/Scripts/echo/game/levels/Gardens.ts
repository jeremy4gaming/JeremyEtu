import type { Hazard, Platform, Spring, Updraft } from '../Simulation.ts';
import { ground, ledge, plank, snapToGround, track } from './Builders.ts';
import { gardenEnemies, gardenEvents, gardenPickups } from './GardensLife.ts';
import type { AuthoredLevel } from './Types.ts';

// Les jardins battent à 96 BPM : un temps = 0,625 s. Les rebords et les jets sont calés sur cette pulsation.
const BEAT = 60 / 96;
// Épreuve chronométrée : durée totale de la course, en secondes. Seuils à recaler après des essais réels.
export const JARDINS_MEDALS = Object.freeze({ gold: 150, silver: 200, bronze: 270 });

// Les jardins suspendus, version 5 : un seul long élan de 620 m qui monte, se dédouble et redescend.
//  1 L'orée (0–75)          collines, premiers vides, un Ronceur à écraser d'un saut.
//  2 Les terrasses (75–150) un ressort vers la terrasse ; route haute de rebords, route basse d'épines.
//  3 La falaise (150–188)   une paroi marquée de 7 m à gravir en courant ; un souvenir au-dessus.
//  4 La canopée (188–270)   un courant d'air, des rebords qui oscillent ; qui tombe continue par le sous-bois.
//  5 La lanterne (270–330)  une lanterne ouvre la porte et arme les épines derrière.
//  6 La fuite (330–441)     les ronces poursuivent : planches friables, jets, vides, sans s'arrêter.
//  7 L'ascension (441–486)  une seconde paroi puis trois piliers jusqu'au sommet.
//  8 Le grand plané (486–522) du sommet à l'arène, porté par deux courants d'air.
//  9 L'arène (522–620)      le Gardien-racine, puis l'arche.
const CRUMBLE = { crumble: { delay: 0.5 } };

function mainRoute(): Platform[] {
    return [
        // 1 · L'orée
        ...track('a', -8, [[22, 0], [6, 0.35], [8, 0.7], 3, [10, 0.7], [7, 0.35], [10, 0], 5, [12, 0]]),
        // 2 · Les terrasses : le ressort mène à la terrasse, la route basse passe dessous.
        ground('b0', 75, 13, 0),
        ground('b1', 88, 18, 4),
        ground('low', 106, 25, 0),
        ground('c', 131, 19, 5.8),
        // 3 · La falaise
        ground('d', 154, 14, 3),
        ground('cliff', 168, 20, 10, { runnable: true, face: 7 }),
        // 4 · La canopée : le sous-bois court sous les rebords.
        ground('under', 188, 82, 3),
        // 5 · La lanterne
        ground('f', 270, 60, 3),
        // 6 · La fuite
        ...track('g', 330, [[12, 3], 3.5, [7, 3.35], 3.5, [7, 3.7]]),
        plank('fall-a', 363, 3.7, 2.2, CRUMBLE),
        plank('fall-b', 365.2, 3.7, 2.2, CRUMBLE),
        plank('fall-c', 367.4, 3.7, 2.2, CRUMBLE),
        plank('fall-d', 369.6, 3.7, 2.2, CRUMBLE),
        ...track('h', 371.8, [[8.2, 3.7], 6, [10, 3], 3, [6, 3.35], 3, [6, 3.7], 5, [22, 3]]),
        // 7 · L'ascension
        ground('cliff-2', 441, 12, 9, { runnable: true, face: 6 }),
        ground('pillar-1', 456, 5, 11),
        ground('pillar-2', 464, 5, 13),
        ground('summit', 472, 14, 15),
        // 9 · L'arène
        ground('landing', 522, 18, 0),
        ground('arena', 540, 62, 0),
        ground('finish', 602, 22, 0),
    ];
}

// Routes facultatives : tout ce qui est au-dessus de la route principale se rejoint et se quitte librement.
function highRoutes(): Platform[] {
    const sway = (phase: number) => ({ motion: { amplitude: 0.5, period: 2 * BEAT, phase } });
    return [
        // L'orée : un premier balcon d'éclats.
        ledge('a-step', 15, 2.5, 4),
        ledge('a-balcony', 21, 4.5, 6),
        // Les terrasses : trois rebords montent de la terrasse à la suivante.
        ledge('t-1', 109, 4.6, 4),
        ledge('t-2', 116, 5.2, 4),
        ledge('t-3', 123, 5.8, 4),
        // La falaise : deux rebords au-dessus du sommet gardent un souvenir.
        ledge('k-1', 172, 12.2, 5),
        ledge('k-2', 179, 14.3, 5),
        // La canopée
        ledge('n-1', 200, 9, 8),
        ledge('n-2', 214, 9.6, 6),
        ledge('n-sway-a', 224, 10, 3, sway(0)),
        ledge('n-sway-b', 231, 10.4, 3, sway(Math.PI)),
        ledge('n-3', 238, 10, 12),
        ledge('n-4', 255, 7.2, 6),
        // L'ascension : le dernier souvenir, au-dessus du sommet.
        ledge('z-1', 477, 17.3, 5),
        // Le grand plané : un perchoir à mi-chemin pour qui lâche le voile.
        ledge('glide-rest', 501, 7, 6),
    ];
}

function gardenSprings(): Spring[] {
    return [
        { id: 'spring-terrace', x: 83.5, y: 0, w: 1.4, power: 17 },
        { id: 'spring-low', x: 128.4, y: 0, w: 1.4, power: 21 },
        { id: 'spring-under', x: 252, y: 3, w: 1.4, power: 18 },
    ];
}

function gardenUpdrafts(): Updraft[] {
    return [
        // Each draft has a ceiling: it holds a glide at that height instead of throwing it over the route.
        { id: 'draft-canopy', x: 190.5, y: 6, w: 6, h: 6, lift: 26 },
        { id: 'draft-glide-a', x: 496, y: 4, w: 5, h: 10, lift: 26 },
        { id: 'draft-glide-b', x: 510, y: 2, w: 5, h: 7, lift: 26 },
    ];
}

function gardenHazards(platforms: Platform[]): Hazard[] {
    const thorn = (id: string, x: number, extra: Partial<Hazard> = {}): Hazard => ({
        id,
        x,
        y: snapToGround(platforms, x + 0.7, 0),
        w: 1.4,
        h: 0.55,
        ...extra,
    });
    const jet = (id: string, x: number, phase: number): Hazard => ({
        id,
        x,
        y: snapToGround(platforms, x + 0.6, 0),
        w: 1.2,
        h: 1.0,
        jet: { on: 2 * BEAT, off: 2 * BEAT, phase },
    });
    return [
        thorn('thorns-low-a', 112),
        thorn('thorns-low-b', 120),
        thorn('thorns-under-a', 206),
        thorn('thorns-under-b', 226),
        thorn('thorns-under-c', 244),
        thorn('trap-1', 302, { when: 'lamp' }),
        thorn('trap-2', 308.5, { when: 'lamp' }),
        thorn('trap-3', 315, { when: 'lamp' }),
        jet('jet-flee-a', 393.2, 0),
        jet('jet-flee-b', 429, BEAT),
    ];
}

export function gardens(): AuthoredLevel {
    const platforms = [...mainRoute(), ...highRoutes()];
    const checkpoints = [3, 66, 90, 134, 156, 176, 272, 298, 332, 434, 444, 474, 526, 546].map((x) => ({
        x,
        y: snapToGround(platforms, x, 0),
    }));
    return {
        platforms,
        pickups: gardenPickups(platforms),
        enemies: gardenEnemies(platforms),
        hazards: gardenHazards(platforms),
        springs: gardenSprings(),
        updrafts: gardenUpdrafts(),
        switches: [{ id: 'lamp', x: 284.5, y: 3, w: 1.2, h: 1.2 }],
        gates: [{ id: 'door', x: 296, y: 3, w: 0.6, h: 6, foes: [], switch: 'lamp' }],
        chases: [{ id: 'brambles', from: 336, to: 432, speed: 8.2, lead: 8 }],
        checkpoints,
        length: 620,
        gateX: 594,
        events: gardenEvents(),
    };
}
