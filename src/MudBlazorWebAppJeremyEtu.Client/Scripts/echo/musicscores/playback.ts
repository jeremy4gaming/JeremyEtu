import type { Chord, MusicScore, ScoreEvent } from './types.ts';
import { BASE_VELOCITY, barEvents, countEvents } from './events.ts';
import { required } from '../../shared/required.ts';

const PAD_VELOCITY = required(BASE_VELOCITY['pad'], 'BASE_VELOCITY.pad');

function chordAt(score: MusicScore, bar: number): Chord {
    return required(score.chords[bar], `chords[${bar}]`);
}

export function position(score: MusicScore, step: number) {
    if (step < score.introSteps)
        return { counting: true, pass: -1, loopBar: 0, barStep: step % score.grid, bar: Math.floor(step / score.grid) };
    const local = step - score.introSteps;
    const loopBar = Math.floor(local / score.grid) % score.bars;
    return {
        counting: false,
        pass: Math.floor(local / score.loopSteps),
        loopBar,
        barStep: local % score.grid,
        bar: Math.floor(step / score.grid),
    };
}

// Where a pad chord that started on an earlier bar still has to sound (after a seek or a start).
function padHold(score: MusicScore, loopBar: number) {
    const symbol = chordAt(score, loopBar).symbol;
    let start = loopBar;
    while (start > 0 && chordAt(score, start - 1).symbol === symbol) start--;
    let end = loopBar + 1;
    while (end < score.bars && chordAt(score, end).symbol === symbol) end++;
    return { startBar: start, endBar: end };
}

export function stepEvents(
    score: MusicScore,
    step: number,
    { resume = false }: { resume?: boolean } = {}
): ScoreEvent[] {
    const at = position(score, Math.max(0, Math.trunc(step)));
    if (at.counting) return required(countEvents(score)[at.barStep], `countEvents[${at.barStep}]`);
    const events = required(barEvents(score, at.loopBar, at.pass)[at.barStep], `barEvents[${at.barStep}]`).slice();
    const hold = padHold(score, at.loopBar);
    if (at.barStep === 0 && (hold.startBar === at.loopBar || resume)) {
        events.unshift({
            part: 'pad',
            layer: 0,
            midi: 0,
            notes: required(score.voicings[at.loopBar], `voicings[${at.loopBar}]`),
            dur: (hold.endBar - at.loopBar) * score.grid,
            vel: PAD_VELOCITY,
            delay: 0,
        });
    } else if (resume) {
        events.unshift({
            part: 'pad',
            layer: 0,
            midi: 0,
            notes: required(score.voicings[at.loopBar], `voicings[${at.loopBar}]`),
            dur: (hold.endBar - at.loopBar) * score.grid - at.barStep,
            vel: PAD_VELOCITY,
            delay: 0,
            resumed: true,
        });
    }
    return events;
}

// The harmony at a transport step: what the effects and stingers use to stay in key.
export function harmonyAt(score: MusicScore, step: number) {
    const at = position(score, Math.max(0, Math.trunc(step)));
    const chord = chordAt(score, at.loopBar);
    const sectionIndex = required(score.sectionOfBar[at.loopBar], `sectionOfBar[${at.loopBar}]`);
    const section = required(score.sections[sectionIndex], `sections[${sectionIndex}]`);
    return {
        chord: chord.symbol,
        root: chord.root,
        bass: chord.bass,
        tones: chord.tones,
        intervals: chord.intervals,
        tonic: score.tonic,
        minor: score.minor,
        scale: score.scale,
        bar: at.loopBar,
        section: section.name,
        pass: at.pass,
        counting: at.counting,
    };
}
