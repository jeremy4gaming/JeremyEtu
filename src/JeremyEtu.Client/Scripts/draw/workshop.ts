// The workshop ties the SVG sheet (mouse, fingers, keyboard) to the model, and tells the page about each change.
import { required } from '../shared/required.ts';
import { History } from './history.ts';
import {
    addPoint,
    alignTo,
    canClose,
    corners,
    distance,
    EMPTY,
    EXAMPLE,
    measure,
    movePoint,
    parseSketch,
    pointAt,
    pointName,
    removePoint,
    setAngle,
    setClosed,
    setLength,
    sides,
    snap,
} from './model.ts';
import type { Point, Sketch } from './model.ts';
import { fitView, gridMarkup, sketchMarkup, zoomView } from './markup.ts';
import type { View } from './markup.ts';

export const STEPS = [0, 1, 5, 10] as const;
const STORAGE_KEY = 'jl-draw';
/** Beyond this distance in pixels, a press is a drag and no longer a click. */
const DRAG_START = 5;
const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};

/** Everything the page shows around the sheet. */
export interface WorkshopState {
    sides: { index: number; name: string; length: number; editable: boolean }[];
    corners: { index: number; name: string; degrees: number; editable: boolean }[];
    points: number;
    closed: boolean;
    length: number;
    area: number;
    selected: string | null;
    /** The point that the delete command would remove. */
    removable: string | null;
    canClose: boolean;
    canUndo: boolean;
    canRedo: boolean;
    step: number;
    keepShape: boolean;
}

interface Press {
    /** Point under the pointer; undefined on the empty sheet. */
    index: number | undefined;
    start: Point;
    view: View;
    moved: boolean;
}

