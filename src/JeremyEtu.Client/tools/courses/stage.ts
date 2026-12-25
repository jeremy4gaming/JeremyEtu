// The run that a course is built around. It is played with the rules of the game while the course is laid down before
// it; its presses are then played again early, then late, to see what room must be left.
import type { Bounds } from '../../Scripts/immersive/bounds.ts';
import { WORLD } from '../../Scripts/immersive/config.ts';
import {
    STEPS_PER_BEAT,
    boundsOf,
    copyPhysics,
    createPhysics,
    moveButton,
    stepRun,
    touch,
} from '../../Scripts/immersive/gameplay.ts';
import type { ObjectData, Physics, RaceObject } from '../../Scripts/immersive/gameplay.ts';
import { required } from '../../Scripts/shared/required.ts';
import { TAP_STEPS } from './rhythm.ts';
import { Space } from './space.ts';
import { RUNWAY, Terrain } from './terrain.ts';
import type { Box, Side } from './terrain.ts';

/** A place that a run takes. */
export interface Body extends Bounds {
    /** What it stands on. */
    ground: Side | null;
}

/** Where a run can be taken again. */
export interface Moment {
    physics: Physics;
    step: number;
}

export interface Point {
    x: number;
    y: number;
}

/** Another way: it takes a big coin, then comes back to the run. */
interface Detour {
    from: number;
    to: number;
    moves: readonly number[];
}

const BIG_COIN_SIZE = 1.2;
const COIN_SIZE = 0.6;
/** Units per beat, at most: how far a run has to look for objects. */
const TOP_SPEED = 9;
/** Half a cube jumps twice as fast, so it is played more exactly: this share of the leeway. */
const SMALL_LEEWAY = 0.7;
/** Steps after a press that show what it changes. */
const AFTERMATH = 5 * STEPS_PER_BEAT;

const copyOf = ({ physics, step }: Moment): Moment => ({ physics: copyPhysics(physics), step });

const sideOf = (gravityDirection: number): Side => (gravityDirection === 1 ? 1 : -1);

const tapsAt = (steps: readonly number[]) => steps.flatMap((step) => [step, step + TAP_STEPS]);

const boxAround = ({ x, y }: Point, size: number) => ({ x: x - size / 2, y: y - size / 2, width: size, height: size });

export class Stage {
    readonly terrain = new Terrain();
    readonly physics = createPhysics();
    /** Steps at which the button goes down, then up, in turn. */
    readonly button: number[] = [];
    step = 0;
    readonly #leeway: number;
    /** Where the vehicle is before each step. */
    readonly way: Point[] = [];
    readonly #moments: Moment[] = [];
    readonly #detours: Detour[] = [];
    /** The front of the vehicle when this step began: what it meets then may change its size. */
    #front = { step: -1, x: 0 };
    /** Steps at which a cube or a ball is tapped, and the end of the part where they are. */
    readonly #taps: { step: number; leeway: number; until: number }[] = [];

    constructor(leeway: number) {
        this.#leeway = leeway;
        this.terrain.lay(1, -RUNWAY, 0);
    }

    get side(): Side {
        return sideOf(this.physics.gravityDirection);
    }

