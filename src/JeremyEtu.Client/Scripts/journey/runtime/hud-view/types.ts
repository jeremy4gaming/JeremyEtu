import type { Story, StoryItem } from './story.ts';

export interface Hud {
    root: HTMLElement;
    /** The elements of the template, by their `data-ref`. */
    refs: Record<string, HTMLElement>;
    format: Intl.NumberFormat;
    /** What was written last: the DOM is only touched when it changes. */
    values: Record<string, unknown>;
    phase: string;
    layout: string;
    mode: string;
    noticeUntil: number;
    /** Which of two identical animations plays: going to the other one restarts it. */
    pulse: { notice: boolean; combo: boolean; badge: boolean; trick: boolean };
    /** What waits to be read aloud, and what already was. */
    live: {
        pending: string | null;
        priority: number;
        last: number;
        route: string | null;
        combo: boolean;
        flow: boolean;
        storm: boolean;
    };
    story: Story;
    storyShown: StoryItem | null | undefined;
    /** Stops listening to the page and to the run. */
    off: (() => void)[];
}
