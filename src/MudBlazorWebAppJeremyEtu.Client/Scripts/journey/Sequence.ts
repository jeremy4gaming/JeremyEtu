// Continuous biome sequence (R2b, Voyage): several authored levels laid end to
// end on act boundaries, with a 96 u blend centred on each boundary. Pure (no
// three.js, DOM or audio), deterministic and order-independent: every query is
// a function of x only (the cached search index is a start hint, never state).
//
// Segment i covers [start, end) = [startAct, startAct + acts) × 240 u. Its
// content is the level's own Libre content shifted by `start` (segment-local
// x, laps and acts), so a chapter looks the same whichever chapter the Voyage
// began at. The last segment continues past its end (the run keeps going
// until the orchestrator stops it).
//
// Transition around a boundary B (between segments a and b), x ∈ [B − 48, B + 48]:
//   terrain  h(x) = mix(h_a(x − a.start), h_b(x − b.start), w), w = smoothstep over the zone.
//            For x < B, h_b sees a negative local x (flat at terrain[0].y, relief 0);
//            for x ≥ B, h_a keeps its profile past a.end. Both are continuous, so h is.
//   The zone lies in the no-decision stretch (act-local [192, 240) ∪ [0, 48)):
//   the skyway (62–174) and the fork never straddle it.
//   segmentAt(x) describes the transition: inside the zone `index/level` stay a's,
//   `next` is b and `blend` = w; the index moves to b only at B + 48 (fully entered).
//   levelAt(x) = dominant level (w < .5 ? a : b), i.e. the level of the act holding x.
import type { JourneyLevel } from './runtime/State.ts';
import { ACT_LENGTH, hash, worldAct, seedFromString } from './WorldSequence.ts';
import { terrainHeight as levelTerrainHeight, seededLevel } from './Terrain.ts';
import { required } from '../shared/required.ts';

const TRANSITION_LENGTH = 96;
export const TRANSITION_HALF = TRANSITION_LENGTH / 2;
const PROP_SALT = 13;

export type ChapterSpec = { id?: string; levelId: string; acts: number; time?: string | null };
export type SegmentSpec = {
    levelId: string;
    acts: number;
    time?: string | null;
    chapterIndex?: number;
    chapterId?: string | null;
    seed?: number;
    mode?: string;
};
export type SequenceSegment = Readonly<{
    index: number;
    levelId: string;
    level: JourneyLevel;
    acts: number;
    startAct: number;
    start: number;
    end: number;
    chapterIndex: number;
    chapterId: string | null;
    time: string | null;
}>;
export type LevelsById = Map<string, JourneyLevel> | Record<string, JourneyLevel>;

function smooth(t: number) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t * t * (3 - 2 * t);
}

function lookupLevel(levelsById: LevelsById, id: string): JourneyLevel | null {
    if (levelsById instanceof Map) return levelsById.get(id) ?? null;
    return levelsById && Object.hasOwn(levelsById, id) ? (levelsById[id] ?? null) : null;
}

// Segments of a Voyage from `chapters` (meta/Catalog.js CHAPTERS), starting at
// `startIndex` and running to the end. Each keeps its chapter index, id and time.
// Flow V2: each chapter gets a fixed terrain seed (from its id, never the start
// chapter or the run), so the story is authored-stable while the land varies;
// `{ procedural: false }` keeps the historical looping profiles.
export function segmentsFromChapters(
    chapters: ChapterSpec[],
    startIndex = 0,
    { procedural = true }: { procedural?: boolean } = {}
): SegmentSpec[] {
    const first = Math.max(0, Math.floor(startIndex) || 0);
    return chapters.slice(first).map((chapter, offset) => ({
        levelId: chapter.levelId,
        acts: chapter.acts,
        time: chapter.time ?? null,
        chapterIndex: first + offset,
        chapterId: chapter.id ?? null,
        ...(procedural ? { seed: seedFromString(chapter.id ?? chapter.levelId), mode: 'voyage' } : {}),
    }));
}

