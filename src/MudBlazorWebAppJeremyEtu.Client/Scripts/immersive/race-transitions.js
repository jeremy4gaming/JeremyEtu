// @ts-check
// Transitions de la phase de course Immersive. Chaque fonction écrit une seule phase,
// et ne change rien si la transition n'est pas permise depuis la phase courante.

export function resetRace(race, startImmediately) {
    race.phase = startImmediately ? 'running' : 'lobby';
}

export function startRace(race) {
    if (race.phase === 'lobby') {
        race.phase = 'running';
    }
}

export function resumeRace(race) {
    if (race.phase === 'paused') {
        race.phase = 'running';
    }
}

export function togglePauseRace(race) {
    if (race.phase === 'running') {
        race.phase = 'paused';
    } else if (race.phase === 'paused') {
        race.phase = 'running';
    }
}

export function completeRace(race) {
    race.phase = 'finished';
}

export function crashRace(race) {
    race.phase = 'crashed';
}
