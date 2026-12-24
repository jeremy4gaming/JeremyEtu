// Plays a drawing from its start to its end, with a button and a cursor.
import { find } from '../find.ts';

const LONGEST_FRAME = 0.1;

interface Drawing {
    /** Shows the drawing at this moment, from 0 to 1, and says what is on it. */
    draw(at: number): string;
}

export class Player {
    readonly #button: HTMLButtonElement;
    readonly #cursor: HTMLInputElement;
    readonly #said: HTMLElement;
    readonly #seconds: number;
    #drawing: Drawing | null = null;
    /** Share of the drawing already played. */
    #at = 1;
    #frame = 0;
    #previous = 0;

    constructor(root: Element, seconds: number) {
        this.#button = find<HTMLButtonElement>(root, '[data-play]');
        this.#cursor = find<HTMLInputElement>(root, '[data-cursor]');
        this.#said = find(root, '[data-said]');
        this.#seconds = seconds;
        this.#button.addEventListener('click', () => (this.#frame ? this.pause() : this.play()));
        this.#cursor.addEventListener('input', () => {
            this.pause();
            this.show(this.#cursor.valueAsNumber / Number(this.#cursor.max));
        });
    }

    /** Shows a drawing as it ends. */
    open(drawing: Drawing) {
        this.pause();
        this.#drawing = drawing;
        this.show(1);
    }

    play() {
        if (this.#at >= 1) this.show(0);
        this.#previous = 0;
        this.#frame ||= requestAnimationFrame(this.#next);
        this.#button.setAttribute('aria-pressed', 'false');
    }

    pause() {
        cancelAnimationFrame(this.#frame);
        this.#frame = 0;
        this.#button.setAttribute('aria-pressed', 'true');
    }

    show(at: number) {
        this.#at = at;
        const text = this.#drawing?.draw(at) ?? '';
        this.#said.textContent = text;
        this.#cursor.valueAsNumber = at * Number(this.#cursor.max);
        this.#cursor.setAttribute('aria-valuetext', text);
    }

    readonly #next = (now: number) => {
        this.#frame = requestAnimationFrame(this.#next);
        const elapsed = this.#previous === 0 ? 0 : (now - this.#previous) / 1000;
        this.#previous = now;
        this.show(Math.min(this.#at + Math.min(elapsed, LONGEST_FRAME) / this.#seconds, 1));
        if (this.#at >= 1) this.pause();
    };
}

/** Those who asked their system for less motion start the drawings themselves. */
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Plays the drawing the first time that it comes into view. */
export function playWhenSeen(root: Element, player: Player) {
    const watch = new IntersectionObserver(
        ([entry]) => {
            if (!entry?.isIntersecting) return;
            watch.disconnect();
            if (!calm.matches) player.play();
        },
        { rootMargin: '-25% 0px' }
    );
    watch.observe(root);
}
