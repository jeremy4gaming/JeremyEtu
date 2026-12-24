// Rare events: triggered once per act in its event window, drawn by envelope and
// ended by their own schedule. This file holds the trigger, the dispatch and the
// ground events (bloom, caravan); the sky and sea events are in rare-sky.ts.
import { required } from '../../../shared/required.ts';
import { EVENT_WINDOW, eventEnvelope, eventPlan, eventVariant, smooth } from '../../wildlife.ts';
import type { JourneyState } from '../state.ts';
import { terrainHeight } from '../track.ts';
import { playSfx } from '../audio.ts';
import { FLOWERS, RARE, Z, jitter } from './constants.ts';
import { shade } from './ink.ts';
import { put } from './pool.ts';
import { drawConstellation, drawCranes, drawFogbow, drawLeviathans, drawMoonVeil } from './rare-sky.ts';
import { onScreen } from './view.ts';
import type { Ink, WildlifeFrame, WildlifeSystem } from './types.ts';

const WALKERS = 7;

export function triggerEvent(
    state: JourneyState,
    wildlife: WildlifeSystem,
    seed: number,
    act: number,
    local: number,
    frame: WildlifeFrame
) {
    if (!state.playing || state.finished || state.paused || wildlife.checkedAct === act) return;
    if (local < EVENT_WINDOW.start || local >= EVENT_WINDOW.end) return;
    wildlife.checkedAct = act;
    if (wildlife.event) return;
    const id = eventPlan(seed, wildlife.plan.biome, act, wildlife.conditions);
    if (!id) return;
    const rare = required(RARE[id], 'RARE[id]');
    wildlife.event = rare.seconds > 0 ? id : null;
    wildlife.eventAct = act;
    wildlife.eventAge = 0;
    wildlife.eventSeconds = rare.seconds;
    wildlife.eventVariant = eventVariant(seed, act);
    wildlife.eventCamX = frame.camX;
    wildlife.eventX = state.x;
    wildlife.lastEvent = id;
    wildlife.sightings++;
    if (id === 'bloom') {
        for (let index = 0; index < FLOWERS; index++) {
            const fx = state.x + 12 + index * 6 + jitter(index + 30, 0) * 3;
            wildlife.flowerX[index] = fx;
            wildlife.flowerY[index] = terrainHeight(state, fx);
            wildlife.flowerZ[index] = Z.flowers - jitter(index + 30, 1) * 3.2;
        }
    }
    wildlife.sfx.kind = id;
    playSfx(state, 'rareEvent', wildlife.sfx);
}

export function advanceEvent(wildlife: WildlifeSystem, dt: number) {
    if (!wildlife.event) return;
    wildlife.eventAge += dt;
    if (wildlife.eventAge >= wildlife.eventSeconds) wildlife.event = null;
}

export function drawEvent(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const env = eventEnvelope(wildlife.eventAge, wildlife.eventSeconds);
    switch (wildlife.event) {
        case 'leviathan':
            drawLeviathans(wildlife, frame, fog, env);
            break;
        case 'cranes':
            drawCranes(wildlife, frame, fog, env);
            break;
        case 'fogbow':
            drawFogbow(wildlife, frame, env);
            break;
        case 'caravan':
            drawCaravan(state, wildlife, frame, fog, env);
            break;
        case 'bloom':
            drawBloom(wildlife, frame, fog, x);
            break;
        case 'moonVeil':
            drawMoonVeil(wildlife, frame, env);
            break;
        case 'constellation':
            drawConstellation(wildlife, frame, env);
            break;
        default:
            break;
    }
}

// Caravane de lanternes: walkers on the backdrop ground ahead, lanterns swinging.
function drawCaravan(state: JourneyState, wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, env: number) {
    const p = wildlife.palette,
        t = wildlife.time,
        age = wildlife.eventAge;
    const walker = shade(
        wildlife.inks.walker,
        fog,
        p.walker,
        p.birdNight,
        wildlife.conditions.night * 0.3,
        1 - (1 - (0.2 + wildlife.haze)) * env
    );
    const start = wildlife.eventX + 24 + wildlife.eventVariant * 6;
    let passed = true;
    for (let index = 0; index < WALKERS; index++) {
        const wx = start + index * 1.35 + age * 1.1;
        if (wx > frame.camX - frame.halfW - 3) passed = false;
        if (!onScreen(frame, wx, 2)) continue;
        const ground = terrainHeight(state, wx) - 0.1;
        const bob = Math.abs(Math.sin(age * 4 + index * 1.3)) * 0.05;
        const figures = wildlife.figures;
        put(figures, wx, ground + 0.36 + bob, Z.caravan, 0, 0.3, 0.72, 0.3, walker.r, walker.g, walker.b);
        put(figures, wx + 0.03, ground + 0.78 + bob, Z.caravan, 0, 0.17, 0.2, 0.17, walker.r, walker.g, walker.b);
        put(figures, wx - 0.15, ground + 0.54 + bob, Z.caravan, 0.2, 0.28, 0.3, 0.28, walker.r, walker.g, walker.b);
        if (index % 2 === 0) {
            const k = env * 0.75 * (0.85 + 0.15 * Math.sin(t * 2.7 + index));
            put(
                wildlife.motes,
                wx + 0.24 + Math.sin(age * 4 + index) * 0.04,
                ground + 0.62 + bob,
                Z.caravan + 0.3,
                0,
                0.3,
                0.3,
                1,
                p.lantern.r * k,
                p.lantern.g * k,
                p.lantern.b * k
            );
        }
    }
    if (passed && age > 2) wildlife.event = null;
}

// Floraison: after the rain, flowers open on the backdrop as the rider nears.
function drawBloom(wildlife: WildlifeSystem, frame: WildlifeFrame, fog: Ink, x: number) {
    const p = wildlife.palette,
        t = wildlife.time;
    const stem = shade(
        wildlife.inks.stem,
        fog,
        p.stem,
        p.birdNight,
        wildlife.conditions.night * 0.5,
        0.1 + wildlife.haze
    );
    const petal = wildlife.inks.petal;
    let passed = true;
    for (let index = 0; index < FLOWERS; index++) {
        const fx = required(wildlife.flowerX[index], 'flowerX[index]');
        if (fx > frame.camX - frame.halfW - 2) passed = false;
        if (!onScreen(frame, fx, 1)) continue;
        const open = smooth(x, fx - 20, fx - 12);
        if (open <= 0) continue;
        const fy = required(wildlife.flowerY[index], 'flowerY[index]'),
            fz = required(wildlife.flowerZ[index], 'flowerZ[index]');
        const sway = Math.sin(t * 1.3 + index * 1.7) * 0.12;
        put(wildlife.figures, fx, fy + 0.2 * open, fz, sway * 0.5, 0.035, 0.42 * open, 0.035, stem.r, stem.g, stem.b);
        const tone = index % 3 === 0 ? p.petalA : index % 3 === 1 ? p.petalB : p.petalC;
        shade(petal, fog, tone, p.birdNight, wildlife.conditions.night * 0.5, 0.08 + wildlife.haze);
        put(
            wildlife.figures,
            fx + sway * 0.2,
            fy + 0.44 * open,
            fz,
            sway,
            0.22 * open,
            0.15 * open,
            0.22 * open,
            petal.r,
            petal.g,
            petal.b
        );
    }
    if (passed) wildlife.event = null;
}
