// Bots à politiques (module d'aide, pas un fichier de test) : seul le *moment
// d'appuyer* est décidé ici, comme le pouce d'un joueur. Voir journey-bots.ts
// pour la description des politiques.
import { rideHuman } from './journey-bots-human.ts';
import { DT, FOOT, newTally, noteCatch, Sim, summarize, T, tallyStep, TAU, W } from './journey-bots-runtime.ts';
import type { BotState, Policy, RideOptions, RideSummary } from './journey-bots-runtime.ts';

interface AirPlan {
    air: number;
    turns: number;
    back: boolean;
    start: number;
    end: number;
    grabbed: boolean;
    tapping: number;
}
interface BotPlan {
    air: AirPlan | null;
    lastDir: 'front' | 'back';
}

function hold(state: BotState) {
    state.pressed = true;
    state.inputOwner = 'Space';
}
function letGo(state: BotState) {
    state.pressed = false;
    state.inputOwner = null;
}
// Journey.razor.js release(): grounded (or coyote) → jump, airborne → grab tap.
function release(state: BotState) {
    if (state.grounded || state.coyote > 0) Sim.jump(state);
    else Sim.releaseInAir(state);
    letGo(state);
    state.charge = 0;
}

// Ballistic look-ahead with the runtime's own air rules (no rails / decks):
// seconds until touchdown and until the apex.
function predictAir(state: BotState) {
    const level = state.level;
    let x = state.x,
        y = state.y,
        vy = state.vy,
        t = 0;
    const v = state.speed;
    let apex = vy > 0 ? -1 : 0;
    for (let i = 0; i < 900; i++) {
        vy -= W.airGravity(v) * DT;
        y += vy * DT;
        x += v * DT;
        t += DT;
        if (apex < 0 && vy <= 0) apex = t;
        if (W.gapAt(level, x)) continue;
        const ground = state.route === 'skyway' ? W.skywayHeight(level, x, T.terrainHeight(level, x)) : null;
        if (y <= (ground ?? T.terrainHeight(level, x)) + FOOT) break;
    }
    return { air: t, apex: Math.max(0, apex) };
}

function hazardAhead(state: BotState, reach: number) {
    const layout = W.actLayout(state.level, Math.floor(state.x / W.ACT_LENGTH));
    if (!layout) return false;
    for (const gap of layout.gaps)
        if (gap.x0 - state.x > 0 && gap.x0 - state.x < Math.max(0.6, state.speed * DT * 3)) return true;
    for (const rock of layout.rocks) {
        const ahead = rock.x - rock.width / 2 - state.x;
        if (ahead > 0 && ahead < reach) return true;
    }
    return false;
}

function decideHold(state: BotState) {
    if (state.grounded) {
        if (!state.pressed && state.wipeout === 0) hold(state);
    } else if (state.pressed && state.coyote <= 0) letGo(state);
}

// Rails: ride, hop near the end (cadence window) when holding.
function decideRail(state: BotState, end: number) {
    if (!state.pressed) hold(state);
    else if (end - state.x < Math.max(3, state.speed * 0.2)) release(state);
}

function decideGround(state: BotState, plan: BotPlan) {
    plan.air = null;
    if (state.rail) {
        decideRail(state, state.rail.x1);
        return;
    }
    const slope = W.gapAt(state.level, state.x) ? 0 : T.terrainSlope(state.level, state.x);
    const rockReach = state.speed * 0.16 + 0.8;
    if (state.pressed && (hazardAhead(state, rockReach) || (state.holdTime > 0.1 && Sim.crestWindow(state)))) {
        release(state);
        return;
    }
    if (!state.pressed && (slope < -0.03 || hazardAhead(state, rockReach + state.speed * 0.1))) hold(state);
}

// Planifie une fois par saut, juste après le décollage : nombre de tours et sens.
function planAir(state: BotState, policy: Policy, plan: BotPlan): AirPlan {
    if (plan.air) return plan.air;
    const { air, apex } = predictAir(state);
    const spinTime = (n: number) => (n * TAU - 0.3) / Sim.AIR_SPIN_RATE;
    let turns = 0;
    while (Sim.AIR_SPIN_DELAY + spinTime(turns + 1) <= air - 0.08) turns++;
    turns = Math.min(turns, policy === 'singles' ? 1 : 4);
    const back =
        policy === 'tricks' &&
        turns >= 1 &&
        plan.lastDir === 'front' &&
        air - Math.max(apex + DT * 2, Sim.AIR_SPIN_DELAY) - 0.08 >= spinTime(turns);
    const start = back ? Math.max(apex + DT * 2, Sim.AIR_SPIN_DELAY) : 0;
    const planned: AirPlan = { air, turns, back, start, end: start + spinTime(turns), grabbed: false, tapping: 0 };
    plan.air = planned;
    plan.lastDir = back ? 'back' : 'front';
    return planned;
}

function decideAir(state: BotState, p: AirPlan) {
    const t = state.airTime;
    if (state.wing) {
        letGo(state);
        return;
    }
    if (p.tapping > 0) {
        p.tapping--;
        if (p.tapping === 0) release(state);
        return;
    }
    if (p.turns > 0 && state.airRotation < p.turns * TAU - 0.3) {
        if (t >= p.start) {
            if (!state.pressed) hold(state);
        }
        return;
    }
    if (state.pressed) {
        letGo(state);
        return;
    }
    const angle = Math.abs(Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation)));
    const left = p.air - t;
    if (!p.grabbed && t >= 0.25 && angle < 0.5 && left > 0.55) {
        p.grabbed = true;
        hold(state);
        p.tapping = 2;
    }
}

// One bot decision before a step. plan: per-air memory.
function decide(state: BotState, policy: Policy, plan: BotPlan) {
    if (policy === 'passive') return;
    if (policy === 'hold') {
        decideHold(state);
        return;
    }
    if (state.wipeout > 0) {
        letGo(state);
        return;
    }
    if (state.grounded) {
        decideGround(state, plan);
        return;
    }
    if (policy === 'crest') {
        if (state.pressed) letGo(state);
        return;
    }
    decideAir(state, planAir(state, policy, plan));
}

// Rides `seconds` (or until the storm catches the rider). Returns the summary.
// onStep(state) runs after every step (assertions).
export function ride(
    state: BotState,
    policy: Policy,
    seconds: number,
    { stopOnCatch = true, onStep = null }: RideOptions = {}
): RideSummary {
    if (policy === 'human') return rideHuman(state, seconds, { stopOnCatch, onStep });
    const plan: BotPlan = { air: null, lastDir: 'back' };
    const tally = newTally();
    const limit = Math.round(seconds / DT);
    for (let i = 0; i < limit; i++) {
        decide(state, policy, plan);
        Sim.step(state, DT);
        onStep?.(state);
        tallyStep(tally, state);
        if (noteCatch(tally, state, stopOnCatch)) break;
    }
    return summarize(state, tally);
}
