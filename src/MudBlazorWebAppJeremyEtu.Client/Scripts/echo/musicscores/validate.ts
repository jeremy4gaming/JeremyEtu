import type { MusicScore } from './types.ts';
import { LINE_PARTS } from './types.ts';
import { required } from '../../shared/required.ts';

// Objective writing checks, used by the tests (and by anyone adding a score).
export function validateMusicScore(score: MusicScore): string[] {
    const issues: string[] = [];
    const scale = new Set([...score.scale, ...(score.extra ?? [])]);
    score.sections.forEach((section) => {
        for (const part of LINE_PARTS) {
            section.lines[part]?.forEach((line, index) => {
                if (!line) return;
                const chord = required(score.chords[section.startBar + index], `chords[${section.startBar + index}]`);
                for (const note of line) {
                    if (!scale.has(note.midi % 12))
                        issues.push(
                            `${score.id}/${section.name} bar ${index + 1} ${part}: pitch ${note.midi} is outside the key`
                        );
                    if (note.dur >= 4 && !chord.tones.includes(note.midi % 12)) {
                        const clash = chord.tones.find(
                            (tone) => Math.min((note.midi - tone + 120) % 12, (tone - note.midi + 120) % 12) === 1
                        );
                        if (clash !== undefined)
                            issues.push(
                                `${score.id}/${section.name} bar ${index + 1} ${part}: long note ${note.midi} grinds against ${chord.symbol}`
                            );
                    }
                }
            });
        }
    });
    return issues;
}
