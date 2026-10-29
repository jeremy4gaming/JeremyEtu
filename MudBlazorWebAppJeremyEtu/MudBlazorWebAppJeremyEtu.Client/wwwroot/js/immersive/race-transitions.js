// Transitions de la course Immersive. Chaque fonction nomme une transition et
// écrit exactement les mêmes drapeaux qu'avant ; la phase reste lue par race-phase.js.

export function resetRace(race, startImmediately) {
    race.runStarted = startImmediately;
    race.levelCompleted = false;
    race.paused = false;
    race.physics.alive = true;
}

export function startRace(race) {
    race.runStarted = true;
}

export function resumeRace(race) {
    race.paused = false;
}

export function togglePauseRace(race) {
    race.paused = !race.paused;
}

export function completeRace(race) {
    race.paused = true;
    race.levelCompleted = true;
}

export function crashRace(race) {
    race.physics.alive = false;
    race.runStarted = false;
    race.paused = true;
    race.levelCompleted = false;
}
