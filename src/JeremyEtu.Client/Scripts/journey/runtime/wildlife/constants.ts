import { required } from '../../../shared/required.ts';
// Constants shared by the wildlife modules (runtime/wildlife/): depths, the palette,
// the per-slot jitter and the rare-event table.
import { RARE_EVENTS } from '../../wildlife.ts';
import { hash } from '../../world-sequence.ts';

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

// Linear-space palette ({ r, g, b }, filled from THREE.Color at creation).
export const PALETTE_HEX = Object.freeze({
    bird: 0x2b3342,
    birdNight: 0x0d1322,
    crane: 0x5d6470,
    fur: 0xa39884,
    furDusk: 0x3a3431,
    skink: 0x6c6757,
    whale: 0x4b505d,
    walker: 0x2a2930,
    stem: 0x4f6a57,
    petalA: 0xd9c9f0,
    petalB: 0xf1efe8,
    petalC: 0xbcd6f0,
    firefly: 0x9ff5c8,
    moth: 0xd4e2ff,
    lantern: 0xf2dcb0,
    fogbow: 0xf3f1ff,
    veilA: 0xb7a2ff,
    veilB: 0x9fe2d5,
    star: 0xdfe8ff,
    spray: 0xe6dac3,
});
export type PaletteKey = keyof typeof PALETTE_HEX;
export const FALLBACK_FOG = { r: 0.6, g: 0.62, b: 0.66 };

export const RARE: Readonly<Record<string, { readonly seconds: number; readonly name: string }>> = RARE_EVENTS;
