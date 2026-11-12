import type { Hazard, Platform, Spring, Updraft } from '../Simulation.ts';
import { ground, ledge, plank, snapToGround, track } from './Builders.ts';
import { tidesEnemies, tidesEvents, tidesPickups } from './TidesLife.ts';
import type { AuthoredLevel } from './Types.ts';

// Marées battent à 112 BPM : un temps = 0,536 s. Les pontons et les jets de forge sont calés sur cette pulsation.
const BEAT = 60 / 112;
const WET = { slick: true } satisfies Partial<Platform>;

// Marées, version 5 : 620 m d'un port à la marée montante.
//  1 Le port (0–80)           collines de quai, premiers vides, une cage et un feu follet.
//  2 Les pontons (80–168)     neuf mètres d'eau : un geyser porte, des pontons mobiles mènent à un souvenir.
//  3 Les roues (168–260)      des jets de forge au tempo, des épines, deux Carapaces, un Tireur.
//  4 La digue (260–294)       une paroi marquée de 6 m à gravir ; au sommet, des jets et un souvenir.
//  5 Le tuyau (294–346)       un tuyau où l'on ne saute pas : coup lourd, puis l'arène des deux gardiens.
//  6 Le récif (346–426)       un canon à marée par-dessus l'eau, puis des pontons mouillés.
//  7 La grande houle (426–501) un ressort vers la falaise, puis seize mètres de vol plané.
//  8 La marée montante (501–630) la vague poursuit : planches qui cèdent, sol mouillé, jets.
function dockRoute(): Platform[] {
    return [
        // 1 · Le port
        ...track('a', -8, [[26, 0], [6, 0.35], [7, 0.7], 3, [10, 0.7], [8, 0.35], [8, 0], 4.5, [16, 0]]),
        // 2 · Les pontons : l'eau entre 94,5 et 104 se traverse par le geyser ou par les pontons.
        ...track('b', 80.5, [[14, 0], 9.5, [20, 0.7], 3.5, [14, 0.35], 5, [22, 0]]),
        // 3 · Les roues
        ...track('c', 168.5, [[14, 0], [8, 0.35], [10, 0.7], 4, [12, 0.7], [10, 0.35], [12, 0], 5.5, [16, 0]]),
        // 4 · La digue
        ground('dike-foot', 260, 10, 0),
        ground('dike', 270, 24, 6.2, { runnable: true, face: 6.2 }),
        // 5 · Le tuyau, puis l'arène à sol plat
        ground('pipe-floor', 294, 52, 0.6),
        { ...plank('pipe-roof', 306, 3.2, 14), kind: 'pipe' },
    ];
}

function harborRoute(): Platform[] {
    return [
        // 6 · Le récif : le canon part de reef-a, la houle mouille les pontons suivants.
        ground('reef-a', 346, 14, 0.6),
        ground('reef-b', 370, 20, 0.6),
        ...track('w', 390, [[10, 0.6, WET], 3, [10, 0.95, WET], 3.5, [10, 0.6, WET]]),
        // 7 · La grande houle
        ground('houle-foot', 426.5, 12, 0.6),
        ground('houle-cliff', 438.5, 22, 4.2),
        ground('houle-land', 477, 24, 0.6),
        // 8 · La marée montante
        ...track('r', 501, [[16, 0.6, WET], [10, 0.95, WET], 3, [14, 0.95, WET], [8, 0.6, WET], 4, [14, 0.6, WET]]),
        ...escapePlanks(),
        ground('flight', 580, 26, 0.6),
        ground('finish', 610, 24, 0.6),
    ];
}

// Les planches de la fuite ne repoussent jamais : une chute, et le point de contrôle les restaure.
function escapePlanks(): Platform[] {
    return [570, 572, 574, 576, 578].map((x, index) => plank(`esc-${index}`, x, 0.6, 2, { crumble: { delay: 0.5 } }));
}

// Routes facultatives : tout ce qui est au-dessus de la route principale se rejoint et se quitte librement.
function upperRoutes(): Platform[] {
    const bob = (phase: number) => ({ motion: { amplitude: 0.5, period: 4 * BEAT, phase } });
    return [
        ledge('bell-step', 13, 1.9, 4),
        ledge('bell-bridge', 20, 3.2, 10),
        ledge('pont-1', 95.5, 2.0, 3, bob(0)),
        ledge('pont-2', 99.4, 3.4, 3, bob(Math.PI / 2)),
        ledge('pont-3', 103, 2.4, 3.4, bob(Math.PI)),
        ledge('wheel-1', 180, 2.6, 7),
        ledge('wheel-2', 189, 4.0, 6),
        ledge('wheel-3', 197, 5.4, 7),
        ledge('dike-high', 276, 8.4, 6),
        ledge('reef-high', 380, 3.0, 7),
    ];
}

function tidesSprings(platforms: Platform[]): Spring[] {
    const on = (id: string, x: number, power: number, angle?: number): Spring => ({
        id,
        x,
        y: snapToGround(platforms, x, 0),
        w: 1.2,
        power,
        ...(angle === undefined ? {} : { angle }),
    });
    return [on('surge-cannon', 355, 21, 30), on('cliff-spring', 434, 17)];
}

function tidesUpdrafts(): Updraft[] {
    return [
        { id: 'geyser-ponton', x: 95, y: 0.4, w: 8.5, h: 6.5, lift: 26 },
        { id: 'draft-houle', x: 466, y: 2.4, w: 7, h: 6, lift: 26 },
    ];
}

function tidesHazards(platforms: Platform[]): Hazard[] {
    const thorn = (id: string, x: number, w = 1.4): Hazard => ({
        id,
        x,
        y: snapToGround(platforms, x + 0.7, 0),
        w,
        h: 0.55,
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
        thorn('thorns-quay', 56),
        thorn('thorns-ponton', 133),
        thorn('thorns-wheel', 210.5),
        jet('jet-wheel-1', 214.5, 0),
        jet('jet-wheel-2', 224, BEAT),
        jet('jet-wheel-3', 233, 0),
        jet('jet-dike-1', 281, 0),
        jet('jet-dike-2', 288, BEAT),
        thorn('thorns-reef', 381, 1.6),
        thorn('thorns-tide', 540),
        jet('jet-tide', 562, 0),
        thorn('thorns-flight', 592),
    ];
}

export function tides(): AuthoredLevel {
    const platforms = [...dockRoute(), ...harborRoute(), ...upperRoutes()];
    const checkpoints = [3, 66, 82, 130, 170, 205, 262, 296, 326, 348, 392, 428, 452, 502].map((x) => ({
        x,
        y: snapToGround(platforms, x, 0),
    }));
    return {
        platforms,
        pickups: tidesPickups(platforms),
        enemies: tidesEnemies(platforms),
        hazards: tidesHazards(platforms),
        springs: tidesSprings(platforms),
        updrafts: tidesUpdrafts(),
        gates: [{ id: 'gate-tide', x: 330, y: 0.6, w: 0.6, h: 6, foes: ['gate-c1', 'gate-r1'] }],
        chases: [{ id: 'tide', from: 503, to: 612, speed: 8.4, lead: 9 }],
        checkpoints,
        length: 620,
        events: tidesEvents(),
    };
}
