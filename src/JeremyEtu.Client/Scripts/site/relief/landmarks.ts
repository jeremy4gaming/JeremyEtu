// What stands along the way down the home page: each project, drawn with the ink of the sheet. Units are pixels, y points
// down, and the origin is on the sand, which covers the foot of every landmark.
import { terrainHeight } from '../../journey/terrain.ts';
import type { Level } from '../../journey/terrain.ts';
import { TURN } from '../../shared/math.ts';
import { at, n } from './figure.ts';
import type { Vec } from './figure.ts';
import { PX, arrow } from './sheet.ts';

/** The projects in the order of the page, and how far each one is from the start, in metres. */
export const LANDMARKS = [
    { id: 'echo', distance: 75, draw: drawArena },
    { id: 'immersive', distance: 145, draw: drawCity },
    { id: 'atelier', distance: 215, draw: drawWorkshop },
    { id: 'capot', distance: 285, draw: drawGears },
] as const;

/** On the lowest sand around it, for a way that starts at `start`. */
export function standAt(level: Level, start: number, distance: number) {
    const x = start + distance;
    const sand = Math.min(...[-7, -4, 0, 4, 7].map((side) => terrainHeight(level, x + side)));
    return `translate(${n(x * PX)} ${n(-sand * PX)})`;
}

const polar = (radius: number, angle: number): Vec => [Math.cos(angle) * radius, Math.sin(angle) * radius];
const path = (kind: string, d: string) => `<path class="${kind}" d="${d}"/>`;
const ring = (kind: string, radius: number, [x, y]: Vec = [0, 0]) =>
    `<circle class="${kind}" cx="${n(x)}" cy="${n(y)}" r="${n(radius)}"/>`;
const place = ([x, y]: Vec, content: string) => `<g transform="translate(${n(x)} ${n(y)})">${content}</g>`;
/** Turns while the rider advances: `pace` degrees a metre. */
const turning = (pace: number, content: string) => `<g data-turn="${pace}">${content}</g>`;
const note = (x: number, y: number, text: string) => `<text class="l-note" x="${n(x)}" y="${n(y)}">${text}</text>`;

/** Echo: the stone arch of the arena, its flags and its water wheel. */
function drawArena() {
    const outer = 128;
    const inner = 94;
    const centre: Vec = [-40, -122];
    const joints = Array.from({ length: 10 }, (_, index) => {
        const angle = Math.PI + (index * Math.PI) / 9;
        return `M${at(polar(inner, angle))}L${at(polar(outer, angle))}`;
    }).join('');
    const courses = [40, 80, 120].map((y) => `M${-outer} ${y}H${-inner}M${inner} ${y}H${outer}`).join('');
    const arch =
        path(
            'l-shape',
            `M${-outer} 190V0A${outer} ${outer} 0 0 1 ${outer} 0V190H${inner}V0A${inner} ${inner} 0 0 0 ${-inner} 0V190Z`
        ) + path('l-thin', joints + courses);
    const flags = Array.from({ length: 9 }, (_, index) => {
        const t = (index + 0.5) / 9;
        const x = -inner + 2 * inner * t;
        const y = -30 + 4 * 34 * t * (1 - t);
        return `M${n(x - 7)} ${n(y)}L${n(x + 7)} ${n(y)}L${n(x)} ${n(y + 16)}Z`;
    });
    const rope = path('l-thin', `M${-inner} -30Q0 38 ${inner} -30`);
    const garland =
        rope +
        path('l-sun', flags.filter((_, index) => index % 2 === 0).join('')) +
        path('l-ink', flags.filter((_, index) => index % 2 === 1).join(''));
    const bell = path('l-shape', 'M-16 44Q-15 18 0 14Q15 18 16 44Z') + ring('l-ink', 4, [0, 49]);
    const spokes = Array.from({ length: 12 }, (_, index) => {
        const angle = (index * TURN) / 12;
        const [x, y] = polar(82, angle);
        const [across, along] = polar(9, angle + TURN / 4);
        return `M0 0L${at([x, y])}M${n(x - across)} ${n(y - along)}L${n(x + across)} ${n(y + along)}`;
    }).join('');
    const wheel = turning(9, ring('l-shape', 74) + ring('l-line', 60) + path('l-line', spokes) + ring('l-ink', 7));
    return place(centre, arch + garland + bell) + place([158, -62], wheel);
}

