// Phase de course unique d'Immersive : lobby, en cours, pause, éliminé ou terminé.
// Les transitions l'écrivent (race-transitions.js) ; ce module ne fait que la lire.

export type RaceState = { phase: string }

export function getRacePhase(race: RaceState) {
    return race.phase;
}

export function isRaceRunning(race: RaceState) {
    return race.phase === 'running';
}

export function acceptsInput(race: RaceState) {
    return race.phase === 'lobby' || race.phase === 'running';
}

export function isAlive(race: RaceState) {
    return race.phase !== 'crashed';
}

export function isFinished(race: RaceState) {
    return race.phase === 'finished';
}

export function hasStarted(race: RaceState) {
    return race.phase === 'running' || race.phase === 'paused' || race.phase === 'finished';
}
