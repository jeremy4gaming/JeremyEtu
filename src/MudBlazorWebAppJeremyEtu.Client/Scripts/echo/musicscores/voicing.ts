import type { Chord } from './types.ts';
import { required } from '../../shared/required.ts';

export const bassMidi = (pc: number): number => (pc < 9 ? 36 + pc : 24 + pc);
export const nearest = (pc: number, target: number): number => target + ((((pc - target) % 12) + 18) % 12) - 6;

const voiceAt = (notes: number[], index: number): number => required(notes[index], `notes[${index}]`);

export function voicePad(chord: Chord, previous: number[] | null): number[] {
    const targets = [57, 62, 67, 72];
    const base = chord.tones.map((pc, index) => nearest(pc, required(targets[index], `targets[${index}]`)));
    let best: number[] | null = null;
    let bestCost = Infinity;
    for (let mask = 0; mask < 81; mask++) {
        let rest = mask;
        const notes = base.map((note) => {
            const shifted = note + ((rest % 3) - 1) * 12;
            rest = Math.floor(rest / 3);
            return shifted;
        });
        notes.sort((a, b) => a - b);
        const lowest = voiceAt(notes, 0);
        const highest = voiceAt(notes, 3);
        if (lowest < 55 || highest > 79 || highest - lowest > 22 || new Set(notes).size < 4) continue;
        const mean = (lowest + voiceAt(notes, 1) + voiceAt(notes, 2) + highest) / 4;
        const cost = previous
            ? notes.reduce((sum, note, index) => sum + Math.abs(note - voiceAt(previous, index)), 0) +
              Math.abs(mean - 66) * 0.2
            : Math.abs(mean - 66);
        if (cost < bestCost) {
            bestCost = cost;
            best = notes;
        }
    }
    return best ?? base.toSorted((a, b) => a - b);
}
