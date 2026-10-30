// @ts-check
// Phase de course unique d'Immersive : lobby, en cours, pause, éliminé ou terminé.
// Les transitions l'écrivent (race-transitions.js) ; ce module ne fait que la lire.

/** @typedef {{ phase: string }} RaceState */

/** @param {RaceState} race */
export function getRacePhase(race) {
    return race.phase;
}

/** @param {RaceState} race */
export function isRaceRunning(race) {
    return race.phase === 'running';
}

/** @param {RaceState} race */
export function acceptsInput(race) {
    return race.phase === 'lobby' || race.phase === 'running';
}

/** @param {RaceState} race */
export function isAlive(race) {
    return race.phase !== 'crashed';
}

/** @param {RaceState} race */
export function isFinished(race) {
    return race.phase === 'finished';
}

/** @param {RaceState} race */
export function hasStarted(race) {
    return race.phase === 'running' || race.phase === 'paused' || race.phase === 'finished';
}
