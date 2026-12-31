// The drawing of the page that does not exist: the sand stops at the edge of the sheet, and the rider did not. The origin is
// that edge. The style sheet makes the rider fall, once.
import { drawFigure } from './figure.ts';
import { DOTS, figureMarkup } from './markup.ts';
import { arrow } from './sheet.ts';

/** Further than the left of any screen. */
const FAR = 4000;
const BOTTOM = 330;
/** Head first, in degrees. */
const TURNED = 152;
const RIDER = [74, 188] as const;
/** The scarf points at the sky, past the rider. */
const SCARF = [0.5, 0.25, 0.4, 0.15, 0.3].map((sway) => (TURNED - 90) * (Math.PI / 180) + sway + 0.45);

export function fallMarkup() {
    const sand = `M${-FAR} -34C-900 -60 -520 26 -300 6S-90 -22 0 0`;
    const cliff = 'L-5 38L3 74L-8 128L-2 190L-12 252L-6 400';
    const [x, y] = RIDER;
    return [
        DOTS,
        '<g class="r-origin">',
        `<path class="r-mass" d="${sand}${cliff}H${-FAR}Z"/>`,
        `<path class="r-loose" d="${sand}V34C-90 12 -190 62 -300 40S-900 -26 ${-FAR} 0Z"/>`,
        `<path class="r-sand" d="${sand}${cliff}"/>`,
        `<path class="r-arc" d="M0 -4C40 -26 70 40 ${x} ${y - 40}"/>`,
        `<path class="r-dim" d="M10 0H142M134 0V${BOTTOM}"/>`,
        `<path class="r-arrow" d="${arrow([134, 0], -Math.PI / 2)}${arrow([134, BOTTOM], Math.PI / 2)}"/>`,
        `<text class="r-height" x="134" y="${BOTTOM / 2}">404 m</text>`,
        `<g transform="translate(${x} ${y})"><g class="r-falling">${figureMarkup(
            `transform="rotate(${TURNED})"`,
            drawFigure({ crouch: 0, reach: 1, scarf: SCARF })
        )}</g></g>`,
        '</g>',
    ].join('\n');
}