// segments: [{ levelId, acts, time?, chapterIndex?, chapterId?, seed?, mode? }];
// levelsById: Map or plain object. A segment with a numeric `seed` rides its
// level's seeded terrain (Terrain.seededLevel, mode default 'voyage').
export function createSequence(segments: SegmentSpec[], levelsById: LevelsById) {
    if (!Array.isArray(segments) || segments.length === 0)
        throw new Error('Sequence: at least one segment is required.');
    let startAct = 0;
    const list = Object.freeze(
        segments.map((entry, index) => {
            const authored = lookupLevel(levelsById, entry?.levelId);
            if (!authored) throw new Error(`Sequence: unknown level '${entry?.levelId}'.`);
            const level = Number.isFinite(entry.seed)
                ? (seededLevel(authored, entry.seed, entry.mode ?? 'voyage') as JourneyLevel)
                : authored;
            const acts = entry.acts;
            // One act (240 u) is longer than the 96 u zone, so zones never overlap.
            if (!Number.isInteger(acts) || acts < 1)
                throw new Error(`Sequence: segment ${index} needs a whole number of acts >= 1.`);
            const segment: SequenceSegment = Object.freeze({
                index,
                levelId: level.id,
                level,
                acts,
                startAct,
                start: startAct * ACT_LENGTH,
                end: (startAct + acts) * ACT_LENGTH,
                chapterIndex: Number.isInteger(entry.chapterIndex) ? (entry.chapterIndex as number) : index,
                chapterId: entry.chapterId ?? null,
                time: entry.time ?? null,
            });
            startAct += acts;
            return segment;
        })
    );
    const at = (index: number) => required(list[index], 'segments[index]');
    const count = list.length;
    const last = at(count - 1);
    let hint = 0;

    // Geometric segment holding x (x < 0: the first; beyond the end: the last).
    function indexAt(x: number) {
        let i = hint;
        while (i > 0 && x < at(i).start) i--;
        while (i < count - 1 && x >= at(i).end) i++;
        hint = i;
        return i;
    }

    function terrainHeight(x: number) {
        const i = indexAt(x),
            segment = at(i);
        const own = levelTerrainHeight(segment.level, x - segment.start);
        if (i + 1 < count && x > segment.end - TRANSITION_HALF) {
            const next = at(i + 1);
            const w = smooth((x - (segment.end - TRANSITION_HALF)) / TRANSITION_LENGTH);
            return own + (levelTerrainHeight(next.level, x - next.start) - own) * w;
        }
        if (i > 0 && x < segment.start + TRANSITION_HALF) {
            const previous = at(i - 1);
            const w = smooth((x - (segment.start - TRANSITION_HALF)) / TRANSITION_LENGTH);
            const before = levelTerrainHeight(previous.level, x - previous.start);
            return before + (own - before) * w;
        }
        return own;
    }

    function terrainSlope(x: number) {
        return (terrainHeight(x + 0.25) - terrainHeight(x - 0.25)) * 2;
    }

    // Transition blend of the boundary nearest x, probed at x + lead (lead > 0:
    // the change arrives earlier, e.g. far layers). 0 outside every zone.
    function blendAt(x: number, lead = 0) {
        const probe = x + lead,
            i = indexAt(probe),
            segment = at(i);
        if (i + 1 < count && probe > segment.end - TRANSITION_HALF)
            return smooth((probe - (segment.end - TRANSITION_HALF)) / TRANSITION_LENGTH);
        if (i > 0 && probe < segment.start + TRANSITION_HALF)
            return smooth((probe - (segment.start - TRANSITION_HALF)) / TRANSITION_LENGTH);
        return 0;
    }

    const current: {
        index: number;
        level: JourneyLevel;
        next: JourneyLevel | null;
        blend: number;
        start: number;
        end: number;
        chapterIndex: number;
        chapterId: string | null;
        time: string | null;
        boundary: number;
    } = {
        index: 0,
        level: at(0).level,
        next: null,
        blend: 0,
        start: 0,
        end: 0,
        chapterIndex: 0,
        chapterId: null,
        time: null,
        boundary: Infinity,
    };

    // Reused object (no allocation). `next` is the following segment's level
    // whenever there is one (blend 0 until its zone), so a far layer can lead.
    function segmentAt(x: number) {
        const i = indexAt(x);
        let segment = at(i),
            following = i + 1 < count ? at(i + 1) : null,
            blend = 0;
        if (i > 0 && x < segment.start + TRANSITION_HALF) {
            following = segment;
            segment = at(i - 1);
            blend = smooth((x - (following.start - TRANSITION_HALF)) / TRANSITION_LENGTH);
        } else if (following && x > segment.end - TRANSITION_HALF) {
            blend = smooth((x - (segment.end - TRANSITION_HALF)) / TRANSITION_LENGTH);
        }
        current.index = segment.index;
        current.level = segment.level;
        current.next = following ? following.level : null;
        current.blend = blend;
        current.start = segment.start;
        current.end = segment.end;
        current.chapterIndex = segment.chapterIndex;
        current.chapterId = segment.chapterId;
        current.time = segment.time;
        current.boundary = following ? segment.end : Infinity;
        return current;
    }

    // Dominant level: the smoothstep is exactly .5 at B, so this is the level of
    // the act holding x (skyway, rewards, rails, hero gate and moods follow it).
    function levelAt(x: number) {
        return at(indexAt(x)).level;
    }
    function segmentOfX(x: number) {
        return at(indexAt(x));
    }
    function timeAt(x: number) {
        return at(indexAt(x)).time;
    }

    function segmentOfAct(act: number) {
        return segmentOfX(Math.max(0, Math.floor(act)) * ACT_LENGTH);
    }
    function levelOfAct(act: number) {
        return segmentOfAct(act).level;
    }
    // Act index inside its segment (the chapter's own act 0, 1, ...).
    function localAct(act: number) {
        return Math.max(0, Math.floor(act)) - segmentOfAct(act).startAct;
    }

    // Props mix across a transition: a deterministic dither on `key` picks the
    // incoming segment with probability w(x + lead). Outside zones: the owner.
    function pickAt(x: number, key: number, lead = 0) {
        const probe = x + lead,
            i = indexAt(probe),
            segment = at(i);
        let a: SequenceSegment;
        let b: SequenceSegment;
        let w: number;
        if (i + 1 < count && probe > segment.end - TRANSITION_HALF) {
            a = segment;
            b = at(i + 1);
            w = smooth((probe - (segment.end - TRANSITION_HALF)) / TRANSITION_LENGTH);
        } else if (i > 0 && probe < segment.start + TRANSITION_HALF) {
            a = at(i - 1);
            b = segment;
            w = smooth((probe - (segment.start - TRANSITION_HALF)) / TRANSITION_LENGTH);
        } else {
            return segment;
        }
        return hash(key, PROP_SALT) < w ? b : a;
    }

    // Visual act (worldAct shape, global index/start) of x, from the segment's own
    // local act; with a key, from the dithered segment (clamped to its acts).
    function actAt(x: number, key: number | null = null, lead = 0) {
        const segment = key === null ? segmentOfX(x) : pickAt(x, key, lead);
        const span = segment === last ? Infinity : segment.end - segment.start;
        const local = Math.min(Math.max(x - segment.start, 0), span - 1e-6);
        const act = worldAct(segment.levelId, local);
        return {
            index: act.index + segment.startAct,
            localIndex: act.index,
            kind: act.kind,
            variant: act.variant,
            name: act.name,
            start: act.start + segment.start,
            segment: segment.index,
            level: segment.level,
        };
    }

    return Object.freeze({
        segments: list,
        length: last.end,
        segmentAt,
        levelAt,
        terrainHeight,
        terrainSlope,
        blendAt,
        timeAt,
        indexAt,
        segmentOfX,
        segmentOfAct,
        levelOfAct,
        localAct,
        pickAt,
        actAt,
    });
}
