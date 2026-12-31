// The end of the way down: the drawing takes depth. The first image is the section that the sheet shows, line for line;
// then the camera turns around the rider, the sand spreads towards the reader, and the ink becomes a desert.
import { terrainHeight } from '../../journey/terrain.ts';
import type { Level } from '../../journey/terrain.ts';
import { RIDER_FOOT } from '../../journey/world-sequence.ts';
import { clamp01, lerp, smooth, smoothstep } from '../../shared/math.ts';
import { required } from '../../shared/required.ts';
import { drawFigure } from './figure.ts';
import { figureAngle } from './scene.ts';
import type { Scene } from './scene.ts';
import { PX } from './sheet.ts';

type Rgb = readonly [red: number, green: number, blue: number];

/** Where the sheet has its rider, in pixels, and its scale. */
export interface Frame {
    readonly width: number;
    readonly height: number;
    readonly x: number;
    readonly y: number;
    readonly scale: number;
}

const DAY = { lit: [238, 154, 104], shade: [138, 58, 48], top: [34, 88, 150], low: [255, 219, 180] } as const;
const NIGHT = { lit: [92, 106, 172], shade: [14, 19, 44], top: [6, 10, 26], low: [64, 52, 104] } as const;

/** Metres between two lines of the grid, and how far it goes from the rider. */
const CELL = 2.5;
const BEHIND = 30;
const AHEAD = 165;
const NEAR = 42;
const FAR = 112;
const SHADES = 24;
const HAZES = 10;
/** Radians: the rider is a flat figure, so the camera stops before it is right behind. */
const YAW = 1.06;
const PITCH = 0.24;
/** From so far, the first image has no perspective. */
const AWAY = 500;
const CLOSE = 15;
const LIGHT = [-0.42, 0.62, -0.66] as const;

const mix = (from: Rgb, to: Rgb, share: number): Rgb => [
    lerp(from[0], to[0], share),
    lerp(from[1], to[1], share),
    lerp(from[2], to[2], share),
];
const css = ([red, green, blue]: Rgb) => `rgb(${Math.round(red)} ${Math.round(green)} ${Math.round(blue)})`;
const read = (value: string): Rgb => {
    const [red = 0, green = 0, blue = 0] = (value.match(/[\d.]+/g) ?? []).map(Number);
    return [red, green, blue];
};

/** The colours of the sheet, as the style sheet gives them for the theme on screen. */
function inksOf(svg: SVGSVGElement) {
    const of = (selector: string) => getComputedStyle(required(svg.querySelector(selector), selector));
    const paper = read(getComputedStyle(document.documentElement).backgroundColor);
    return {
        paper,
        ground: read(of('.r-mass').fill),
        ink: read(of('.r-sand').stroke),
        sun: read(of('.r-disc').fill),
        desert: paper[0] > 128 ? DAY : NIGHT,
    };
}

export class DepthView {
    readonly #canvas: HTMLCanvasElement;
    readonly #pen: CanvasRenderingContext2D;
    readonly #svg: SVGSVGElement;
    readonly #heights = new Map<number, number>();
    #inks: ReturnType<typeof inksOf>;

    constructor(canvas: HTMLCanvasElement, svg: SVGSVGElement) {
        this.#canvas = canvas;
        this.#svg = svg;
        this.#pen = required(canvas.getContext('2d', { alpha: false }), 'canvas');
        this.#inks = inksOf(svg);
    }

    /** After a change of size or of theme. */
    refresh({ width, height }: Frame) {
        const density = Math.min(devicePixelRatio, 1.5);
        this.#canvas.width = Math.round(width * density);
        this.#canvas.height = Math.round(height * density);
        this.#pen.setTransform(density, 0, 0, density, 0, 0);
        this.#inks = inksOf(this.#svg);
    }