/** Immersive: the city, its spikes, and the cube on its way. */
function drawCity() {
    const towers = [
        [-170, 52, 120],
        [-118, 44, 190],
        [-74, 60, 150],
        [-14, 46, 250],
        [32, 58, 176],
        [90, 40, 220],
        [130, 54, 134],
    ] as const;
    const blocks = towers.map(([x, width, height]) => `M${x} 80V${-height}H${x + width}V80Z`).join('');
    const windows = towers
        .flatMap(([x, width, height], tower) =>
            Array.from({ length: Math.floor((height - 24) / 20) }, (_, floor) =>
                Array.from({ length: Math.floor((width - 12) / 12) }, (__, column) =>
                    // Some rooms are dark, always the same ones.
                    (tower * 7 + floor * 5 + column * 3) % 4 === 0
                        ? ''
                        : `M${x + 9 + column * 12} ${-height + 14 + floor * 20}v8`
                )
            )
        )
        .flat()
        .join('');
    const spikes = [-60, -44, -28, 84, 100].map((x) => `M${x - 8} 24L${x} -26L${x + 8} 24Z`).join('');
    const jump = path('l-jump', 'M-128 -34Q-44 -150 40 -34');
    const cube = turning(
        6,
        path('l-sun', 'M-15 -15H15V15H-15Z') + path('l-paper', 'M-7 -5h4v5h-4zM3 -5h4v5h-4zM-7 4H7v3H-7z')
    );
    return path('l-shape', blocks) + path('l-window', windows) + path('l-ink', spikes) + jump + place([-44, -92], cube);
}

/** The drawing workshop: a part with its dimensions, and the compass that draws it. */
function drawWorkshop() {
    const part = 'M-150 -250H60V-140L-10 -40H-88V-128H-150Z';
    const lines =
        'M-150 -258V-284M60 -258V-284M-150 -276H60M68 -250H94M68 -140H94M86 -250V-140M-88 -30V-10M-10 -30V-10M-88 -18H-10';
    const arrows =
        arrow([-150, -276], Math.PI) +
        arrow([60, -276], 0) +
        arrow([86, -250], -TURN / 4) +
        arrow([86, -140], TURN / 4) +
        arrow([-88, -18], Math.PI) +
        arrow([-10, -18], 0);
    const corners = [
        [-150, -250],
        [60, -250],
        [60, -140],
        [-10, -40],
        [-88, -40],
        [-88, -128],
        [-150, -128],
    ] as const;
    const compass =
        path('l-shape', 'M-5 0L-34 236L-41 262L-40 234L-14 -4ZM5 0L46 220L58 252L38 226L12 -6Z') +
        ring('l-shape', 16) +
        ring('l-ink', 5) +
        path('l-line', 'M0 -16V-40M-7 -40H7');
    return (
        path('l-shape', 'M-160 90V-6H-154V90ZM98 90V-6H104V90Z') +
        path('l-shape', part) +
        path('l-thin', lines) +
        path('l-ink', arrows) +
        corners.map((corner) => ring('l-dot', 5, corner)).join('') +
        note(-45, -284, '210') +
        place([146, -226], compass)
    );
}

/** A gear of teeth of the same size, so that any two of them mesh. */
function gear(teeth: number) {
    const radius = teeth * 6;
    const outline = Array.from({ length: teeth }, (_, index) => {
        const tooth = (index * TURN) / teeth;
        const step = TURN / teeth;
        return [
            polar(radius - 8, tooth - step * 0.3),
            polar(radius + 7, tooth - step * 0.15),
            polar(radius + 7, tooth + step * 0.15),
            polar(radius - 8, tooth + step * 0.3),
        ];
    }).flat();
    const holes = Array.from({ length: 5 }, (_, index) =>
        ring('l-paper-line', radius * 0.17, polar(radius * 0.56, (index * TURN) / 5))
    ).join('');
    return path('l-shape', `M${outline.map(at).join('L')}Z`) + holes + ring('l-ink', 6);
}

/** Under the bonnet: the gears of the site, and the robot that walks on them. */
function drawGears() {
    const small = 11;
    const big = 18;
    const reach = (small + big) * 6;
    const wheel = (teeth: number, centre: Vec, way: number, phase = 0) =>
        place(centre, turning((way * 60) / teeth, `<g transform="rotate(${n(phase)})">${gear(teeth)}</g>`));
    const [x, y] = polar(reach, -0.42);
    const [x2, y2] = polar(reach, Math.PI + 0.3);
    const meshed = (angle: number) => (angle * 360) / TURN + 180 + 180 / small + ((angle * 360) / TURN) * (big / small);
    const robot =
        path('l-line', 'M0 -52V-66M-9 -12L-13 0M9 -12L13 0') +
        ring('l-sun', 5, [0, -70]) +
        path('l-shape', 'M-22 -52H22V-12H-22Z') +
        path('l-ink', 'M-12 -40h7v9h-7zM5 -40h7v9h-7z') +
        path('l-line', 'M-8 -21H8');
    const hub: Vec = [-10, -86];
    return (
        wheel(small, [hub[0] + x, hub[1] + y], -1, meshed(-0.42)) +
        wheel(small, [hub[0] + x2, hub[1] + y2], -1, meshed(Math.PI + 0.3)) +
        wheel(big, hub, 1) +
        place([hub[0], hub[1] - big * 6 - 7], robot)
    );
}
