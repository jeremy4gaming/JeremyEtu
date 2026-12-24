// The phase of a run: lobby, running, paused, crashed or finished. race-transitions.ts writes it; this module only
// reads it.

export interface RaceState {
    phase: 'lobby' | 'running' | 'paused' | 'crashed' | 'finished';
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
