// The Voyage: its chapters laid end to end, each on the terrain of its own seed, with a blend of 96 u centred on each
// boundary. Pure, and every query is a function of x only: the index kept from the last one is where the search starts.
//
// A segment covers [start, end), whole acts of 240 u. Its content is that of its level, shifted by `start`: a chapter is
// the same from wherever the Voyage starts. The last one goes on past its end, until the run stops.
//
// Around the boundary B of two segments a and b, x in [B - 48, B + 48]:
//   terrain  h(x) = mix(h_a(x - a.start), h_b(x - b.start), w), with w a smoothstep over the zone.
//            Before B, h_b is asked for a negative x, where it is flat; after B, h_a goes on past its end.
//            Both are continuous, so h is.
//   The zone is where nothing has to be decided (192 to 240 in an act, then 0 to 48): no fork ever straddles it.
//   segmentAt(x) tells the transition: in the zone it is still in a, `next` is b and `blend` is w. It is in b from B + 48.
//   levelAt(x) is the dominant level, the one of the act that holds x.
import type { Chapter } from './meta/catalog.ts';
import type { JourneyLevel } from './runtime/state.ts';
import { ACT_LENGTH, hash, worldAct, seedFromString } from './world-sequence.ts';
import { terrainHeight as levelTerrainHeight, seededLevel } from './terrain.ts';
import { required } from '../shared/required.ts';

const TRANSITION_LENGTH = 96;
export const TRANSITION_HALF = TRANSITION_LENGTH / 2;
const PROP_SALT = 13;

type SequenceSegment = Readonly<{
    index: number;
    chapter: Chapter;
    level: JourneyLevel;
    startAct: number;
    start: number;
    end: number;
}>;

function smooth(t: number) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t * t * (3 - 2 * t);
}

/** The seed of a terrain comes from its chapter: the land of the story never changes. */
export function createSequence(chapters: readonly Chapter[], levels: ReadonlyMap<string, JourneyLevel>) {
    let startAct = 0;
    const list = Object.freeze(
        chapters.map((chapter, index) => {
            const authored = required(levels.get(chapter.levelId), chapter.levelId);
            const segment: SequenceSegment = Object.freeze({
                index,
                chapter,
                level: seededLevel(authored, seedFromString(chapter.id), 'voyage'),
                startAct,
                start: startAct * ACT_LENGTH,
                end: (startAct + chapter.acts) * ACT_LENGTH,
            });
            startAct += chapter.acts;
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

    const current = { ...at(0), next: null as JourneyLevel | null, blend: 0 };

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
        Object.assign(current, segment);
        current.next = following?.level ?? null;
        current.blend = blend;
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
        return at(indexAt(x)).chapter.time;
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
        const act = worldAct(segment.level.id, local);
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