    /** `turn` goes from 0, the section, to 1, the desert. */
    draw(scene: Scene, frame: Frame, turn: number) {
        const pen = this.#pen;
        const { paper, ground, ink, sun, desert } = this.#inks;
        const { width, height } = frame;
        const orbit = smooth(turn);
        const colour = smoothstep(turn, 0.45, 1);
        const spread = smoothstep(turn, 0.02, 0.6);

        const sky = pen.createLinearGradient(0, 0, 0, height * 0.62);
        sky.addColorStop(0, css(mix(paper, desert.top, colour)));
        sky.addColorStop(1, css(mix(paper, desert.low, colour)));
        pen.fillStyle = sky;
        pen.fillRect(0, 0, width, height);
        this.#drawSun(frame, turn, css(mix(sun, desert.low, colour * 0.15)));

        // The camera comes closer while its lens opens: the rider keeps its size, the desert gets deep.
        const distance = AWAY * (CLOSE / AWAY) ** smooth(clamp01(turn * 1.15));
        const scale = frame.scale * lerp(1, 1.5, orbit);
        const yaw = YAW * orbit;
        const pitch = PITCH * orbit;
        const [sinYaw, cosYaw, sinPitch, cosPitch] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
        const centreX = lerp(frame.x, width * (width < 700 ? 0.5 : 0.62), orbit);
        const centreY = lerp(frame.y, height * 0.72, orbit);
        const { ride, camera } = scene;
        const project = (x: number, y: number, z: number) => {
            const ahead = (x - ride.x) * sinYaw + z * cosYaw;
            const across = (x - ride.x) * cosYaw - z * sinYaw;
            const up = y - camera;
            const depth = distance + ahead * cosPitch - up * sinPitch;
            const size = (scale * distance) / Math.max(depth, 0.1);
            return { x: centreX + across * size, y: centreY - (up * cosPitch + ahead * sinPitch) * size, depth, size };
        };

        const land = (x: number, z: number) => this.#height(ride.level, x, z, spread);
        const first = Math.floor((ride.x - BEHIND - (frame.x / frame.scale) * (1 - orbit)) / CELL);
        const last = Math.ceil((ride.x + AHEAD) / CELL);
        const front = -Math.round(NEAR / CELL);
        const back = Math.round((FAR * spread) / CELL) + 1;
        const zOf = (row: number) => (row < 0 ? row * CELL * spread : row * CELL);
        const from = spread < 0.01 ? 0 : front;

        const palette = this.#palette(colour, ground, desert);
        const lines = 0.5 * (1 - colour * 0.86) * smoothstep(turn, 0, 0.12);
        const rows = back - from + 1;
        const grid = Array.from({ length: (last - first + 1) * rows }, (_, index) => {
            const x = (first + Math.floor(index / rows)) * CELL;
            const z = zOf(from + (index % rows));
            const y = land(x, z);
            return { ...project(x, y, z), height: y };
        });
        // Closer than the first cells, right under the reader.
        pen.fillStyle = required(palette[Math.round(SHADES * 0.55)], 'shade');
        pen.fillRect(0, height * 0.8, width, height * 0.2);
        pen.lineWidth = 1;
        pen.lineJoin = 'round';
        // From the furthest cell to the nearest: each one hides what is behind it.
        for (let column = last - first - 1; column >= 0; column--) {
            for (let row = rows - 2; row >= 0; row--) {
                const a = required(grid[column * rows + row], 'corner');
                const b = required(grid[(column + 1) * rows + row], 'corner');
                const c = required(grid[(column + 1) * rows + row + 1], 'corner');
                const d = required(grid[column * rows + row + 1], 'corner');
                if (Math.min(a.depth, b.depth, c.depth, d.depth) < 1.5) continue;
                if (Math.max(a.x, b.x, c.x, d.x) < 0 || Math.min(a.x, b.x, c.x, d.x) > width) continue;
                const slopeX = (b.height - a.height + c.height - d.height) / (2 * CELL);
                const slopeZ = (d.height - a.height + c.height - b.height) / (2 * CELL);
                const facing = (-slopeX * LIGHT[0] + LIGHT[1] - slopeZ * LIGHT[2]) / Math.hypot(slopeX, 1, slopeZ);
                const shade = Math.round(clamp01(0.08 + facing * 0.92) * (SHADES - 1));
                const haze = Math.round(clamp01((a.depth - distance - 20) / 150) * (HAZES - 1));
                const fill = required(palette[haze * SHADES + shade], 'shade');
                pen.beginPath();
                pen.moveTo(a.x, a.y);
                pen.lineTo(b.x, b.y);
                pen.lineTo(c.x, c.y);
                pen.lineTo(d.x, d.y);
                pen.closePath();
                pen.fillStyle = fill;
                pen.fill();
                pen.strokeStyle = fill;
                pen.stroke();
                if (lines > 0.02) {
                    pen.strokeStyle = css(ink);
                    pen.globalAlpha = lines * (1 - haze / HAZES);
                    pen.stroke();
                    pen.globalAlpha = 1;
                }
            }
        }
        this.#drawSection(frame, turn, (x) => project(x, land(x, zOf(from)), zOf(from)), ride.x);
        this.#drawRider(scene, project(ride.x, ride.y - RIDER_FOOT, 0), orbit);
    }

