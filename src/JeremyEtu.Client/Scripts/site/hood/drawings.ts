// What the page shows of a course. The server writes the first state of these drawings in the page
// (tools/draw-hood.ts); the browser draws the next ones with the same functions.
import type { LevelData } from '../../immersive/course.ts';
import type { Pose } from '../../immersive/motion.ts';
import { progressPercent } from '../../immersive/progress.ts';
import type { Point } from '../../immersive/search.ts';
import { required } from '../../shared/required.ts';
import { bandsOf, drawCourse, outlineOf, viewBox, wholeCourse } from './plan.ts';
import type { View } from './plan.ts';
import { SCREENS } from './screens.ts';
import type { Run } from './screens.ts';
import { n, shape } from './shapes.ts';
import type { Shape } from './shapes.ts';
import { trace } from './trace.ts';
import type { Path, Search, Trial } from './trials.ts';
import { pathOf } from './trials.ts';

const lastOf = (points: readonly Point[]) => required(points.at(-1), 'end of a run');

export const within = ({ from, to }: View, x: number, room = 1) => x > from - room && x < to + room;
/** Side and place of a vehicle, a little larger than it is: it has to be found at first sight. */
export const vehicleOf = ({ mode, x, y, size, gravityDirection, rotation }: Pose) => ({
    d: outlineOf(mode, size * 1.2),
    transform: `translate(${n(x)} ${n(-y)}) rotate(${n(((-rotation * 180) / Math.PI) % 360)}) scale(1 ${gravityDirection})`,
});
export const percent = (value: number) => `${value} %`;

function drawTrial({ way, nodes, crashed }: Trial, index: number, view: View): Shape[] {
    let d = trace(way, nodes, view);
    const [x, y] = lastOf(way);
    if (crashed && within(view, x)) d += `M${n(x - 0.2)} ${n(-y - 0.2)}l.4 .4m0 -.4l-.4 .4`;
    return d ? [shape('path', { class: 'p-trial', 'data-trial': index, d })] : [];
}

function drawBand(level: LevelData, view: View, { trials }: Search, { points, nodes, poses }: Path) {
    const end = required(poses.at(-1), 'end of a run');
    const vehicle = { class: 'p-runner', ...vehicleOf(end), ...(within(view, end.x) ? {} : { hidden: '' }) };
    return shape(
        'div',
        { class: 'band' },
        shape(
            'svg',
            { viewBox: viewBox(view), 'aria-hidden': 'true' },
            ...drawCourse(level, view),
            shape('g', {}, ...trials.slice(0, -1).flatMap((trial, index) => drawTrial(trial, index, view))),
            shape('path', { class: 'p-way', d: trace(points, nodes, view) }),
            shape('path', vehicle)
        ),
        shape('span', {}, percent(Math.max(0, progressPercent(view.from, level.length))))
    );
}

/** The course in bands, every try that failed, and the way that the last one found. */
export function drawPlan(level: LevelData, search: Search) {
    const path = pathOf(search.course, search.button);
    return bandsOf(level).map((view) => drawBand(level, view, search, path));
}

/** Place of a point, in shares of the lane: its marks keep their shape when the lane is stretched. */
export const markAt = ({ from, to, bottom, top }: View, [x, y]: Point) => ({
    x: `${n(((x - from) / (to - from)) * 100)}%`,
    y: `${n(((top - y) / (top - bottom)) * 100)}%`,
});

/** The whole course on one line, stretched to the width of the page, with one run on it. */
export function drawLane(level: LevelData, { points, nodes, finished }: Run) {
    const view = wholeCourse(level);
    return shape(
        'svg',
        { class: 'lane', 'aria-hidden': 'true' },
        shape(
            'svg',
            { viewBox: viewBox(view), preserveAspectRatio: 'none' },
            ...drawCourse(level, view),
            shape('path', { class: 'p-way', d: trace(points, nodes) })
        ),
        shape(
            'svg',
            { class: 'mark', ...markAt(view, lastOf(points)) },
            shape('path', finished ? { class: 'p-runner', d: MARK } : { class: 'p-cross', d: CROSS })
        )
    );
}

export const MARK = 'M-4.5 -4.5h9v9h-9z';
export const CROSS = 'M-5 -5l10 10m0 -10l-10 10';

export const drawScreens = (level: LevelData, runs: readonly Run[]) =>
    runs.map((run, index) =>
        shape(
            'li',
            {},
            shape('span', {}, `${SCREENS[index]} Hz`),
            drawLane(level, run),
            shape('strong', {}, percent(run.percentage))
        )
    );
