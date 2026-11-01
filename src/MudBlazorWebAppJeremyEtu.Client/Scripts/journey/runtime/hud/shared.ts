// Helpers d'état de run partagés par les modules du HUD : meilleure distance, mode de run,
// cadre caméra, statistiques de run et chapitre Voyage où se trouve le rider.
import { ACT_LENGTH } from '../../WorldSequence.ts';
import { CHAPTERS } from '../../meta/Catalog.ts';
import type { JourneyState, RunMode } from '../State.ts';
import type { Chapter, HudFrame, HudRunStats, HudStorySave, VoyageWhere } from './types.ts';

export function getBest(state: JourneyState) {
    try {
        return Number(localStorage.getItem(`journey-best-${state.level?.id}`)) || 0;
    } catch {
        return 0;
    }
}

// Run mode (`state.mode`, set by the orchestrator's setMode before start).
export function runMode(state: JourneyState): RunMode {
    return state.mode === 'zen' || state.mode === 'voyage' ? state.mode : 'libre';
}

export function frameOf(state: JourneyState): HudFrame {
    return state.cameraFrame;
}

export function statsOf(state: JourneyState): HudRunStats | null {
    return state.runStats;
}

// Saved memory slots of a chapter (MetaBridge model), read on rare events only.
export function savedMemories(state: JourneyState) {
    return (chapterId: string) =>
        (state.metaBridge?.model?.save?.story as HudStorySave | undefined)?.chapters?.[chapterId]?.memories ?? null;
}

function chapterByRef(ref: unknown) {
    if (typeof ref === 'string') return CHAPTERS.find((c) => c.id === ref) ?? null;
    if (typeof ref === 'number' && Number.isInteger(ref)) return CHAPTERS[ref] ?? null;
    return null;
}

// Chapter a Voyage run starts at: orchestrator's `state.voyage`, else the level.
export function voyageStartChapter(state: JourneyState): Chapter | null {
    const voyage = state.voyage;
    return (
        chapterByRef(voyage?.startChapter) ??
        chapterByRef(voyage?.chapterIndex) ??
        chapterByRef(state.chapterId) ??
        CHAPTERS.find((c) => c.levelId === state.level?.id) ??
        null
    );
}

// Chapter under the rider and the progress along it (0..1): the sequence
// segment when there is one (chapters have distinct levels), else the story.
export function voyageChapter(state: JourneyState, out: VoyageWhere): VoyageWhere {
    const segment = state.sequence?.segmentAt?.(state.x);
    let chapter: Chapter | null = null;
    out.progress = 0;
    if (segment) {
        const levelId = segment.level?.id;
        chapter = CHAPTERS.find((c) => c.levelId === levelId) ?? null;
        const span = segment.end - segment.start;
        if (Number.isFinite(span) && span > 0)
            out.progress = Math.max(0, Math.min(1, (state.x - segment.start) / span));
    }
    chapter ??= chapterByRef(state.hud?.story.chapter) ?? voyageStartChapter(state);
    if (!segment && chapter) out.progress = Math.max(0, Math.min(1, state.x / (chapter.acts * ACT_LENGTH)));
    out.chapter = chapter;
    return out;
}
