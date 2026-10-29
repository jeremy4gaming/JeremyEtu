// Phase de course dérivée des drapeaux de l'état Immersive.
// Ne modifie rien : sert uniquement à centraliser les règles de transition lues.

export function getRacePhase(race) {
    if (race.levelCompleted) {
        return 'finished';
    }
    if (!race.physics.alive) {
        return 'crashed';
    }
    if (!race.runStarted) {
        return 'lobby';
    }
    if (race.paused) {
        return 'paused';
    }
    return 'running';
}

export function isRaceRunning(race) {
    return getRacePhase(race) === 'running';
}
