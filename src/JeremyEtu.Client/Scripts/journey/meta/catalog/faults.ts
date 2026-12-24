// Faults that missions and achievements share.
import type { Step } from '../goals.ts';

export const FALL: Step = { on: 'wipeout' };
export const HARD_LANDING: Step = { on: 'landing', where: { kind: 'difficult' } };
