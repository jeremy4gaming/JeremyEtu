// Pure, deterministic combo chain and landing classification for Horizons.
// No DOM, audio or Three.js: the runtime owns feedback, this owns the numbers.
//
// Risk/reward comes from tricks. Only a trick (extendCombo = legacy clean flip,
// or comboTrick below) opens a chain and fully refreshes its grace. Relics and
// skyway entry are "support" actions
// (supportCombo): they never open a chain and add points at stake, but only the
// first COMBO_SUPPORT_LINKS support links after each trick also add a link and
// top the grace up by COMBO_SUPPORT_TOPUP. One flip followed by passive riding
// therefore banks within COMBO_GRACE + COMBO_SUPPORT_LINKS * COMBO_SUPPORT_TOPUP
// (2.8 s) of grounded time and peaks at 2 + 2 = 4 links (x2; 3 + 2 = 5 links,
// still x2, with comboTrick's variety link).
//
// L'implémentation est dans ./combo/ : tables de réglage, état de chaîne, figures élargies,
// noms et classification des atterrissages. Ce fichier est le point d'entrée public.
export * from './combo/types.ts';
export * from './combo/tuning.ts';
export * from './combo/chain.ts';
export * from './combo/tricks.ts';
export * from './combo/names.ts';
export * from './combo/landing.ts';
