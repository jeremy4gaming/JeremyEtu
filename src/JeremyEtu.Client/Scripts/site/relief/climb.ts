// The drawing of a career: one dune for each job, higher each time, and the rider on the last one. The page writes the
// jobs under it, in as many columns.
import { drawFigure, n } from './figure.ts';
import { DOTS, figureMarkup } from './markup.ts';

export const CLIMB = { width: 1200, height: 300 };
/** Height of the crests, from the top of the drawing. */
const CRESTS = [236, 196, 150, 98] as const;
const COLUMN = CLIMB.width / CRESTS.length;
/** How far a valley goes under the lower of its two crests. */
const DIP = 30;
const SCARF = [0.1, 0.2, 0.05, 0.22, 0.1];

export function climbMarkup() {
    const crests = CRESTS.map((y, index) => ({ x: COLUMN * (index + 0.5), y }));
    let sand = 'M-20 262';
    let from = { x: -20, y: 262 };
    for (const crest of crests) {
        const valley = { x: crest.x - COLUMN * 0.42, y: Math.min(Math.max(from.y, crest.y) + DIP, 278) };
        for (const to of [valley, crest]) {
            const half = (to.x - from.x) / 2;
            sand += `C${n(from.x + half)} ${n(from.y)} ${n(to.x - half)} ${n(to.y)} ${n(to.x)} ${n(to.y)}`;
            from = to;
        }
    }
    sand += `C${from.x + 70} ${from.y} ${from.x + 90} 168 ${CLIMB.width + 20} 176`;
    const top = crests.at(-1) ?? from;
    return [
        DOTS,
        `<circle class="r-disc" cx="${top.x + 62}" cy="${top.y + 4}" r="54"/>`,
        `<path class="r-mass" d="${sand}V${CLIMB.height}H-20Z"/>`,
        `<path class="r-loose" d="${sand}V${CLIMB.height}H-20Z"/>`,
        `<path class="r-axis" d="${crests.map(({ x, y }) => `M${x} ${y}V${CLIMB.height}`).join('')}"/>`,
        `<path class="r-sand" d="${sand}"/>`,
        ...crests.slice(0, -1).map(({ x, y }) => `<path class="climb-flag" d="M${x} ${y}V${y - 46}l26 8l-26 9"/>`),
        `<g transform="translate(${top.x} ${top.y}) scale(1.7)">${figureMarkup('', drawFigure({ crouch: 0, reach: 0.35, scarf: SCARF }))}</g>`,
    ].join('\n');
}
