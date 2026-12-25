// Writes the score step by step, a moment before it is heard: what the run asks for, when the step falls, and who plays.
import { clamp01 } from '../../shared/math.ts';
import { playClimb } from './climb.ts';
import { pulseOf, settle } from './clock.ts';
import { playCoda, playCrest, strike } from './cues.ts';
import { FADE, forgetHeard, type Engine, type Step } from './engine.ts';
import { advanceForm, climbPulse, stepUp } from './form.ts';
import { advanceLevel, forceOf, shareOf } from './intensity.ts';
import { followJump, jumpPulse, playJump } from './jump.ts';
import type { Moment, Part } from './parts.ts';
import type { Road } from './road.ts';
import { chordAt, chordLeft, sectionOf } from './theme.ts';
import { STORM_PARTS } from './themes.ts';

/** In seconds: longer than a slow image and than the attack of a bow, too short for the score to answer late. */
const AHEAD = 0.28;
/** The page stood still for longer than that: the piece goes on from now, instead of catching up. */
const LATE = 0.2;
/** What is left in the air of the parts of the sand, once the whole orchestra plays: a long jump keeps its pulse. */
const FAR = 0.35;

/** On every image of a run. */
export function update(e: Engine, look: () => Road, muted: boolean) {
    if (e.phase !== 'playing') return;
    if (muted && !e.muted) e.voices.silence(FADE.pause);
    e.muted = muted;
    const now = e.context.currentTime;
    const ready = e.bank() !== null;
    if (!ready || e.cursor.time < now - LATE) e.cursor.time = now + 0.1;
    if (!ready) return;
    forgetHeard(e);
    let goesOn = true;
    while (goesOn && e.cursor.time < now + AHEAD) goesOn = writeStep(e, look());
}

/** Returns false after the last chord of the Voyage. */
function writeStep(e: Engine, road: Road) {
    const before = e.cursor;
    const cursor = { ...before };
    e.cursor = cursor;
    const late = cursor.time - e.context.currentTime;
    const crest = road.crest - late;
    const speed = cursor.speed ?? road.speed;

    const jump = followJump(e, road, late);
    advanceLevel(e, road);
    const turn = advanceForm(e, crest, road, pulseOf(cursor.theme, speed));
    if (turn === 'end') {
        playCoda(e, cursor.time);
        return false;
    }
    if (cursor.theme !== before.theme) e.onSwitch(cursor.theme.id);

    const { theme, climb } = cursor;
    const steady = pulseOf(theme, speed);
    const pulse = climb ? climbPulse(crest, climb, steady) : jumpPulse(cursor, steady);
    const chord = climb?.chord ?? chordAt(sectionOf(cursor), cursor.step);
    const step = { before, chord, pulse };
    e.queue.push(step);
    if (!e.muted) {
        playStep(e, step, road.height);
        if (turn === 'page' || before.speed === null) playCrest(e, chord, chordEnds(e, pulse));
        if (jump) playJump(e, jump, step);
        // The section had just started: its crest is only marked.
        else if (!climb && !turn && Math.abs(crest) < pulse / 2) strike(e, cursor.time, chord, chordEnds(e, pulse));
    }

    cursor.speed = settle(road.speed, speed, pulse);
    cursor.time += pulse;
    if (climb) cursor.climb = stepUp(climb);
    else cursor.step++;
    return true;
}

const chordEnds = ({ cursor }: Engine, pulse: number) => chordLeft(sectionOf(cursor), cursor.step) * pulse;

function playStep(e: Engine, { pulse }: Step, height: number) {
    const { cursor, voices } = e;
    const { climb, theme, step, time } = cursor;
    if (!climb) {
        playParts(e, { section: sectionOf(cursor), meter: theme.meter, step, height }, pulse);
        return;
    }
    if (climb.step === 0) voices.release(time);
    playClimb(e, climb, pulse, height);
}

function playParts(e: Engine, moment: Moment, pulse: number) {
    const { theme, section, pass, intensity, menace, jump } = e.cursor;
    const force = forceOf(intensity);
    for (const part of theme.parts) {
        const { on, pass: turn = pass % 2, in: sections = 'ABC' } = part;
        if (turn !== pass % 2 || !sections.includes('ABC'.charAt(section)) || (on === 'air' && !jump)) continue;
        const share = shareOf(part, intensity) * (on === 'ground' && jump ? clamp01(intensity - 3) * FAR : 1);
        playPart(e, part, moment, pulse, share, force);
    }
    for (const part of STORM_PARTS) playPart(e, part, moment, pulse, shareOf(part, menace), 0);
}

function playPart(e: Engine, part: Part, moment: Moment, pulse: number, share: number, force: number) {
    if (share === 0) return;
    const { desk, gain, players = 1, play } = part;
    const level = gain + force + 20 * Math.log10(share);
    for (const sound of play(moment)) {
        const { note, length, soft = false } = sound;
        const written = { desk, note, at: e.cursor.time, length: length * pulse, soft, players };
        e.voices.play({ ...written, gain: level + sound.force });
    }
}