const hundredth = (value: number) => Math.round(value * 100) / 100;
const middleOf = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export class Workshop {
    private readonly listeners = new AbortController();
    private readonly resizes = new ResizeObserver(() => this.resize());
    private readonly pointers = new Map<number, Point>();
    private readonly history: History;
    private readonly sheet: SVGSVGElement;
    private readonly notify: (state: WorkshopState) => void;
    private readonly keys: Record<string, () => void> = {
        enter: () => this.placeByKey(),
        ' ': () => this.placeByKey(),
        delete: () => this.deletePoint(),
        backspace: () => this.deletePoint(),
        pageup: () => this.selectNext(-1),
        pagedown: () => this.selectNext(1),
        escape: () => this.deselect(),
        '+': () => this.zoom(1.25),
        '-': () => this.zoom(0.8),
    };
    private view: View = { x: 0, y: 0, scale: 2 };
    private size = { width: 0, height: 0 };
    /** The dimensions and the marks grow with the text of the page: on a large screen, or by choice of the reader. */
    private unit = 1;
    private press: Press | null = null;
    /** The part while a point is dragged: a single step of the history once released. */
    private preview: Sketch | null = null;
    private draft: Point | null = null;
    private selected: number | undefined;
    private frame = 0;
    private step = 5;
    private keepShape = true;

    constructor(sheet: SVGSVGElement, notify: (state: WorkshopState) => void) {
        this.sheet = sheet;
        this.notify = notify;
        this.history = new History(this.restore());
        const { signal } = this.listeners;
        sheet.addEventListener('pointerdown', (event) => this.onDown(event), { signal });
        sheet.addEventListener('pointermove', (event) => this.onMove(event), { signal });
        sheet.addEventListener('pointerup', (event) => this.onUp(event), { signal });
        sheet.addEventListener('pointercancel', (event) => this.onCancel(event), { signal });
        sheet.addEventListener('pointerleave', () => this.showDraft(null), { signal });
        sheet.addEventListener('wheel', (event) => this.onWheel(event), { signal, passive: false });
        sheet.addEventListener('keydown', (event) => this.onKey(event), { signal });
        this.resizes.observe(sheet);
        this.resize();
        this.fit();
        this.publish();
    }

    dispose() {
        this.listeners.abort();
        this.resizes.disconnect();
        cancelAnimationFrame(this.frame);
        this.sheet.replaceChildren();
    }

    get sketch() {
        return this.preview ?? this.history.current;
    }

    // Commands of the page --------------------------------------------------

    undo() {
        if (this.history.undo()) this.changed();
    }

    redo() {
        if (this.history.redo()) this.changed();
    }

    toggleClosed() {
        this.commit(setClosed(this.history.current, !this.history.current.closed));
    }

    /** The selected point, or the last one. */
    deletePoint() {
        const { points } = this.history.current;
        if (points.length > 0) this.commit(removePoint(this.history.current, this.selected ?? points.length - 1));
    }

    clear() {
        if (this.history.current.points.length > 0) this.commit(EMPTY);
        this.fit();
    }

    loadExample() {
        this.commit(EXAMPLE);
        this.fit();
    }

    setLength(side: number, length: number) {
        this.commit(setLength(this.history.current, side, length));
        this.publish();
    }

    setAngle(corner: number, degrees: number) {
        this.commit(setAngle(this.history.current, corner, degrees));
        this.publish();
    }

    setOptions(step: number, keepShape: boolean) {
        this.step = STEPS.find((known) => known === step) ?? this.step;
        this.keepShape = keepShape;
        this.save();
        this.publish();
    }

    zoom(factor: number) {
        this.moveView(zoomView(this.view, factor, this.view));
    }

    fit() {
        this.moveView(fitView(this.sketch, this.size.width, this.size.height, this.unit));
    }

    // Changes ---------------------------------------------------------------

    private commit(next: Sketch) {
        if (this.history.commit(next)) this.changed();
    }

    private changed() {
        this.selected = undefined;
        this.save();
        this.publish();
        this.draw();
    }

    private select(index: number | undefined) {
        if (index === this.selected) return;
        this.selected = index;
        this.publish();
        this.draw();
    }

    private restore() {
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            const sketch = parseSketch(stored);
            if (!stored || !sketch) return EXAMPLE;
            const options = JSON.parse(stored) as { step?: unknown; keepShape?: unknown };
            this.step = STEPS.find((known) => known === options.step) ?? this.step;
            this.keepShape = options.keepShape !== false;
            return sketch;
        } catch {
            // Storage refused by the browser.
            return EXAMPLE;
        }
    }

    private save() {
        try {
            const { step, keepShape } = this;
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...this.history.current, step, keepShape }));
        } catch {
            // Storage full or refused: the part lives until the page is left.
        }
    }

    private publish() {
        const sketch = this.history.current;
        const last = sketch.points.length - 1;
        const { length, area } = measure(sketch);
        this.notify({
            sides: sides(sketch).map((side) => ({
                index: side.index,
                name: pointName(side.index) + pointName((side.index + 1) % sketch.points.length),
                length: hundredth(side.length),
                editable: side.editable,
            })),
            corners: corners(sketch).map(({ index, degrees }) => ({
                index,
                name: pointName(index),
                degrees: hundredth(degrees),
                editable: index > 0 && index < last,
            })),
            points: sketch.points.length,
            closed: sketch.closed,
            length: hundredth(length),
            area: hundredth(area),
            selected: this.selected === undefined ? null : pointName(this.selected),
            removable: last < 0 ? null : pointName(this.selected ?? last),
            canClose: canClose(sketch),
            canUndo: this.history.canUndo,
            canRedo: this.history.canRedo,
            step: this.step,
            keepShape: this.keepShape,
        });
    }

    // Sheet -----------------------------------------------------------------

    private resize() {
        const { width, height } = this.sheet.getBoundingClientRect();
        if (width === 0 || height === 0) return;
        const first = this.size.width === 0;
        this.size = { width, height };
        this.unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
        if (first) this.fit();
        this.draw();
    }

    private moveView(view: View) {
        this.view = view;
        this.draw();
    }

    /** One drawing per frame, whatever the number of events. */
    private draw() {
        if (this.frame !== 0) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const { width, height } = this.size;
            const px = 1 / this.view.scale;
            const left = this.view.x - (width / 2) * px;
            const top = this.view.y - (height / 2) * px;
            this.sheet.setAttribute('viewBox', `${left} ${top} ${width * px || 1} ${height * px || 1}`);
            this.sheet.innerHTML =
                gridMarkup({ left, top, width: width * px, height: height * px }, px) +
                sketchMarkup(this.sketch, px * this.unit, { selected: this.selected, draft: this.draft });
        });
    }

    private toMillimetres(at: Point): Point {
        return {
            x: this.view.x + (at.x - this.size.width / 2) / this.view.scale,
            y: this.view.y + (at.y - this.size.height / 2) / this.view.scale,
        };
    }

    private position(event: MouseEvent): Point {
        const rect = this.sheet.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    private pointUnder(at: Point, touch: boolean) {
        const here = this.toMillimetres(at);
        let nearest: number | undefined;
        let reach = ((touch ? 24 : 12) * this.unit) / this.view.scale;
        this.sketch.points.forEach((point, index) => {
            const away = distance(point, here);
            if (away > reach) return;
            reach = away;
            nearest = index;
        });
        return nearest;
    }

    /** Where a click would put a point. */
    private target(at: Point, aligned: boolean) {
        const here = this.toMillimetres(at);
        const last = this.sketch.points.at(-1);
        return aligned && last ? alignTo(last, here, this.step) : snap(here, this.step);
    }

    private showDraft(draft: Point | null) {
        if (draft === this.draft) return;
        this.draft = draft;
        this.draw();
    }

    // Pointers --------------------------------------------------------------

    private onDown(event: PointerEvent) {
        if (event.button > 1 || this.pointers.size === 2) return;
        const at = this.position(event);
        this.pointers.set(event.pointerId, at);
        this.sheet.setPointerCapture(event.pointerId);
        if (this.pointers.size === 2) {
            // A second finger: the first one was not drawing, but starting a zoom.
            this.press = null;
            this.preview = null;
            this.showDraft(null);
            this.draw();
            return;
        }
        const index = event.button === 0 ? this.pointUnder(at, event.pointerType === 'touch') : undefined;
        // The wheel button only moves the sheet.
        this.press = { index, start: at, view: this.view, moved: event.button === 1 };
    }

    private onMove(event: PointerEvent) {
        const at = this.position(event);
        const before = this.pointers.get(event.pointerId);
        if (!before) {
            this.onHover(at, event);
            return;
        }
        const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
        this.pointers.set(event.pointerId, at);
        if (other) this.pinch(before, at, other);
        else if (this.press) this.drag(this.press, at);
    }

    private onHover(at: Point, event: PointerEvent) {
        const over = this.pointUnder(at, false);
        this.sheet.dataset['over'] = over === undefined ? 'sheet' : 'point';
        const first = over === 0 && canClose(this.sketch) ? pointAt(this.sketch, 0) : null;
        const free = this.sketch.closed || over !== undefined ? null : this.target(at, event.shiftKey);
        this.showDraft(first ?? free);
    }

    private drag(press: Press, at: Point) {
        press.moved ||= distance(press.start, at) > DRAG_START;
        if (!press.moved) return;
        this.draft = null;
        if (press.index === undefined) {
            const { x, y, scale } = press.view;
            this.moveView({ x: x - (at.x - press.start.x) / scale, y: y - (at.y - press.start.y) / scale, scale });
            return;
        }
        const to = snap(this.toMillimetres(at), this.step);
        this.preview = movePoint(this.history.current, press.index, to, this.keepShape);
        this.selected = press.index;
        this.draw();
    }

    private pinch(before: Point, at: Point, other: Point) {
        const spread = distance(before, other);
        if (spread < 1) return;
        const from = middleOf(before, other);
        const to = middleOf(at, other);
        const { x, y, scale } = this.view;
        const moved = { x: x - (to.x - from.x) / scale, y: y - (to.y - from.y) / scale, scale };
        this.view = moved;
        this.moveView(zoomView(moved, distance(at, other) / spread, this.toMillimetres(to)));
    }

    private onUp(event: PointerEvent) {
        const { press, preview } = this;
        this.pointers.delete(event.pointerId);
        this.press = null;
        this.preview = null;
        if (!press) return;
        if (preview) {
            const { index } = press;
            this.commit(preview);
            this.select(index);
        } else if (!press.moved) {
            this.click(press, event.shiftKey);
        }
        this.draw();
    }

    private click(press: Press, aligned: boolean) {
        const sketch = this.history.current;
        if (press.index === 0 && canClose(sketch)) this.commit(setClosed(sketch, true));
        else if (press.index !== undefined) this.select(press.index);
        else if (sketch.closed) this.select(undefined);
        else this.commit(addPoint(sketch, this.target(press.start, aligned)));
        this.draft = null;
    }

    private onCancel(event: PointerEvent) {
        this.pointers.delete(event.pointerId);
        this.press = null;
        this.preview = null;
        this.draw();
    }

    private onWheel(event: WheelEvent) {
        event.preventDefault();
        const pixels = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
        // A pinch on a trackpad arrives as small wheel steps with Ctrl.
        const factor = Math.exp(-pixels * (event.ctrlKey ? 0.01 : 0.0015));
        this.moveView(zoomView(this.view, factor, this.toMillimetres(this.position(event))));
    }

    // Keyboard --------------------------------------------------------------

    private onKey(event: KeyboardEvent) {
        if (this.shortcut(event)) event.preventDefault();
    }

    /** False for a key that belongs to the browser. */
    private shortcut(event: KeyboardEvent) {
        const key = event.key.toLowerCase();
        if (event.ctrlKey || event.metaKey) {
            if (key === 'z' && !event.shiftKey) this.undo();
            else if (key === 'y' || key === 'z') this.redo();
            else return false;
            return true;
        }
        const arrow = ARROWS[event.key];
        const command = this.keys[key];
        if (arrow) this.moveByKey(arrow, event.shiftKey ? 10 : 1);
        else if (command) command();
        else return false;
        return true;
    }

    private deselect() {
        this.showDraft(null);
        this.select(undefined);
    }

    /** The arrows move the selected point, otherwise the place of the next one. */
    private moveByKey([x, y]: [number, number], times: number) {
        const sketch = this.history.current;
        const step = (this.step || 1) * times;
        const index = this.selected;
        if (index !== undefined) {
            const from = pointAt(sketch, index);
            this.commit(movePoint(sketch, index, { x: from.x + x * step, y: from.y + y * step }, this.keepShape));
            this.select(index);
        } else if (!sketch.closed) {
            const from = this.draft ?? sketch.points.at(-1) ?? snap(this.view, this.step);
            this.showDraft({ x: from.x + x * step, y: from.y + y * step });
        }
    }

    private placeByKey() {
        const sketch = this.history.current;
        const { draft } = this;
        if (sketch.closed || this.selected !== undefined) return;
        const place = draft ?? (sketch.points.length === 0 ? snap(this.view, this.step) : null);
        if (!place) return;
        if (canClose(sketch) && distance(place, required(sketch.points[0], 'points[0]')) < 0.05) this.toggleClosed();
        else this.commit(addPoint(sketch, place));
    }

    private selectNext(offset: number) {
        const count = this.history.current.points.length;
        if (count === 0) return;
        const from = this.selected ?? (offset > 0 ? -1 : 0);
        this.select((from + offset + count) % count);
    }
}
