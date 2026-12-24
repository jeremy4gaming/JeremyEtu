// --- Sounds of the ride, read from the state each frame ---------------------
// Board carve while riding sand (not on a rail, not in a recovery); hushed the
// moment the board leaves it. One whirr per completed air turn, rising.
import { playSfx } from './cues.ts';
import type { AudioGraph, RideState } from './types.ts';
import type { JourneyState } from '../state.ts';

const TURN = Math.PI * 2;
// A turn's whirr fires this far (rad) before the turn completes, so its
// swell peaks as the board comes round (landings count a turn at -0.5 rad).
export const SPIN_LEAD = 0.3;

function rideState(audio: AudioGraph): RideState {
    return (audio.ride ??= {
        carving: false,
        carve: { speed: 0, pump: false },
        turns: 0,
        spin: { turn: 0, back: false },
    });
}

export function updateRideSfx(state: JourneyState) {
    const audio = state.audio;
    const sfx = state.sfx;
    if (!audio || !sfx) return;
    const ride = rideState(audio);
    const audible = state.sound && state.volumes.sfx > 0 && state.playing && !state.paused;
    carveSfx(state, ride, sfx, audible);
    if (state.grounded || state.rail || state.wing) {
        ride.turns = 0;
        return;
    }
    spinSfx(state, ride, audible);
}

function carveSfx(state: JourneyState, ride: RideState, sfx: NonNullable<JourneyState['sfx']>, audible: boolean) {
    if (audible && state.grounded && !state.rail && state.wipeout === 0) {
        ride.carve.speed = state.speed;
        ride.carve.pump = state.pumping;
        ride.carving = sfx.play('carve', ride.carve) || ride.carving;
    } else if (ride.carving) {
        ride.carving = false;
        sfx.hushCarve();
    }
}

function spinSfx(state: JourneyState, ride: RideState, audible: boolean) {
    const turns = Math.floor((state.airRotation + SPIN_LEAD) / TURN);
    if (turns <= ride.turns) return;
    ride.turns = turns;
    if (!audible) return;
    ride.spin.turn = turns;
    ride.spin.back = state.spinDir > 0;
    playSfx(state, 'spin', ride.spin);
}
