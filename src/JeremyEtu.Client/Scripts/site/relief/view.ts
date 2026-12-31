// Moves the shapes that the page already holds. Nothing is created from text: a missing length of relief or a
// new jump is a copy of a shape that is there, so the page can forbid HTML built by scripts.
import { required } from '../../shared/required.ts';
import { find } from '../find.ts';
import type { Frame } from './depth.ts';
import { drawFigure, n } from './figure.ts';
import { LANDMARKS, standAt } from './landmarks.ts';
import { RIDGES } from './markup.ts';
import { figureAngle } from './scene.ts';
import type { Scene } from './scene.ts';
import { LENGTH, PX, RIDGE_PERIOD, board, drawJump, drawSpeed, drawStretch, drawTrail, formatSpeed } from './sheet.ts';
import type { Label } from './sheet.ts';

const set = (element: Element, attributes: Record<string, string>) => {
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
};

interface Slot {
    index: number;
    relief: Element;
    surveys: Element;
}

export class ReliefView {
    readonly #svg: SVGSVGElement;
    readonly #scene: Scene;
    readonly #slots: Slot[] = [];
    readonly #parts = new Map<string, Element>();
    #from = 0;
    #to = 0;
    #speedShown = -1;
    readonly #wheels: readonly SVGElement[];
    /** Where the way down starts, in metres. */
    #start = 0;
    /** What a drawing in depth has to match. */
    frame: Frame = { width: 0, height: 0, x: 0, y: 0, scale: PX };

