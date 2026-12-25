// Constants shared by the wildlife modules (runtime/wildlife/): depths, palette
// and the jitter of each slot.
import { Color } from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { hash } from '../../../shared/random.ts';

export const TAU = Math.PI * 2;
// Depths (world z). The rider is at z 1, the playfield band ends at -3.6.
export const Z = Object.freeze({
    skink: -4.9,
    flowers: -5.2,
    motes: -5.4,
    fennec: -6,
    perch: -6.2,
    caravan: -12.5,
    flock: -30,
    whales: -62,
    sky: -84,
});
export const FLOWERS = 14;
export const MAX_SKINKS = 4;

// Per-slot jitter (module constant, computed once).
const JITTER = new Float32Array(64 * 4);
for (let index = 0; index < JITTER.length; index++) JITTER[index] = hash(index >> 2, 900 + (index & 3));
export function jitter(slot: number, channel: number) {
    return required(JITTER[((slot & 63) << 2) | channel], 'jitter');
}

/** In linear light, as the instances take them. */
export const PALETTE = {
    bird: new Color(0x2b3342),
    birdNight: new Color(0x0d1322),
    crane: new Color(0x5d6470),
    fur: new Color(0xa39884),
    furDusk: new Color(0x3a3431),
    skink: new Color(0x6c6757),
    whale: new Color(0x4b505d),
    walker: new Color(0x2a2930),
    stem: new Color(0x4f6a57),
    petalA: new Color(0xd9c9f0),
    petalB: new Color(0xf1efe8),
    petalC: new Color(0xbcd6f0),
    firefly: new Color(0x9ff5c8),
    moth: new Color(0xd4e2ff),
    lantern: new Color(0xf2dcb0),
    fogbow: new Color(0xf3f1ff),
    veilA: new Color(0xb7a2ff),
    veilB: new Color(0x9fe2d5),
    star: new Color(0xdfe8ff),
    spray: new Color(0xe6dac3),
};
