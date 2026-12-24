// Transitions between the phases of a run. Each function writes one phase, and changes nothing when the current one
// does not allow it.
import type { RaceState } from './race-phase.ts';

export function resetRace(race: RaceState, startImmediately: boolean) {
    race.phase = startImmediately ? 'running' : 'lobby';
}

export function startRace(race: RaceState) {
    if (race.phase === 'lobby') {
        race.phase = 'running';
    }
}

export function resumeRace(race: RaceState) {
    if (race.phase === 'paused') {
        race.phase = 'running';
    }
}

export function togglePauseRace(race: RaceState) {
    if (race.phase === 'running') {
        race.phase = 'paused';
    } else if (race.phase === 'paused') {
        race.phase = 'running';
    }
}

export function completeRace(race: RaceState) {
    race.phase = 'finished';
}

export function crashRace(race: RaceState) {
    race.phase = 'crashed';
}
