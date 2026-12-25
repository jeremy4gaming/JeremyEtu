// The form of a piece. Its three sections follow one another, and each crest that ends an act opens the next one, on its
// first beat. The orchestra sees it coming: it leaves the melody, climbs on the dominant in groups of two and three
// eighths, and what is left of the way says how many. In the Voyage, the crest between two landscapes changes the theme.
import { bendOver } from './clock.ts';
import type { Engine } from './engine.ts';
import { rootOf, type Chord, type Meter } from './notation.ts';
import type { Road } from './road.ts';
import { chordAt, sectionOf } from './theme.ts';
import { themeOf } from './themes.ts';

/** In seconds before the crest: when the climb starts, at the latest, and what tells that the rider has lost speed. */
const CLIMB = { from: 2.5, least: 1.3, lost: 4 };
/** In bars. A section that has just started is not left for the next one: the crest is only marked. */
const SHORTEST = 3.5;

/** Where the piece goes. Null at the end of the Voyage. */
export type Page = Readonly<Pick<Engine['cursor'], 'theme' | 'section' | 'pass' | 'first'>> | null;

export interface Climb {
    readonly next: Page;
    /** The first note of what comes next, in semitones above C. */
    readonly goal: number;
    /** The dominant of that note: it waits in the first half of the climb, then it pulls. */
    readonly chord: Chord;
    readonly pulls: boolean;
    /** The chord starts on this step. */
    readonly fresh: boolean;
    /** Steps: since it started, until the crest, then those of the group under way. */
    readonly step: number;
    readonly left: number;
    readonly group: number;
    readonly groupLeft: number;
}

/** Two eighths, or three as soon as they do not share out evenly; in 12/8, the other way round. */
export function groupOf(eighths: number, { beat, eighth }: Meter) {
    const size = beat / eighth;
    if (size === 2) return eighths === 1 || eighths % 2 === 0 ? Math.min(eighths, 2) : 3;
    return eighths % 3 === 0 ? 3 : Math.min(eighths, 2);
}

/** The dominant of a note: with its third, it pulls; without it, it waits. */
function dominantOf(goal: number, pulls: boolean): Chord {
    const tones = [7, pulls ? 11 : 12, 14, 17].map((step) => (goal + step) % 12);
    return { tones, bass: (goal + 7) % 12 };
}

/** Few acts last as long as a section: every other time, all of them but the first start from their second half. */
function pageAfter({ theme, section, pass }: NonNullable<Page>, beyond: string | null): Page {
    if (beyond === null) return null;
    if (beyond !== theme.id) return { theme: themeOf(beyond), section: 0, pass: 0, first: 0 };
    const next = (section + 1) % theme.sections.length;
    if (next === 0) return { theme, section: next, pass: pass + 1, first: 0 };
    return { theme, section: next, pass, first: pass % 2 ? theme.sections[0].chords.length / 2 : 0 };
}

/** Once per step, before its notes. `crest` is in seconds from this step. Tells whether the step turns the page. */
export function advanceForm({ cursor }: Engine, crest: number, { beyond, fallen }: Road, pulse: number) {
    const { theme, climb } = cursor;
    const { meter } = theme;
    if (!climb) {
        const played = cursor.step - cursor.first + crest / pulse;
        const leaves = beyond !== theme.id || played >= SHORTEST * meter.bar;
        const inTime = crest <= CLIMB.from && crest >= CLIMB.least && !fallen;
        if (leaves && inTime && cursor.step % meter.beat === 0) beginClimb(cursor, crest, beyond, pulse);
        return null;
    }
    if (climb.groupLeft > 0) return null;
    if (crest > CLIMB.lost || fallen) {
        // The crest has moved away: the piece goes on from its next bar.
        cursor.climb = null;
        cursor.step = Math.ceil(cursor.step / meter.bar) * meter.bar;
        return null;
    }
    const eighths = Math.round(crest / (pulse * meter.eighth));
    if (eighths <= 0) return openPage(cursor, climb.next);
    const groups = regroup(eighths, meter);
    const turns = !climb.pulls && climb.step >= groups.left;
    const pull = turns ? { chord: dominantOf(climb.goal, true), pulls: true, fresh: true } : {};
    cursor.climb = { ...climb, ...groups, ...pull };
    return null;
}

function regroup(eighths: number, meter: Meter) {
    const group = groupOf(eighths, meter) * meter.eighth;
    return { left: eighths * meter.eighth, group, groupLeft: group };
}

function beginClimb(cursor: Engine['cursor'], crest: number, beyond: string | null, pulse: number) {
    const { theme } = cursor;
    const next = pageAfter(cursor, beyond);
    const goal = next ? rootOf(chordAt(sectionOf(next), next.first)) : theme.home;
    const groups = regroup(Math.round(crest / (pulse * theme.meter.eighth)), theme.meter);
    cursor.climb = { next, goal, chord: dominantOf(goal, false), pulls: false, fresh: true, step: 0, ...groups };
}

function openPage(cursor: Engine['cursor'], next: Page) {
    cursor.climb = null;
    if (!next) return 'end';
    Object.assign(cursor, next, { step: next.first });
    return 'page';
}

/** The length of a step of the climb, for the crest to fall on the one that is left for it. */
export const climbPulse = (crest: number, { left }: Climb, pulse: number) =>
    crest > 0 && left > 0 ? bendOver(crest, left, pulse) : pulse;

/** The climb, one step later. */
export const stepUp = (climb: Climb): Climb => ({
    ...climb,
    fresh: false,
    step: climb.step + 1,
    left: climb.left - 1,
    groupLeft: climb.groupLeft - 1,
});
