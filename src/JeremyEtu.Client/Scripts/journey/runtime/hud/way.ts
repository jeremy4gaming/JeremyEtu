// The line at the top of the screen, between the score and the pause. In Libre, the storm runs along it towards the rider;
// in the Voyage, it is the way to the end of the chapter, with its three memories. Zen has none.
import { required } from '../../../shared/required.ts';
import type { Storm } from '../../storm.ts';
import type { JourneyState } from '../state.ts';
import { savedMemories, voyageChapter } from './voyage.ts';

// Each state has its word: the colour never says it alone.
export const STORM_LABELS = ['Tempête', 'Tempête proche', 'Elle gagne !', 'Dernière chance'];

interface WayView {
    kind: 'storm' | 'chapter';
    /** How far the storm, or the rider, is along the line (0..1). */
    at: number;
    /** From 0 to 3, for the storm. */
    warn: number;
    label: string;
    marks: { at: number; found: boolean }[];
}

export function wayView(state: JourneyState): WayView | null {
    const place = voyageChapter(state);
    if (!place) return stormView(state.storm);
    const { chapter, share } = place;
    const saved = savedMemories(state, chapter.id);
    const memories = state.story?.chapters.find(({ id }) => id === chapter.id)?.memories ?? [];
    return {
        kind: 'chapter',
        at: share(state.x),
        warn: 0,
        label: '',
        marks: memories.map(({ index, x }) => ({ at: share(x), found: saved[index] === true })),
    };
}

/** It comes with the chase, once the storm has formed. */
export function stormView({ enabled, active, lastChance, warn: level, danger, gap }: Storm): WayView | null {
    if (!enabled || !active) return null;
    const warn = lastChance ? 3 : level;
    const label = `${required(STORM_LABELS[warn], 'storm label')} · ${Math.round(gap)} m`;
    return { kind: 'storm', at: danger, warn, label, marks: [] };
}
