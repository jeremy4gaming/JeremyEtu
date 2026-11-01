// Le « humain moyen » (module d'aide, pas un fichier de test) : pilote les
// entrées via l'API d'entrée réelle. Voir journey-bots.ts pour la description.
import { DT, FOOT, Input, newTally, noteCatch, Sim, summarize, T, tallyStep, W } from './journey-bots-runtime.ts';
import type { BotState, HumanOptions, RideSummary } from './journey-bots-runtime.ts';
import { required } from '../../Scripts/shared/required.ts';

// V6 (ISS-042) — the « average human » through the real input API.
// Unlike the policies (which write state.pressed directly before every
// fixed step), this driver goes through exactly what the browser does:
// - Input.press(state, 'Space') on key down (refused during a wipeout /
//   stumble, or while another owner holds the input), and on key up
//   `journeyRelease` below, a line-for-line mirror of Scripts/entries/journey.js
//   release() (that module imports three.js; a test pins the mirror to it);
// - key events land between 60 Hz frames, each frame runs two 120 Hz steps
//   (Render.js accumulator), and every decision reaches the key after a human
//   reaction latency (HUMAN.latency) with seeded jitter.
// What the human does, from what is on screen (never the crest window, the
// ballistic prediction or the storm): hold when the ground ahead goes down;
// once the climb that follows has been ridden, let go when it flattens (crest,
// with noise: early or late); jump the telegraphed rocks and chasm lips (with
// noise, so some are missed); in the air, press again when falling close to a
// descending slope (the natural « dive »). No tricks at all.
export const HUMAN = Object.freeze({
    latency: 0.18, // s from what is seen to the key
    jitter: 0.06, // ± s added to each decision's latency
    look: 0.12, // s of ground read ahead of the board
    descend: -0.04, // slope ahead that starts a hold
    climbed: 0.08, // slope under the board that counts as « the climb »
    crest: 0.02,
    crestNoise: 0.16, // slope ahead that ends it (± noise / 2)
    rockLead: 0.3,
    rockNoise: 0.14, // s before a rock's front the jump is aimed (± noise / 2)
    lipLead: 0.08, // s before a chasm lip
    dive: 1.4, // u above the ground where a falling rider presses again
});

interface HumanMind {
    down: boolean;
    climbed: boolean;
    crest: number;
    rockAim: number;
    jumpAt: boolean;
    tapPending: boolean;
    tap?: boolean;
}
interface KeyState {
    down: boolean;
    queue: [number, boolean][]; // [due time, key down?]
}

