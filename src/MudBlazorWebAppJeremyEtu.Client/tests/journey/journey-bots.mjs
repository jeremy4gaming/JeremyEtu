// Horizons 3.0 Flow V3 — deterministic rider bots over the real runtime step()
// (shared by tests/journey-storm.test.mjs and journey-flow.test.mjs; not a test
// file itself). Presentation imports of Simulation.js are replaced by stubs, so
// the whole motion, scoring, Flow and storm come from the runtime modules.
//
// Policies (only *when to press* is decided here, like a player's thumb):
// - 'passive': never presses.
// - 'hold':    holds whenever grounded (dives everywhere) and never times a
//              release: it lets go only once airborne past the coyote window, so
//              it never jumps (rocks and chasms catch it) and never spins.
// - 'crest':   holds in the dips, releases in the crest window, at chasm lips
//              and before rocks; lets go in the air (no tricks).
// - 'tricks':  'crest' + air tricks planned from a ballistic prediction of the
//              landing: as many clean turns as the air allows (front when the
//              spin can start rising, alternating with back flips started after
//              the apex when the descent is long enough), then a grab tap if
//              there is still time, else a grab alone on short airs.
// - 'singles': 'tricks' capped at one forward turn per air (a casual trickster).
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';

const stubs = {
    'World.ts': 'export function updateChunks() {} export function disposeObject() {}',
    'RiderPose.ts': 'export function updateRider() {}',
    'Feedback.ts': ['landingFeedback', 'pickupFeedback', 'grindFeedback', 'cadenceFeedback', 'grabFeedback',
        'glideFeedback'].map(name => `export function ${name}() {}`).join('\n')
        + '\nexport function announce(state, message) { (globalThis.__notices ??= []).push(message); }'
        + '\nexport function noticeFree() { return true; }',
    'Audio.ts': 'export function playSfx() {} export function musicSting() {} export function musicAccent() {}',
    'Hud.ts': 'export function saveBest() {}'
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (context.parentURL?.includes('/runtime/Simulation.ts')) {
            const name = Object.keys(stubs).find(file => specifier.startsWith(`./${file}`));
            if (name) return { url: `data:text/javascript,${encodeURIComponent(stubs[name])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    }
});

export const T = await import('../../Scripts/journey/Terrain.ts');
export const W = await import('../../Scripts/journey/WorldSequence.ts');
export const Sim = await import('../../Scripts/journey/runtime/Simulation.ts');
export const Input = await import('../../Scripts/journey/runtime/Input.ts');
const { createState } = await import('../../Scripts/journey/runtime/State.ts');
const { createEventBus, validateEvent } = await import('../../Scripts/journey/meta/Events.ts');
const { LEVEL_IDS } = await import('../../Scripts/journey/meta/Catalog.ts');

export const DT = 1 / 120;
export const IDS = Object.values(LEVEL_IDS);
const readLevel = async id => JSON.parse(await readFile(new URL(`../../wwwroot/journey-levels/${id}.json`, import.meta.url), 'utf8'));
export const RAW = Object.fromEntries(await Promise.all(IDS.map(async id => [id, await readLevel(id)])));

const TAU = Math.PI * 2;
const FOOT = 0.45;

// A playing state on seeded terrain, with every event validated and recorded.
export function makeRun(id, seed, mode = 'libre', { strict = true } = {}) {
    const state = createState();
    state.level = mode === 'voyage' ? RAW[id] : T.seededLevel(RAW[id], seed, mode);
    state.mode = mode;
    state.events = createEventBus({ onError: error => { throw error; } });
    const events = [];
    state.events.on('*', (payload, type) => {
        if (strict) {
            const error = validateEvent(type, payload);
            if (error) throw new Error(error);
        }
        events.push([type, payload]);
    });
    Sim.resetPlayer(state);
    state.onboard = Sim.ONBOARD_ALL;   // no hints
    state.playing = true;
    state.recorded = events;
    return state;
}

function hold(state) { state.pressed = true; state.inputOwner = 'Space'; }
function letGo(state) { state.pressed = false; state.inputOwner = null; }
// Journey.razor.js release(): grounded (or coyote) → jump, airborne → grab tap.
function release(state) {
    if (state.grounded || state.coyote > 0) Sim.jump(state); else Sim.releaseInAir(state);
    letGo(state);
    state.charge = 0;
}

// Ballistic look-ahead with the runtime's own air rules (no rails / decks):
// seconds until touchdown and until the apex.
function predictAir(state) {
    const level = state.level;
    let x = state.x, y = state.y, vy = state.vy, t = 0;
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

function hazardAhead(state, reach) {
    const layout = W.actLayout(state.level, Math.floor(state.x / W.ACT_LENGTH));
    if (!layout) return false;
    for (const gap of layout.gaps) if (gap.x0 - state.x > 0 && gap.x0 - state.x < Math.max(.6, state.speed * DT * 3)) return true;
    for (const rock of layout.rocks) {
        const ahead = rock.x - rock.width / 2 - state.x;
        if (ahead > 0 && ahead < reach) return true;
    }
    return false;
}

// One bot decision before a step. plan: per-air memory.
function decide(state, policy, plan) {
    if (policy === 'passive') return;
    if (policy === 'hold') {
        if (state.grounded) { if (!state.pressed && state.wipeout === 0) hold(state); }
        else if (state.pressed && state.coyote <= 0) letGo(state);
        return;
    }
    if (state.wipeout > 0) { letGo(state); return; }
    if (state.grounded) {
        plan.air = null;
        if (state.rail) {
            // Rails: ride, hop near the end (cadence window) when holding.
            if (!state.pressed) hold(state);
            else if (state.rail.x1 - state.x < Math.max(3, state.speed * .2)) release(state);
            return;
        }
        const slope = W.gapAt(state.level, state.x) ? 0 : T.terrainSlope(state.level, state.x);
        const rockReach = state.speed * .16 + .8;
        if (state.pressed && (hazardAhead(state, rockReach) || (state.holdTime > .1 && Sim.crestWindow(state)))) {
            release(state);
            return;
        }
        if (!state.pressed && (slope < -.03 || hazardAhead(state, rockReach + state.speed * .1))) hold(state);
        return;
    }
    if (policy === 'crest') { if (state.pressed) letGo(state); return; }
    // --- 'tricks' / 'singles': plan once per air, right after take-off.
    if (!plan.air) {
        const { air, apex } = predictAir(state);
        const spinTime = n => (n * TAU - .3) / Sim.AIR_SPIN_RATE;
        let turns = 0;
        while (Sim.AIR_SPIN_DELAY + spinTime(turns + 1) <= air - .08) turns++;
        turns = Math.min(turns, policy === 'singles' ? 1 : 4);
        const back = policy === 'tricks' && turns >= 1 && plan.lastDir === 'front' && air - Math.max(apex + DT * 2, Sim.AIR_SPIN_DELAY) - .08 >= spinTime(turns);
        const start = back ? Math.max(apex + DT * 2, Sim.AIR_SPIN_DELAY) : 0;
        plan.air = { air, turns, back, start, end: start + spinTime(turns), grabbed: false, tapping: 0 };
        if (turns > 0) plan.lastDir = back ? 'back' : 'front';
        else plan.lastDir = 'front';
    }
    const p = plan.air, t = state.airTime;
    if (state.wing) { letGo(state); return; }
    if (p.tapping > 0) { p.tapping--; if (p.tapping === 0) release(state); return; }
    if (p.turns > 0 && state.airRotation < p.turns * TAU - .3) {
        if (t >= p.start) { if (!state.pressed) hold(state); }
        return;
    }
    if (state.pressed) { letGo(state); return; }
    const angle = Math.abs(Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation)));
    const left = p.air - t;
    if (!p.grabbed && t >= .25 && angle < .5 && left > .55) {
        p.grabbed = true;
        hold(state);
        p.tapping = 2;
    }
}

// Rides `seconds` (or until the storm catches the rider). Returns the summary.
// onStep(state) runs after every step (assertions).
export function ride(state, policy, seconds, { stopOnCatch = true, onStep = null } = {}) {
    if (policy === 'human') return rideHuman(state, seconds, { stopOnCatch, onStep });
    const plan = { air: null, lastDir: 'back' };
    let steps = 0, speedSum = 0, maxSpeed = 0, caughtAt = null, maxCap = 0;
    const limit = Math.round(seconds / DT);
    for (let i = 0; i < limit; i++) {
        decide(state, policy, plan);
        Sim.step(state, DT);
        onStep?.(state);
        steps++;
        speedSum += state.speed;
        maxSpeed = Math.max(maxSpeed, state.speed);
        maxCap = Math.max(maxCap, state.speedCapBonus ?? 0);
        if (state.storm?.caught) {
            caughtAt = state.runSeconds;
            if (stopOnCatch) break;
        }
    }
    return summarize(state, caughtAt, speedSum / Math.max(1, steps), maxSpeed, maxCap);
}

function summarize(state, caughtAt, average, maxSpeed, maxCap) {
    const count = type => state.recorded.filter(([name]) => name === type).length;
    return {
        caughtAt, seconds: state.runSeconds, distance: state.x, average, maxSpeed, maxCap,
        tricks: state.runStats.tricks, flows: state.flow.count, flowSeconds: state.flow.total, score: state.score,
        wipeouts: count('wipeout'), perfects: state.runStats.perfects, closest: state.storm?.closest ?? null,
        best: state.runStats.bestTrick, maxMultiplier: state.runStats.maxMultiplier,
        backs: state.recorded.filter(([name, p]) => name === 'trick' && p.direction === 'back').length,
        warns: count('storm:warn'), hits: count('obstacle:hit'),
        difficult: state.recorded.filter(([name, p]) => name === 'landing' && p.kind === 'difficult').length
    };
}

// ---------------------------------------------------------------------------
// V6 (ISS-042) — the « average human » through the real input API.
// Unlike the policies above (which write state.pressed directly before every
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
    latency: 0.18,       // s from what is seen to the key
    jitter: 0.06,        // ± s added to each decision's latency
    look: 0.12,          // s of ground read ahead of the board
    descend: -0.04,      // slope ahead that starts a hold
    climbed: 0.08,       // slope under the board that counts as « the climb »
    crest: 0.02, crestNoise: 0.16,   // slope ahead that ends it (± noise / 2)
    rockLead: 0.3, rockNoise: 0.14,  // s before a rock's front the jump is aimed (± noise / 2)
    lipLead: 0.08,       // s before a chasm lip
    dive: 1.4            // u above the ground where a falling rider presses again
});

function humanRandom(seed) {
    let a = (seed >>> 0) || 1;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

// Scripts/entries/journey.js release(owner): keep in sync (journey-flow test).
export function journeyRelease(state, owner) {
    if (state.inputOwner !== owner) return;
    if (state.playing && !state.finished && !state.paused && state.pressed) {
        if (state.grounded || state.coyote > 0) Sim.jump(state); else Sim.releaseInAir(state);
    }
    Input.resetInput(state);
}

function groundSlope(state, x) {
    return W.gapAt(state.level, x) ? 0 : T.terrainSlope(state.level, x);
}

// Seconds until the next rock front / chasm lip on the lower line, else Infinity.
function hazardTime(state, kind) {
    const act = Math.floor(state.x / W.ACT_LENGTH);
    let best = Infinity;
    for (let a = act; a <= act + 1; a++) {
        const layout = W.actLayout(state.level, a);
        if (!layout) continue;
        const list = kind === 'rock' ? layout.rocks : layout.gaps;
        for (const item of list) {
            const ahead = (kind === 'rock' ? item.x - item.width * .4 : item.x0) - state.x;
            if (ahead > 0) best = Math.min(best, ahead / Math.max(1, state.speed));
        }
    }
    return best;
}

function humanIntent(state, mind, random) {
    if (state.wipeout > 0) { mind.down = false; mind.tap = false; return false; }
    if (state.grounded) {
        if (state.route !== 'skyway') {
            // Hazards first: a rock (tap or let go) or a chasm lip (let go).
            const rock = hazardTime(state, 'rock');
            if (rock < mind.rockAim) {
                mind.rockAim = -1;   // one attempt per rock
                mind.jumpAt = true;
            } else if (rock > 1.2 && mind.rockAim < 0) {
                mind.rockAim = HUMAN.rockLead + (random() - .5) * HUMAN.rockNoise;
            }
            if (hazardTime(state, 'gap') < HUMAN.lipLead) mind.jumpAt = true;
        }
        if (mind.jumpAt) {
            // Let go if holding; otherwise press now and let go next frame (a tap).
            if (mind.down) { mind.down = false; mind.jumpAt = false; return false; }
            mind.down = true;
            mind.tapPending = true;
            mind.jumpAt = false;
            return true;
        }
        if (mind.tapPending) { mind.tapPending = false; mind.down = false; return false; }
        const ahead = groundSlope(state, state.x + state.speed * HUMAN.look), here = groundSlope(state, state.x);
        if (!mind.down) {
            if (ahead < HUMAN.descend) { mind.down = true; mind.climbed = false; }
        } else {
            if (here > HUMAN.climbed) mind.climbed = true;
            if (mind.climbed && ahead < mind.crest) {
                mind.down = false;
                mind.crest = HUMAN.crest + (random() - .5) * HUMAN.crestNoise;
            }
        }
        return mind.down;
    }
    mind.tapPending = false;
    const height = state.y - T.terrainHeight(state.level, state.x) - FOOT;
    if (state.vy < 0 && height < HUMAN.dive && groundSlope(state, state.x + state.speed * HUMAN.look) < 0) {
        mind.down = true;
        mind.climbed = false;
    } else if (state.vy >= 0) mind.down = false;
    return mind.down;
}

// The average human through the input API; seed drives the human's own noise.
export function rideHuman(state, seconds, { seed = state.level?.seed ?? 1, stopOnCatch = true, onStep = null } = {}) {
    const random = humanRandom(seed * 7919 + 17);
    const mind = { down: false, climbed: false, crest: HUMAN.crest, rockAim: -1, jumpAt: false, tapPending: false };
    const queue = [];   // [due time, key down?]
    let key = false, steps = 0, speedSum = 0, maxSpeed = 0, maxCap = 0, caughtAt = null;
    const frames = Math.round(seconds * 60);
    for (let frame = 0; frame < frames; frame++) {
        const now = frame / 60;
        const want = humanIntent(state, mind, random);
        const last = queue.length ? queue[queue.length - 1][1] : key;
        if (want !== last) queue.push([now + HUMAN.latency + (random() - .5) * 2 * HUMAN.jitter, want]);
        while (queue.length && queue[0][0] <= now + 1e-9) {
            const [, down] = queue.shift();
            if (down) key = Input.press(state, 'Space');
            else if (key) { journeyRelease(state, 'Space'); key = false; }
        }
        if (key && !state.pressed) key = false;   // a wipeout / stumble dropped the input
        for (let k = 0; k < 2; k++) {
            Sim.step(state, DT);
            onStep?.(state);
            steps++;
            speedSum += state.speed;
            maxSpeed = Math.max(maxSpeed, state.speed);
            maxCap = Math.max(maxCap, state.speedCapBonus ?? 0);
        }
        if (state.storm?.caught) {
            caughtAt = state.runSeconds;
            if (stopOnCatch) break;
        }
    }
    return summarize(state, caughtAt, speedSum / Math.max(1, steps), maxSpeed, maxCap);
}
