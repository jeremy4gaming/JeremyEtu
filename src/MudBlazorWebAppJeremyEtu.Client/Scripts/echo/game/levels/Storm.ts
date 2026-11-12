import type { Hazard, Platform, Spring, Updraft } from '../Simulation.ts';
import { ground, ledge, plank, snapToGround, track } from './Builders.ts';
import { stormEnemies, stormEvents, stormPickups } from './StormLife.ts';
import type { AuthoredLevel } from './Types.ts';

// L'orage bat à 128 BPM : un temps = 0,469 s. Les éclairs frappent sur cette pulsation, un temps sur quatre.
const BEAT = 60 / 128;
const ICE = { slick: true } satisfies Partial<Platform>;

// Orage, version 5 : 650 m d'une nuit qui s'épaissit.
//  1 La constellation (0–80)  collines d'étoiles, premiers vides, une cage et un feu follet.
//  2 La première paroi (80–100) 6 m à gravir en courant ; au sommet, une route haute et un souvenir.
//  3 La voie de verre (100–160) un toit de verre où l'on ne saute pas, des éclairs, une Carapace.
//  4 Le val hanté (160–254)   deux Lucioles qui suivent, un Tireur, un Ronceur qui charge.
//  5 Le verglas (254–330)     de la glace, des éclairs au tempo, des vides courts.
//  6 Le gouffre (330–385)     un ressort vers la falaise, puis dix-sept mètres de vol plané.
//  7 La tour (385–470)        la seconde paroi, 8 m, une tour d'éclairs et un dernier souvenir.
//  8 La tempête (470–565)     le mur d'orage poursuit : glace, planches de verre, éclairs.
//  9 L'arène (565–650)        le Gardien-racine, puis l'arche.
function skyRoute(): Platform[] {
    return [
        // 1 · La constellation
        ...track('s', -8, [[24, 0], [6, 0.35], [6, 0.7], 3, [10, 0.7], [8, 1.05], [8, 1.4], 3.5, [14, 1.4]]),
        // 2 · La première paroi
        ground('cliff-foot', 74.5, 6, 1.4),
        ground('cliff-1', 80.5, 20, 7.6, { runnable: true, face: 6.2 }),
        // 3 · La voie de verre : le toit laisse 2 m, un saut s'y cogne.
        ground('glass-floor', 100.5, 60, 1.0),
        { ...plank('glass-roof', 118, 3.6, 14), kind: 'glass' },
        // 4 · Le val hanté
        ...track('v', 160.5, [[16, 1.0], [8, 1.35], [10, 1.7], 4.5, [12, 1.7], [10, 1.35], [12, 1.0], 5, [16, 1.0]]),
        // 5 · Le verglas
        ...track('i', 254, [
            [14, 1.0, ICE],
            [8, 1.35, ICE],
            3,
            [10, 1.35, ICE],
            [8, 1.0, ICE],
            3.5,
            [12, 1.0, ICE],
            [10, 0.65, ICE],
        ]),
        ground('chasm-foot', 322.5, 7.5, 0.65),
    ];
}

function heightRoute(): Platform[] {
    return [
        // 6 · Le gouffre
        ground('chasm-cliff', 330, 14, 5.2),
        ground('chasm-land', 361, 24, 0.6),
        // 7 · La tour
        ground('tower-foot', 385, 10, 0.6),
        ground('cliff-2', 395, 14, 8.0, { runnable: true, face: 7.4 }),
        ground('tower', 409, 30, 8.0),
        ground('after-tower', 439, 31, 0.6),
        // 8 · La tempête
        ...track('t', 470, [[14, 0.6, ICE], [10, 0.95, ICE], 3, [14, 0.95, ICE], [8, 0.6, ICE], 4, [14, 0.6, ICE]]),
        ...[537, 539, 541, 543, 545].map((x, index) => plank(`glass-${index}`, x, 0.6, 2, { crumble: { delay: 0.5 } })),
        ground('flight', 547, 18, 0.6),
        // 9 · L'arène et l'arche
        ground('arena', 565, 62, 0.6),
        ground('finish', 627, 24, 0.6),
    ];
}

// Routes facultatives : tout ce qui est au-dessus de la route principale se rejoint et se quitte librement.
function upperRoutes(): Platform[] {
    return [
        ledge('star-hop', 4, 1.6, 4),
        ledge('star-step', 8, 2.0, 4),
        ledge('star-arch', 14, 3.4, 8),
        ledge('sky-return', 29, 2.4, 4),
        ledge('cliff-high', 86, 10.0, 6),
        ledge('glass-step', 186, 3.4, 6),
        ledge('glass-high', 194, 4.8, 6),
        ledge('ridge-hop', 224, 2.6, 5),
        ledge('tower-step', 413, 10.3, 6),
        ledge('tower-high', 421, 12.0, 6),
    ];
}

function stormSprings(platforms: Platform[]): Spring[] {
    return [{ id: 'chasm-spring', x: 325, y: snapToGround(platforms, 325, 0), w: 1.2, power: 18 }];
}

function stormUpdrafts(): Updraft[] {
    return [{ id: 'draft-gouffre', x: 348, y: 2.0, w: 7, h: 6.0, lift: 26 }];
}

function stormHazards(platforms: Platform[]): Hazard[] {
    const thorn = (id: string, x: number): Hazard => ({
        id,
        x,
        y: snapToGround(platforms, x + 0.7, 0),
        w: 1.4,
        h: 0.55,
    });
    // Un éclair brûle un temps, puis laisse trois temps pour passer.
    const bolt = (id: string, x: number, phase: number): Hazard => ({
        id,
        x,
        y: snapToGround(platforms, x + 0.6, 0),
        w: 1.2,
        h: 1.2,
        jet: { on: BEAT, off: 3 * BEAT, phase },
    });
    return [
        thorn('thorns-glass', 108),
        bolt('bolt-glass-1', 143, 0),
        bolt('bolt-glass-2', 152, 2 * BEAT),
        thorn('thorns-valley', 216),
        bolt('bolt-ice-1', 286, 0),
        bolt('bolt-ice-2', 306, 2 * BEAT),
        bolt('bolt-tower-1', 416, 0),
        bolt('bolt-tower-2', 430, 2 * BEAT),
        thorn('thorns-storm', 503),
        bolt('bolt-storm', 529, 0),
    ];
}

export function storm(): AuthoredLevel {
    const platforms = [...skyRoute(), ...heightRoute(), ...upperRoutes()];
    const checkpoints = [3, 62, 78, 104, 164, 200, 258, 302, 323, 338, 392, 440, 468, 566].map((x) => ({
        x,
        y: snapToGround(platforms, x, 0),
    }));
    return {
        platforms,
        pickups: stormPickups(platforms),
        enemies: stormEnemies(platforms),
        hazards: stormHazards(platforms),
        springs: stormSprings(platforms),
        updrafts: stormUpdrafts(),
        chases: [{ id: 'squall', from: 472, to: 560, speed: 8.8, lead: 9 }],
        checkpoints,
        length: 650,
        gateX: 636,
        events: stormEvents(),
    };
}
