import type { Chord } from './types.ts';

export const bassMidi = (pc: number): number => (pc < 9 ? 36 + pc : 24 + pc);
export const nearest = (pc: number, target: number): number => target + ((((pc - target) % 12) + 18) % 12) - 6;

export function voicePad(chord: Chord, previous: number[] | null): number[] {
    const targets = [57, 62, 67, 72];
    const base = chord.tones.map((pc, index) => nearest(pc, targets[index]));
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
        if (notes[0] < 55 || notes[3] > 79 || notes[3] - notes[0] > 22 || new Set(notes).size < 4) continue;
        const mean = (notes[0] + notes[1] + notes[2] + notes[3]) / 4;
        const cost = previous
            ? notes.reduce((sum, note, index) => sum + Math.abs(note - previous[index]), 0) + Math.abs(mean - 66) * 0.2
            : Math.abs(mean - 66);
        if (cost < bestCost) {
            bestCost = cost;
            best = notes;
        }
    }
    return best ?? base.toSorted((a, b) => a - b);
}
