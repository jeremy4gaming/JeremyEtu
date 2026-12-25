import type { Story } from '../hud/story.ts';

export interface Hud {
    root: HTMLElement;
    /** The elements of the template, by their `data-ref`. */
    refs: Record<string, HTMLElement>;
    format: Intl.NumberFormat;
    /** What was written last: the DOM is only touched when it changes. */
    values: Record<string, unknown>;
    phase: string;
    /** What waits to be read aloud. */
    live: { pending: string | null; priority: number; last: number };
    story: Story;
    /** Stops listening to the run. */
    off: (() => void)[];
}
