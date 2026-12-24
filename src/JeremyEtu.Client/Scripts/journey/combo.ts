// The chain of tricks, and the kinds of landings. Pure: the runtime owns the feedback, this owns the numbers.
//
// Only a trick opens a chain and gives its whole grace back. A relic or the way up to the deck is support: it adds points
// at stake, but only the first COMBO_SUPPORT_LINKS after each trick add a link and COMBO_SUPPORT_TOPUP of grace. One trick
// followed by a passive ride therefore banks within seconds, at ×2: riding without doing anything never pays.
//
// The parts are in ./combo/.
export * from './combo/types.ts';
export * from './combo/tuning.ts';
export * from './combo/chain.ts';
export * from './combo/tricks.ts';
export * from './combo/names.ts';
export * from './combo/landing.ts';