    constructor(svg: SVGSVGElement, scene: Scene) {
        this.#svg = svg;
        this.#scene = scene;
        const here = Math.floor(scene.ride.x / LENGTH) - 2;
        const surveys = [...this.#part('surveys').children];
        for (const [offset, relief] of [...this.#part('stretches').children].entries()) {
            this.#slots.push({ index: here + offset, relief, surveys: required(surveys[offset], 'surveys') });
        }
        this.#wheels = [...svg.querySelectorAll<SVGElement>('[data-turn]')];
        this.resize();
    }

    /** Moves the landmarks along: the way down starts wherever the game was left. */
    startAt(x: number) {
        this.#start = x;
        for (const { id, distance } of LANDMARKS) {
            const landmark = find<SVGElement>(this.#svg, `[data-landmark="${id}"]`);
            set(landmark, { transform: standAt(this.#scene.ride.level, x, distance) });
        }
    }

    /** How far the sheet shows, in metres on each side of the rider: both come from the style sheet. */
    resize() {
        const { width, height, left, top } = this.#svg.getBoundingClientRect();
        const origin = find<SVGGElement>(this.#svg, '.r-origin').getScreenCTM();
        const metre = PX * (origin?.a ?? 1);
        this.frame = { width, height, x: (origin?.e ?? 0) - left, y: (origin?.f ?? 0) - top, scale: metre };
        this.#from = ((origin?.e ?? 0) - left) / metre;
        this.#to = (left + width - (origin?.e ?? 0)) / metre;
        while (this.#slots.length < (this.#from + this.#to) / LENGTH + 2) this.#addSlot();
    }

    /** `down` is the way down the page: no jump to measure there. */
    draw(down = false) {
        const { ride, camera } = this.#scene;
        const [x, y] = board([ride.x, ride.y]);
        this.#fill();
        this.#move('world', `translate(${n(-x)} ${n(camera * PX)})`);
        this.#move('surveys', `translate(${n(-x)})`);
        this.#move('rider', `translate(${n(x)} ${n(y)})`);
        for (const [index, { speed }] of RIDGES.entries()) {
            this.#move(`ridge-${index}`, `translate(${n(-((x * speed) % RIDGE_PERIOD))})`);
        }
        this.#drawFigure();
        this.#drawSpeed();
        const trail = this.#part('trail');
        // Once landed, the jump and its dimensions leave the sheet: the style sheet fades them out.
        for (const drawn of [trail, this.#part('jumps')]) drawn.classList.toggle('is-over', down || ride.grounded);
        for (const part of ['speed', 'speed-head', 'speed-text']) {
            this.#part(part).classList.toggle('is-over', down && ride.speed < 6);
        }
        if (down) this.#turnWheels(ride.x - this.#start);
        else if (!ride.grounded) set(trail, { d: drawTrail(this.#scene.trail) });
    }

    /** The arc and the dimensions of the jump that starts: all known from its first step. */
    drawJump() {
        const jump = drawJump(this.#scene.ride.level, this.#scene.flight);
        const [arc, lines, arrows, length, height] = this.#part('jumps').children;
        set(required(arc, 'arc'), { d: jump.arc });
        set(required(lines, 'lines'), { d: jump.lines });
        set(required(arrows, 'arrows'), { d: jump.arrows });
        this.#write(required(length, 'length'), jump.length);
        this.#write(required(height, 'height'), jump.height);
    }

    #drawFigure() {
        const { legs, arms, tunic, scarf, head, hair } = drawFigure(this.#scene);
        for (const [name, d] of Object.entries({ legs, arms, tunic, scarf })) set(this.#part(name), { d });
        set(this.#part('head'), { cx: n(head[0]), cy: n(head[1]) });
        set(this.#part('hair'), { cx: n(hair[0]), cy: n(hair[1]) });
        const turn = `rotate(${n(figureAngle(this.#scene))} 0 -14)`;
        this.#move('figure', this.#scene.facing > 0 ? turn : `${turn} scale(-1 1)`);
    }

    #turnWheels(distance: number) {
        for (const wheel of this.#wheels) {
            set(wheel, { transform: `rotate(${n((distance * Number(wheel.dataset['turn'])) % 360)})` });
        }
    }

    #drawSpeed() {
        const { ride, time } = this.#scene;
        const { line, head, text: place } = drawSpeed(ride);
        set(this.#part('speed'), { d: line });
        set(this.#part('speed-head'), { d: head });
        const text = this.#part('speed-text');
        set(text, { x: n(place[0]), y: n(place[1]) });
        // Five times a second: a number that changes faster cannot be read.
        const turn = Math.floor(time * 5);
        if (turn !== this.#speedShown) text.textContent = formatSpeed(ride.speed);
        this.#speedShown = turn;
    }

    /** Reuses the lengths of relief left behind for those that come into view. */
    #fill() {
        const { x } = this.#scene.ride;
        const first = Math.floor((x - this.#from) / LENGTH);
        const last = Math.floor((x + this.#to) / LENGTH);
        const free = this.#slots.filter(({ index }) => index < first || index > last);
        for (let index = first; index <= last; index++) {
            if (this.#slots.some((slot) => slot.index === index)) continue;
            this.#fillSlot(free.pop() ?? this.#addSlot(), index);
        }
    }

    #fillSlot(slot: Slot, index: number) {
        const { mass, loose, posts, sand, surveys } = drawStretch(this.#scene.ride.level, index);
        slot.index = index;
        for (const [child, d] of [mass, loose, posts, sand].entries()) {
            set(required(slot.relief.children[child], 'relief'), { d });
        }
        for (const [child, { x, distance, altitude, slope }] of surveys.entries()) {
            const group = required(slot.surveys.children[child], 'survey');
            set(group, { transform: `translate(${n(x)})` });
            for (const [line, value] of [distance, altitude, slope].entries()) {
                required(group.children[line + 1], 'text').textContent = value;
            }
        }
    }

    #addSlot(): Slot {
        const model = required(this.#slots[0], 'slot');
        const slot: Slot = {
            index: Number.NEGATIVE_INFINITY,
            relief: model.relief.cloneNode(true) as Element,
            surveys: model.surveys.cloneNode(true) as Element,
        };
        this.#part('stretches').append(slot.relief);
        this.#part('surveys').append(slot.surveys);
        this.#slots.push(slot);
        return slot;
    }

    #write(element: Element, { x, y, text }: Label) {
        set(element, { x: n(x), y: n(y) });
        element.textContent = text;
    }

    #move(name: string, transform: string) {
        set(this.#part(name), { transform });
    }

    #part(name: string) {
        let part = this.#parts.get(name);
        if (!part) {
            part = find<Element>(this.#svg, `[data-part="${name}"]`);
            this.#parts.set(name, part);
        }
        return part;
    }
}