    /** The cut of the sheet: its line, and the mass of sand under it. It leaves with the camera. */
    #drawSection(
        frame: Frame,
        turn: number,
        edge: (x: number) => { x: number; y: number; depth: number },
        middle: number
    ) {
        const pen = this.#pen;
        const { ground, ink } = this.#inks;
        const share = 1 - smoothstep(turn, 0.1, 0.42);
        if (share <= 0) return;
        const reach = Math.max(frame.x, frame.width - frame.x) / frame.scale + 4;
        const line = new Path2D();
        let started = false;
        for (let x = middle - reach; x <= middle + reach; x += 1) {
            const point = edge(x);
            if (point.depth < 1.5) continue;
            if (started) line.lineTo(point.x, point.y);
            else line.moveTo(point.x, point.y);
            started = true;
        }
        pen.globalAlpha = share;
        const mass = new Path2D(line);
        mass.lineTo(frame.width + 200, frame.height + 400);
        mass.lineTo(-200, frame.height + 400);
        mass.closePath();
        pen.fillStyle = css(ground);
        pen.fill(mass);
        pen.strokeStyle = css(ink);
        pen.lineWidth = 2.6;
        pen.stroke(line);
        pen.globalAlpha = 1;
    }

    #drawSun({ width, height }: Frame, turn: number, colour: string) {
        const orbit = smooth(turn);
        const open = smoothstep(turn, 0, 0.1) / 2;
        const pen = this.#pen;
        const box = required(this.#svg.querySelector('.r-disc'), 'sun').getBoundingClientRect();
        const frame = this.#svg.getBoundingClientRect();
        const radius = lerp(box.width / 2, Math.min(width, height) * 0.13, orbit);
        const left = lerp(box.left - frame.left + box.width / 2, width * (width < 700 ? 0.74 : 0.8), orbit);
        const top = lerp(box.bottom - frame.top, height * 0.36, orbit);
        pen.fillStyle = colour;
        pen.beginPath();
        // Half a disc on the sheet, a whole one in the sky.
        pen.arc(left, top, radius, Math.PI * (1 - open), Math.PI * (2 + open));
        pen.fill();
    }

    #drawRider(scene: Scene, foot: { x: number; y: number; size: number }, orbit: number) {
        const pen = this.#pen;
        const { ink, sun } = this.#inks;
        const { legs, arms, tunic, scarf, head, hair } = drawFigure(scene);
        const size = (foot.size / PX) * 1.3;
        const cloth = css(ink);
        pen.save();
        pen.translate(foot.x, foot.y);
        pen.fillStyle = cloth;
        pen.globalAlpha = 0.28 * orbit;
        pen.beginPath();
        pen.ellipse(-10 * orbit * size, 2, 24 * size, 5 * size, 0, 0, Math.PI * 2);
        pen.fill();
        pen.globalAlpha = 1;
        pen.scale(size * lerp(1, 0.82, orbit), size);
        pen.translate(0, -14);
        pen.rotate((figureAngle(scene) * Math.PI) / 180);
        pen.translate(0, 14);
        pen.lineCap = 'round';
        pen.lineJoin = 'round';
        pen.strokeStyle = cloth;
        pen.lineWidth = 2.8;
        pen.stroke(new Path2D(`${legs}${arms}M-21 -3.6Q-19 -1.4 -14 -1.4H13Q20 -1.4 23.5 -7`));
        pen.fill(new Path2D(tunic));
        for (const [[x, y], radius] of [
            [head, 5.2],
            [hair, 3.5],
        ] as const) {
            pen.beginPath();
            pen.arc(x, y, radius, 0, Math.PI * 2);
            pen.fill();
        }
        pen.strokeStyle = css(sun);
        pen.lineWidth = 3.4;
        pen.stroke(new Path2D(scarf));
        pen.restore();
    }

    #palette(colour: number, ground: Rgb, { lit, shade, low }: typeof DAY | typeof NIGHT) {
        return Array.from({ length: SHADES * HAZES }, (_, index) => {
            const light = (index % SHADES) / (SHADES - 1);
            const haze = Math.floor(index / SHADES) / (HAZES - 1);
            const sand = mix(shade, lit, light);
            // Before the colours come, a little of the light already shows the shape of the dunes.
            const plain = mix(ground, this.#inks.paper, light * 0.6);
            return css(mix(mix(plain, sand, colour), low, haze * 0.75 * colour));
        });
    }

    /** The dunes of the section, drawn out in depth, then bent and joined by others. */
    #height(level: Level, x: number, z: number, spread: number) {
        const along = this.#section(level, x + spread * (0.3 * z + 4 * Math.sin(z * 0.08)));
        const apart = spread * (1 - Math.exp((-z * z) / 160));
        const hills = 2.6 * Math.sin(z * 0.12 + x * 0.045) + 1.6 * Math.sin(x * 0.1 - z * 0.06);
        const range = 15 * smoothstep(z, 45, 105) * (0.55 + 0.45 * Math.sin(x * 0.035 + z * 0.03));
        return along + apart * (hills + range);
    }

    #section(level: Level, x: number) {
        const before = Math.floor(x);
        return lerp(this.#known(level, before), this.#known(level, before + 1), x - before);
    }

    #known(level: Level, x: number) {
        let height = this.#heights.get(x);
        if (height === undefined) {
            height = terrainHeight(level, x);
            this.#heights.set(x, height);
        }
        return height;
    }
}
