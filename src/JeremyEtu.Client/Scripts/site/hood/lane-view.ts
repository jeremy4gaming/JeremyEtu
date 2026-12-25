// A run on its line, at any moment.
import type { LevelData } from '../../immersive/course.ts';
import { progressPercent } from '../../immersive/progress.ts';
import { find } from '../find.ts';
import { CROSS, MARK, drawScreens, markAt, percent } from './drawings.ts';
import { wholeCourse } from './plan.ts';
import type { View } from './plan.ts';
import { secondsOf, stateAt } from './screens.ts';
import type { Run } from './screens.ts';
import { toElement } from './shapes.ts';
import { trace } from './trace.ts';

class LaneView {
    readonly #length: number;
    readonly #view: View;
    readonly #run: Run;
    readonly #way: Element;
    readonly #mark: Element;
    readonly #sign: Element;

    constructor(lane: Element, level: LevelData, run: Run) {
        this.#length = level.length;
        this.#view = wholeCourse(level);
        this.#run = run;
        this.#way = find<Element>(lane, '.p-way');
        this.#mark = find<Element>(lane, '.mark');
        this.#sign = find<Element>(this.#mark, 'path');
    }

    /** Shows the run `seconds` after its start, and gives the share of the course that is behind the runner. */
    show(seconds: number) {
        const { index, point, crashed } = stateAt(this.#run, seconds);
        this.#way.setAttribute('d', trace(this.#run.points, this.#run.nodes, { until: index }));
        const { x, y } = markAt(this.#view, point);
        this.#mark.setAttribute('x', x);
        this.#mark.setAttribute('y', y);
        this.#sign.setAttribute('class', crashed ? 'p-cross' : 'p-runner');
        this.#sign.setAttribute('d', crashed ? CROSS : MARK);
        return progressPercent(point[0], this.#length);
    }
}

/** The six screens side by side. */
export class ScreensView {
    readonly #lanes: readonly { lane: LaneView; share: Element }[];
    readonly #seconds: number;
    readonly #arrived: number;

    constructor(root: Element, level: LevelData, runs: readonly Run[]) {
        const lines = drawScreens(level, runs).map((line) => toElement(line));
        root.replaceChildren(...lines);
        this.#lanes = runs.flatMap((run, index) => {
            const line = lines[index];
            return line ? [{ lane: new LaneView(line, level, run), share: find<Element>(line, 'strong') }] : [];
        });
        this.#seconds = Math.max(...runs.map(secondsOf));
        this.#arrived = runs.filter(({ finished }) => finished).length;
    }

    draw(at: number) {
        const seconds = at * this.#seconds;
        for (const { lane, share } of this.#lanes) share.textContent = percent(lane.show(seconds));
        if (at < 1) return `${seconds.toFixed(1).replace('.', ',')} s`;
        return `${this.#arrived} écran${this.#arrived > 1 ? 's' : ''} sur ${this.#lanes.length} à l’arrivée`;
    }
}
