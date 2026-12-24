import { EMPTY } from './model.ts';
import type { Sketch } from './model.ts';

const LIMIT = 200;

/** Undo and redo of whole sketches: they are small and never modified. */
export class History {
    private past: Sketch[] = [];
    private future: Sketch[] = [];
    current: Sketch;

    constructor(initial: Sketch = EMPTY) {
        this.current = initial;
    }

    get canUndo() {
        return this.past.length > 0;
    }

    get canRedo() {
        return this.future.length > 0;
    }

    /** False when nothing changed. */
    commit(next: Sketch) {
        if (next === this.current) return false;
        this.past = [...this.past, this.current].slice(-LIMIT);
        this.future = [];
        this.current = next;
        return true;
    }

    undo() {
        const previous = this.past.pop();
        if (!previous) return false;
        this.future.push(this.current);
        this.current = previous;
        return true;
    }

    redo() {
        const next = this.future.pop();
        if (!next) return false;
        this.past.push(this.current);
        this.current = next;
        return true;
    }
}
