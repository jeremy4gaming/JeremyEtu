// Names of the tricks on screen, in sentence case; the runtime writes them in capitals.
import { required } from '../../shared/required.ts';
import type { ComboKind } from './types.ts';

const SALTO = Object.freeze(['', 'Salto', 'Double salto', 'Triple salto', 'Quadruple salto']);
const TRICK_LABELS = {
    grab: 'Saisie',
    stretch: 'Saisie tendue',
    grind: 'Chant de pierre',
    cadence: 'Cadence',
    flipGrab: 'Salto saisi',
};

// turns: rotations (flip / reverse); grabbed: the same air held a grab
// (« … saisi »); quiet: Voyage / Zen (never a digit).
export function trickName(kind: ComboKind, turns = 1, grabbed = false, quiet = false) {
    if (kind !== 'flip' && kind !== 'reverse') return TRICK_LABELS[kind];
    const n = Math.max(1, Math.floor(turns));
    let name = n < SALTO.length ? required(SALTO[n], 'nom du salto') : quiet ? 'Saltos en cascade' : `Salto ×${n}`;
    if (kind === 'reverse') name += n < SALTO.length ? ' arrière' : ' (arrière)';
    return grabbed ? `${name} saisi` : name;
}
