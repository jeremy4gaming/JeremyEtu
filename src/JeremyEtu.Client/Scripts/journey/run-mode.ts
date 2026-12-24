// The ways to play, and the two lines of a landscape. Apart, for the rules to know them without knowing the runtime.

export const RUN_MODES = ['libre', 'zen', 'voyage'] as const;
export type RunMode = (typeof RUN_MODES)[number];

/** The sand, or the deck above it. */
export type TrackRoute = 'ground' | 'skyway';
