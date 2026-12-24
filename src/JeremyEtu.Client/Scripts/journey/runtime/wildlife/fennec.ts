// Fennec: watches from a crest behind the lane, trots ahead of the rider for
// 2.4 s (never closer than 2.5 u on screen), then dives behind a dune.
import type { JourneyState } from '../state.ts';
import { terrainHeight } from '../track.ts';
import { TAU, Z } from './constants.ts';
import { shade } from './ink.ts';
import { put, putPart } from './pool.ts';
import { onScreen } from './view.ts';
import type { Ink, WildlifeFrame, WildlifePool, WildlifeSystem } from './types.ts';
import { smoothstep } from '../../../shared/math.ts';

const FENNEC_SIZE = 1.15;

export function drawFennec(
    state: JourneyState,
    wildlife: WildlifeSystem,
    frame: WildlifeFrame,
    fog: Ink,
    x: number,
    dt: number
) {
    const fennec = wildlife.fennec,
        t = wildlife.time;
    approachFennec(wildlife, x, t);
    if (fennec.phase === 0) return;
    if (!advanceFennec(fennec, x, t)) return;
    if (fennec.phase >= 2) moveFennec(fennec, state.speed, x, dt);
    if (!onScreen(frame, fennec.x, 2)) return;
    const c = wildlife.conditions,
        p = wildlife.palette;
    const fur = shade(
        wildlife.inks.fur,
        fog,
        p.fur,
        p.furDusk,
        c.sunset * 0.5 + c.night * 0.8 + c.dawn * 0.3,
        0.1 + wildlife.haze
    );
    const dive = fennec.phase === 3 ? smoothstep(t - fennec.start, 0, 0.7) : 0;
    const z = Z.fennec - dive * 4;
    const ground = terrainHeight(state, fennec.x) - dive * 1.4;
    if (fennec.phase === 1) {
        drawSitting(wildlife.figures, fur, fennec.x, ground, z, t);
        return;
    }
    drawTrotting(wildlife.figures, fur, fennec.x, ground, z, fennec.stride);
}

// Idle until the rider is close: sit up on a lit approach, or appear on the spot.
function approachFennec(wildlife: WildlifeSystem, x: number, t: number) {
    const plan = wildlife.plan,
        fennec = wildlife.fennec,
        c = wildlife.conditions;
    if (!(fennec.phase === 0 && plan.fennec && fennec.act !== plan.act)) return;
    const lit = (c.sunset > 0.2 || c.dawn > 0.2) && c.night < 0.6 && wildlife.stormW < 0.3 && c.visibility > 0.6;
    if (x >= plan.fennecX - 7 || (!lit && x > plan.fennecX - 30)) fennec.act = plan.act;
    else if (lit && x > plan.fennecX - 30) {
        fennec.phase = 1;
        fennec.act = plan.act;
        fennec.x = plan.fennecX;
        fennec.start = t;
        fennec.speed = 0;
        fennec.stride = 0;
    }
}

// Sit (1) until the rider passes, trot (2), dive (3), then idle (0). False once idle.
function advanceFennec(fennec: WildlifeSystem['fennec'], x: number, t: number): boolean {
    const age = t - fennec.start;
    if (fennec.phase === 1 && x > fennec.x - 7) {
        fennec.phase = 2;
        fennec.start = t;
    } else if (fennec.phase === 2 && age > 2.4) {
        fennec.phase = 3;
        fennec.start = t;
    } else if (fennec.phase === 3 && age > 0.7) {
        fennec.phase = 0;
        return false;
    }
    return true;
}

function moveFennec(fennec: WildlifeSystem['fennec'], speed: number, x: number, dt: number) {
    const riderSpeed = Math.max(4, Math.min(30, speed || 8));
    const target = fennec.phase === 2 ? riderSpeed * 1.02 + 0.5 : riderSpeed * 0.6;
    fennec.speed += (target - fennec.speed) * Math.min(1, dt * 5);
    fennec.x += fennec.speed * dt;
    if (fennec.phase === 2) fennec.x = Math.max(fennec.x, x + 2.5);
    fennec.stride += fennec.speed * dt;
}

