// Kinds of tricks that the logbook counts: a back flip is a kind of its own.
export const TRICK_KINDS = ['flip', 'reverse', 'grab', 'grind', 'cadence'] as const;
export type TrickKind = (typeof TRICK_KINDS)[number];
