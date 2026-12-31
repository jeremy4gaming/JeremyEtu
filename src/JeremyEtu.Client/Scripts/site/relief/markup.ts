// The first state of the drawing, as markup. The script finds its shapes by their data-part and moves them.
import { drawFigure, n } from './figure.ts';
import { LANDMARKS, standAt } from './landmarks.ts';
import { figureAngle } from './scene.ts';
import type { Scene } from './scene.ts';
import type { Figure } from './figure.ts';
import {
    LENGTH,
    PX,
    RIDGE_PERIOD,
    board,
    drawJump,
    drawRidge,
    drawSpeed,
    drawStretch,
    drawTrail,
    formatSpeed,
} from './sheet.ts';
import type { JumpDrawing, Label, Stretch, Survey } from './sheet.ts';

export const RIDGES = [
    { speed: 0.05, path: drawRidge(104, 0.4) },
    { speed: 0.12, path: drawRidge(58, 2.6) },
] as const;

const group = (attributes: string, content: string) => `<g ${attributes}>${content}</g>`;

const stretch = ({ mass, loose, posts, sand }: Stretch) =>
    `<path class="r-mass" d="${mass}"/><path class="r-loose" d="${loose}"/><path class="r-post" d="${posts}"/><path class="r-sand" d="${sand}"/>`;

const survey = ({ x, distance, altitude, slope }: Survey) =>
    group(
        `transform="translate(${n(x)})"`,
        `<path class="r-tick" d="M0 0V7"/><text y="20">${distance}</text><text y="43">${altitude}</text><text y="66">${slope}</text>`
    );

const label = (name: string, { x, y, text }: Label) => `<text class="${name}" x="${n(x)}" y="${n(y)}">${text}</text>`;

const jump = ({ arc, lines, arrows, length, height }: JumpDrawing) =>
    `<path class="r-arc" d="${arc}"/><path class="r-dim" d="${lines}"/><path class="r-arrow" d="${arrows}"/>` +
    label('r-length', length) +
    label('r-height', height);

/** The rider and the board, which move together. */
export const figureMarkup = (attributes: string, figure: Figure) =>
    group(
        `class="r-figure" ${attributes}`,
        `<path class="r-limb" data-part="legs" d="${figure.legs}"/><path class="r-limb" data-part="arms" d="${figure.arms}"/>` +
            `<path class="r-body" data-part="tunic" d="${figure.tunic}"/>` +
            `<circle class="r-body" data-part="hair" r="2.7" cx="${n(figure.hair[0])}" cy="${n(figure.hair[1])}"/>` +
            `<circle class="r-body" data-part="head" r="4.4" cx="${n(figure.head[0])}" cy="${n(figure.head[1])}"/>` +
            `<path class="r-scarf" data-part="scarf" d="${figure.scarf}"/>` +
            `<path class="r-board" d="M-21 -3.6Q-19 -1.4 -14 -1.4H13Q20 -1.4 23.5 -7"/>`
    );

/** The loose sand, dotted as on a geological section. */
export const DOTS =
    '<defs><pattern id="r-dots" width="46" height="38" patternUnits="userSpaceOnUse"><path class="r-dot" d="M3 5h0M14 2h0M25 8h0M37 4h0M9 14h0M20 17h0M31 13h0M43 16h0M4 24h0M15 27h0M27 23h0M38 26h0M10 34h0M22 35h0M33 33h0M44 32h0"/></pattern></defs>';

export function sceneMarkup(scene: Scene) {
    const { ride, flight, trail, camera } = scene;
    const here = Math.floor(ride.x / LENGTH);
    const stretches = [-2, -1, 0, 1, 2].map((offset) => drawStretch(ride.level, here + offset));
    const figure = drawFigure(scene);
    const speed = drawSpeed(ride);
    const [x, y] = board([ride.x, ride.y]);
    const ridges = RIDGES.map(
        ({ path, speed: pace }, index) =>
            `<path class="r-ridge" data-part="ridge-${index}" transform="translate(${n(-((x * pace) % RIDGE_PERIOD))})" d="${path}"/>`
    );
    const rider =
        `<path class="r-dim" data-part="speed" d="${speed.line}"/><path class="r-arrow" data-part="speed-head" d="${speed.head}"/>` +
        `<text class="r-value" data-part="speed-text" x="${n(speed.text[0])}" y="${n(speed.text[1])}">${formatSpeed(ride.speed)}</text>` +
        figureMarkup(`data-part="figure" transform="rotate(${n(figureAngle(scene))} 0 -14)"`, figure);
    return [
        DOTS,
        '<g class="r-sky"><g class="r-sun"><path class="r-disc" d="M-1 0A1 1 0 0 1 1 0Z"/><path class="r-axis" d="M0 -1.35V.3"/></g><path class="r-horizon" d="M-6000 0H6000"/></g>',
        group('class="r-back"', ridges.join('')),
        group(
            'class="r-origin"',
            group(
                `data-part="world" transform="translate(${n(-x)} ${n(camera * PX)})"`,
                LANDMARKS.map(({ id, distance, draw }) =>
                    group(`data-landmark="${id}" transform="${standAt(ride.level, ride.x, distance)}"`, draw())
                ).join('') +
                    group('data-part="stretches"', stretches.map((item) => group('', stretch(item))).join('')) +
                    group('data-part="jumps"', jump(drawJump(ride.level, flight))) +
                    `<path class="r-trail" data-part="trail" d="${drawTrail(trail)}"/>` +
                    group(`data-part="rider" transform="translate(${n(x)} ${n(y)})"`, rider)
            )
        ),
        group(
            'class="r-table"',
            '<rect class="r-table-ground" width="100%" height="100%"/><path class="r-rule" d="M0 0H6000M0 27H6000M0 50H6000"/>' +
                group(
                    'class="r-table-origin"',
                    group(
                        `data-part="surveys" transform="translate(${n(-x)})"`,
                        stretches.map(({ surveys }) => group('', surveys.map(survey).join(''))).join('')
                    )
                ) +
                '<g class="r-table-head"><rect class="r-table-ground" height="100%"/><path class="r-rule" d="M0 0V80"/><text y="20">Distance (m)</text><text y="43">Altitude (m)</text><text y="66">Pente</text></g>'
        ),
    ].join('\n');
}
