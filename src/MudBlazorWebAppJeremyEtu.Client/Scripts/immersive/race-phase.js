// @ts-check
// Phase de course unique d'Immersive : lobby, en cours, pause, éliminé ou terminé.
// Les transitions l'écrivent (race-transitions.js) ; ce module ne fait que la lire.

export function getRacePhase(race) {
    return race.phase;
}

export function isRaceRunning(race) {
    return race.phase === 'running';
}

export function acceptsInput(race) {
    return race.phase === 'lobby' || race.phase === 'running';
}

export function isAlive(race) {
    return race.phase !== 'crashed';
}

export function isFinished(race) {
    return race.phase === 'finished';
}

export function hasStarted(race) {
    return race.phase === 'running' || race.phase === 'paused' || race.phase === 'finished';
}