    /** Steps by which a press may be early or late. */
    get leeway() {
        return this.physics.size < WORLD.cube ? Math.floor(this.#leeway * SMALL_LEEWAY) : this.#leeway;
    }

    /** Distance of a step. */
    get stride() {
        return this.physics.speed / STEPS_PER_BEAT;
    }

    moment = () => copyOf(this);

    /** The vehicle has just reached this, by the middle for a portal: it works from this very step. */
    meet(things: readonly ObjectData[], { y, width, height }: Omit<Box, 'x'>) {
        const { step } = this;
        if (this.#front.step !== step) this.#front = { step, x: boundsOf(this.physics).right - this.stride / 2 };
        const front = this.#front.x;
        const placed = things.map((data) => {
            const x = data.type.endsWith('Portal') ? front - width / 2 : front;
            return this.terrain.add(data, { x, y, width, height });
        });
        touch(this.physics, placed);
        const missed = placed.find((object) => !this.physics.used.has(object));
        if (missed) throw new Error(`The run is too far from this ${missed.data.type}`);
    }

    placeAt(step: number) {
        return step === this.step
            ? { x: this.physics.x, y: this.physics.y }
            : required(this.way[step], 'step of a run');
    }

    /** The run as it was at this step. */
    momentAt(step: number) {
        const from = required(
            this.#moments.findLast((moment) => moment.step <= step),
            'moment of a run'
        );
        return this.watch(from, this.button, step);
    }

    tap() {
        this.button.push(...tapsAt([this.step]));
        this.#taps.push({ step: this.step, leeway: this.leeway, until: Number.POSITIVE_INFINITY });
    }

    /** What comes next is not played by taps: nothing is rehearsed beyond this step. */
    endTaps() {
        for (const tap of this.#taps) tap.until = Math.min(tap.until, this.step);
    }

    advance(until: number) {
        this.#moments.push(this.moment());
        const alive = play(this, this.#objectsBefore(until), this.button, until, {
            before: ({ x, y }) => this.way.push({ x, y }),
        });
        if (!alive) throw new Error(`The run crashes at ${this.physics.x.toFixed(1)}, ${this.physics.y.toFixed(1)}`);
    }

    /** Where a run goes from a moment to a step, with this button; `alive` is false when something stops it. */
    watch(from: Moment, button: readonly number[], until: number) {
        const bodies: Body[] = [];
        const run = copyOf(from);
        const alive = play(run, this.#objectsBefore(until, run), button, until, {
            after({ x, y, size, grounded, gravityDirection }) {
                const half = size / 2;
                const ground = grounded ? sideOf(gravityDirection) : null;
                bodies.push({ left: x - half, right: x + half, bottom: y - half, top: y + half, ground });
            },
        });
        return { ...run, bodies, alive };
    }

    /** Small coins on the way of the vehicle. */
    addCoins(from: number, to: number, every: number) {
        for (let step = from + every; step < to; step += every) {
            this.terrain.add({ type: 'Coin' }, boxAround(this.placeAt(step), COIN_SIZE));
        }
    }

    /** The first step after this one that a ship does not fly. */
    landingAfter(step: number) {
        return this.#moments.find((moment) => moment.step > step && moment.physics.mode !== 'Ship')?.step ?? this.step;
    }

    /** A big coin, off the run: these moves of the button take it, then come back to the run. */
    addBigCoin(place: Point, detour: Detour) {
        this.#detours.push(detour);
        this.terrain.add({ type: 'BigCoin', value: this.#detours.length }, boxAround(place, BIG_COIN_SIZE));
    }

    /** The button that takes each big coin and still finishes. */
    detours = () =>
        this.#detours.map(({ from, to, moves }) => [
            ...this.button.filter((step) => step < from),
            ...moves,
            ...this.button.filter((step) => step >= to),
        ]);

    /** What is left by the run, by the ways to its coins, and by every run with a press early, or late. */
    rehearse() {
        const again = (from: number, button: readonly number[], until: number) =>
            this.watch(this.momentAt(from), button, until);
        const runs = [
            again(0, this.button, this.step),
            ...this.#detours.map(({ from, moves, to }) => again(from, moves, to)),
        ];
        const steps = this.#taps.map(({ step }) => step);
        for (const { step, leeway, until } of this.#taps) {
            for (const shift of [-leeway, leeway]) {
                const shifted = tapsAt(steps.map((tap) => (tap === step ? tap + shift : tap)));
                const run = again(Math.max(0, step - leeway), shifted, Math.min(until, this.step, step + AFTERMATH));
                if (!run.alive) throw new Error(`${placeInSong(step)}, a press moved by ${shift} steps crashes`);
                runs.push(run);
            }
        }
        return new Space(runs.map(({ bodies }) => bodies));
    }

    #objectsBefore(until: number, { physics: { x }, step }: Moment = this) {
        const end = x + ((until - step) / STEPS_PER_BEAT) * TOP_SPEED + 2;
        return this.terrain.placed.filter(({ bounds }) => bounds.right > x - 2 && bounds.left < end);
    }
}

export const placeInSong = (step: number) =>
    `bar ${Math.floor(step / STEPS_PER_BEAT / 4) + 1}, beat ${((step / STEPS_PER_BEAT) % 4) + 1}`;

function play(
    run: Moment,
    objects: readonly RaceObject[],
    button: readonly number[],
    until: number,
    { before, after }: { before?: (physics: Physics) => void; after?: (physics: Physics) => void }
) {
    let next = button.findIndex((step) => step >= run.step);
    for (; run.step < until; run.step += 1) {
        for (; button[next] === run.step; next += 1) moveButton(run.physics);
        before?.(run.physics);
        if (!stepRun(run.physics, objects)) return false;
        after?.(run.physics);
    }
    return true;
}