function drawSitting(figures: WildlifePool, fur: Ink, bx: number, by: number, z: number, t: number) {
    const size = FENNEC_SIZE;
    const look = Math.sin(t * 1.7) * 0.06;
    putPart(figures, fur, bx, by, z, 1, 0, 0, 0, 0.3 * size, 0.5, 0.56 * size, 0.24 * size, 0.2 * size);
    putPart(figures, fur, bx, by, z, 1, 0, 0, 0.2 * size, 0.6 * size, look, 0.24 * size, 0.2 * size, 0.18 * size);
    putPart(figures, fur, bx, by, z, 1, 0, 0, 0.17 * size, 0.8 * size, -0.2, 0.07 * size, 0.22 * size, 0.05 * size);
    putPart(figures, fur, bx, by, z, 1, 0, 0, 0.26 * size, 0.8 * size, 0.15, 0.07 * size, 0.22 * size, 0.05 * size);
    putPart(
        figures,
        fur,
        bx,
        by,
        z,
        1,
        0,
        0,
        -0.36 * size,
        0.08 * size,
        -0.1 + look,
        0.36 * size,
        0.12 * size,
        0.12 * size
    );
    putPart(figures, fur, bx, by, z, 1, 0, 0, 0.16 * size, 0.14 * size, 0, 0.06 * size, 0.28 * size, 0.06 * size);
    putPart(figures, fur, bx, by, z, 1, 0, 0, -0.12 * size, 0.08 * size, 1.2, 0.06 * size, 0.16 * size, 0.06 * size);
}

function drawTrotting(figures: WildlifePool, fur: Ink, x: number, ground: number, z: number, stride: number) {
    const size = FENNEC_SIZE;
    const cycle = stride * (TAU / 0.9);
    const bob = Math.abs(Math.sin(cycle)) * 0.04 * size;
    const by = ground + bob;
    putPart(figures, fur, x, by, z, 1, 0, 0, 0, 0.32 * size, 0, 0.62 * size, 0.22 * size, 0.2 * size);
    putPart(figures, fur, x, by, z, 1, 0, 0, 0.38 * size, 0.44 * size, 0, 0.24 * size, 0.2 * size, 0.18 * size);
    putPart(figures, fur, x, by, z, 1, 0, 0, 0.52 * size, 0.4 * size, 0, 0.12 * size, 0.08 * size, 0.08 * size);
    putPart(figures, fur, x, by, z, 1, 0, 0, 0.33 * size, 0.62 * size, -0.25, 0.07 * size, 0.22 * size, 0.05 * size);
    putPart(figures, fur, x, by, z, 1, 0, 0, 0.41 * size, 0.62 * size, 0.1, 0.07 * size, 0.22 * size, 0.05 * size);
    putPart(
        figures,
        fur,
        x,
        by,
        z,
        1,
        0,
        0,
        -0.42 * size,
        0.36 * size,
        0.3 + Math.sin(cycle) * 0.1,
        0.34 * size,
        0.12 * size,
        0.12 * size
    );
    const reach = 0.12 * size;
    for (let leg = 0; leg < 4; leg++) {
        const px = (leg < 2 ? 0.2 - leg * 0.05 : -0.2 + (leg - 2) * 0.05) * size;
        const swing = Math.sin(cycle + (leg === 0 || leg === 3 ? 0 : Math.PI)) * 0.55;
        put(
            figures,
            x + px + reach * Math.sin(swing),
            by + 0.26 * size - reach * Math.cos(swing),
            z,
            swing,
            0.05 * size,
            0.24 * size,
            0.05 * size,
            fur.r,
            fur.g,
            fur.b
        );
    }
}
