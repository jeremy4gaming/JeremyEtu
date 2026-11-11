import type { Chord, CompiledSection, LineNote, LinePart, MusicScore } from './types.ts';
import { LINE_PARTS } from './types.ts';
import { required } from '../../shared/required.ts';

// The comfortable register of each melodic part (MIDI): the lead sings above the pad,
// the counter-melody stays under or around it.
const RANGE: Record<LinePart, [number, number]> = { lead: [55, 91], motif: [55, 93], counter: [48, 86] };
const semitones = (a: number, b: number) => Math.min((a - b + 120) % 12, (b - a + 120) % 12);

function noteIssues(scale: Set<number>, chord: Chord, part: LinePart, note: LineNote): string[] {
    const issues: string[] = [];
    const [low, high] = RANGE[part];
    if (!scale.has(note.midi % 12)) issues.push(`pitch ${note.midi} is outside the key`);
    if (note.midi < low || note.midi > high) issues.push(`pitch ${note.midi} is outside the ${part} register`);
    // A note longer than a beat that sits a semitone from a chord tone grinds against the harmony.
    if (note.dur >= 4 && !chord.tones.includes(note.midi % 12))
        if (chord.tones.some((tone) => semitones(note.midi, tone) === 1))
            issues.push(`long note ${note.midi} grinds against ${chord.symbol}`);
    return issues;
}

function lineIssues(scale: Set<number>, chord: Chord, part: LinePart, line: LineNote[]): string[] {
    const issues = line.flatMap((note) => noteIssues(scale, chord, part, note));
    for (let index = 1; index < line.length; index++) {
        const leap = Math.abs(required(line[index], 'note').midi - required(line[index - 1], 'note').midi);
        if (leap > 12) issues.push(`a leap of ${leap} semitones is not singable`);
    }
    return issues;
}

// How much of a section's melody (by duration) rests on the tones of its chords.
function chordToneShare(score: MusicScore, section: CompiledSection, part: LinePart): number | null {
    let total = 0;
    let onChord = 0;
    section.lines[part]?.forEach((line, index) => {
        const chord = required(score.chords[section.startBar + index], 'chord');
        for (const note of line ?? []) {
            total += note.dur;
            if (chord.tones.includes(note.midi % 12)) onChord += note.dur;
        }
    });
    return total > 0 ? onChord / total : null;
}

// Objective writing checks, used by the tests (and by anyone adding a score): every pitch in
// the key and in its register, no long note grinding against the chord, no unsingable leap,
// and a melody that mostly rests on the harmony it is written over.
export function validateMusicScore(score: MusicScore): string[] {
    const issues: string[] = [];
    const scale = new Set([...score.scale, ...(score.extra ?? [])]);
    score.chords.forEach((chord, bar) => {
        if (chord.tones.some((tone) => !scale.has(tone)))
            issues.push(`${score.id} bar ${bar + 1}: chord ${chord.symbol} leaves the key`);
    });
    for (const section of score.sections)
        for (const part of LINE_PARTS) {
            section.lines[part]?.forEach((line, index) => {
                if (!line) return;
                const chord = required(score.chords[section.startBar + index], `chords[${section.startBar + index}]`);
                for (const issue of lineIssues(scale, chord, part, line))
                    issues.push(`${score.id}/${section.name} bar ${index + 1} ${part}: ${issue}`);
            });
            const share = chordToneShare(score, section, part);
            if (share !== null && share < 0.55)
                issues.push(
                    `${score.id}/${section.name} ${part}: only ${Math.round(share * 100)}% of the line rests on the chords`
                );
        }
    return issues;
}