function humanRandom(seed: number) {
    let a = seed >>> 0 || 1;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Scripts/entries/journey.js release(owner): keep in sync (journey-flow test).
export function journeyRelease(state: BotState, owner: string | number) {
    if (state.inputOwner !== owner) return;
    if (state.playing && !state.finished && !state.paused && state.pressed) {
        if (state.grounded || state.coyote > 0) Sim.jump(state);
        else Sim.releaseInAir(state);
    }
    Input.resetInput(state);
}

function groundSlope(state: BotState, x: number) {
    return W.gapAt(state.level, x) ? 0 : T.terrainSlope(state.level, x);
}

// Seconds until the next rock front / chasm lip on the lower line, else Infinity.
function hazardTime(state: BotState, kind: 'rock' | 'gap') {
    const act = Math.floor(state.x / W.ACT_LENGTH);
    let best = Infinity;
    for (let a = act; a <= act + 1; a++) {
        const layout = W.actLayout(state.level, a);
        if (!layout) continue;
        const fronts =
            kind === 'rock' ? layout.rocks.map((rock) => rock.x - rock.width * 0.4) : layout.gaps.map((gap) => gap.x0);
        for (const front of fronts) {
            const ahead = front - state.x;
            if (ahead > 0) best = Math.min(best, ahead / Math.max(1, state.speed));
        }
    }
    return best;
}

// Vise un rocher ou un bord de faille : une seule tentative par obstacle.
function aimHazards(state: BotState, mind: HumanMind, random: () => number) {
    const rock = hazardTime(state, 'rock');
    if (rock < mind.rockAim) {
        mind.rockAim = -1; // one attempt per rock
        mind.jumpAt = true;
    } else if (rock > 1.2 && mind.rockAim < 0) {
        mind.rockAim = HUMAN.rockLead + (random() - 0.5) * HUMAN.rockNoise;
    }
    if (hazardTime(state, 'gap') < HUMAN.lipLead) mind.jumpAt = true;
}

function jumpIntent(mind: HumanMind) {
    // Let go if holding; otherwise press now and let go next frame (a tap).
    if (mind.down) {
        mind.down = false;
        mind.jumpAt = false;
        return false;
    }
    mind.down = true;
    mind.tapPending = true;
    mind.jumpAt = false;
    return true;
}

// Tient la descente, lâche au sommet de la montée suivante.
function slopeIntent(state: BotState, mind: HumanMind, random: () => number) {
    const ahead = groundSlope(state, state.x + state.speed * HUMAN.look),
        here = groundSlope(state, state.x);
    if (!mind.down) {
        if (ahead < HUMAN.descend) {
            mind.down = true;
            mind.climbed = false;
        }
    } else {
        if (here > HUMAN.climbed) mind.climbed = true;
        if (mind.climbed && ahead < mind.crest) {
            mind.down = false;
            mind.crest = HUMAN.crest + (random() - 0.5) * HUMAN.crestNoise;
        }
    }
    return mind.down;
}

function groundedIntent(state: BotState, mind: HumanMind, random: () => number) {
    if (state.route !== 'skyway') aimHazards(state, mind, random);
    if (mind.jumpAt) return jumpIntent(mind);
    if (mind.tapPending) {
        mind.tapPending = false;
        mind.down = false;
        return false;
    }
    return slopeIntent(state, mind, random);
}

// Replonge quand il tombe près d'une pente descendante (la « plongée »).
function airIntent(state: BotState, mind: HumanMind) {
    const height = state.y - T.terrainHeight(state.level, state.x) - FOOT;
    if (state.vy < 0 && height < HUMAN.dive && groundSlope(state, state.x + state.speed * HUMAN.look) < 0) {
        mind.down = true;
        mind.climbed = false;
    } else if (state.vy >= 0) mind.down = false;
    return mind.down;
}

function humanIntent(state: BotState, mind: HumanMind, random: () => number) {
    if (state.wipeout > 0) {
        mind.down = false;
        mind.tap = false;
        return false;
    }
    if (state.grounded) return groundedIntent(state, mind, random);
    mind.tapPending = false;
    return airIntent(state, mind);
}

// Envoie les touches échues à `now` : frappe via Input.press, relâchement via journeyRelease.
function deliverKeys(state: BotState, keys: KeyState, now: number) {
    while (keys.queue.length && required(keys.queue[0], 'queue[0]')[0] <= now + 1e-9) {
        const [, down] = required(keys.queue.shift(), 'queue.shift()');
        if (down) keys.down = Input.press(state, 'Space');
        else if (keys.down) {
            journeyRelease(state, 'Space');
            keys.down = false;
        }
    }
}

// Programme le changement de touche après le temps de réaction humain, bruité.
function scheduleKey(keys: KeyState, want: boolean, now: number, random: () => number) {
    const last = keys.queue.length ? required(keys.queue.at(-1), 'queue.at(-1)')[1] : keys.down;
    if (want !== last) keys.queue.push([now + HUMAN.latency + (random() - 0.5) * 2 * HUMAN.jitter, want]);
}

// The average human through the input API; seed drives the human's own noise.
export function rideHuman(
    state: BotState,
    seconds: number,
    { seed = state.level?.seed ?? 1, stopOnCatch = true, onStep = null }: HumanOptions = {}
): RideSummary {
    const random = humanRandom(seed * 7919 + 17);
    const mind: HumanMind = {
        down: false,
        climbed: false,
        crest: HUMAN.crest,
        rockAim: -1,
        jumpAt: false,
        tapPending: false,
    };
    const keys: KeyState = { down: false, queue: [] };
    const tally = newTally();
    const frames = Math.round(seconds * 60);
    for (let frame = 0; frame < frames; frame++) {
        const now = frame / 60;
        scheduleKey(keys, humanIntent(state, mind, random), now, random);
        deliverKeys(state, keys, now);
        if (keys.down && !state.pressed) keys.down = false; // a wipeout / stumble dropped the input
        for (let k = 0; k < 2; k++) {
            Sim.step(state, DT);
            onStep?.(state);
            tallyStep(tally, state);
        }
        if (noteCatch(tally, state, stopOnCatch)) break;
    }
    return summarize(state, tally);
}
