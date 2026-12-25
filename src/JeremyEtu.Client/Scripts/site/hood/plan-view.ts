// The search of the robot on the page: the tries that failed stay on the plan, the one under way moves.
import type { LevelData } from '../../immersive/course.ts';
import { required } from '../../shared/required.ts';
import { find } from '../find.ts';
import { drawPlan, vehicleOf, within } from './drawings.ts';
import { bandsOf } from './plan.ts';
import type { View } from './plan.ts';
import { toElement } from './shapes.ts';
import { trace } from './trace.ts';
import { pathOf } from './trials.ts';
import type { Path, Search } from './trials.ts';

interface Band {
    view: View;
    way: Element;
    runner: Element;
}

export class PlanView {
    readonly #search: Search;
    readonly #bands: readonly Band[];
    /** Drawings of each try: two when it goes from one band to the next. */
    readonly #trials: readonly Element[][];
    /** Tries on the plan; the next one is under way. */
    #failed: number;
    #path: Path;

    constructor(root: Element, level: LevelData, search: Search) {
        const drawn = drawPlan(level, search).map((band) => toElement(band));
        root.replaceChildren(...drawn);
        this.#search = search;
        this.#failed = search.trials.length - 1;
        this.#path = pathOf(search.course, search.button);
        const views = bandsOf(level);
        this.#bands = drawn.map((band, index) => ({
            view: required(views[index], 'band'),
            way: find<Element>(band, '.p-way'),
            runner: find<Element>(band, '.p-runner'),
        }));
        this.#trials = search.trials.map(() => []);
        for (const drawing of root.querySelectorAll<SVGElement>('.p-trial')) {
            this.#trials[Number(drawing.dataset['trial'])]?.push(drawing);
        }
    }

    /** Shows the search at this moment, from 0 to 1. */
    draw(at: number) {
        const { trials, steps } = this.#search;
        const step = Math.round(at * steps);
        this.#keep(
            Math.max(
                trials.findLastIndex(({ before }) => before <= step),
                0
            )
        );
        const { firstStep, before } = required(trials[this.#failed], 'trial');
        const until = firstStep + step - before;
        const { points, nodes, poses } = this.#path;
        const pose = required(poses[until], 'step');
        const { d, transform } = vehicleOf(pose);
        for (const { view, way, runner } of this.#bands) {
            way.setAttribute('d', trace(points, nodes, { ...view, until }));
            runner.toggleAttribute('hidden', !within(view, pose.x));
            runner.setAttribute('d', d);
            runner.setAttribute('transform', transform);
        }
        return `Essai ${this.#failed + 1} sur ${trials.length}${at < 1 ? '' : ' : arrivé'}`;
    }

    #keep(failed: number) {
        if (failed === this.#failed) return;
        const [from, to] = [Math.min(failed, this.#failed), Math.max(failed, this.#failed)];
        for (const drawing of this.#trials.slice(from, to).flat()) {
            drawing.toggleAttribute('hidden', failed < this.#failed);
        }
        this.#failed = failed;
        this.#path = pathOf(this.#search.course, required(this.#search.trials[failed], 'trial').button);
    }
}
