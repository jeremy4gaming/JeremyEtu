// Horizons 3.0 « Flow » V3 — the Libre sandstorm (pure Storm.js model and the
// real runtime step()): grace, ramp, pushes and surges, the capped lead, fair
// telegraphing (warn levels, a last-chance window of >= 3 s), the catch that
// freezes the run for endRun('storm'), no storm in Voyage / Zen, and the
// deterministic bot survival table on seeded Libre terrain (tests/journey-bots.ts).
// V6 targets (ISS-042 retune): passive ≈ 2 min, holding only ≈ 3, the average
// human through the input API ≈ 3–4, crest rhythm ≈ 4–6, crest + single tricks
// ≈ 10, the expert (planned multi-flips) 10+. V6 (ISS-038): no danger and no
// warning during the grace (storm.active false).
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { required } from '../../Scripts/shared/required.ts';
import { makeRun, ride, Sim, IDS, DT } from './journey-bots.ts';
import type { BotState, Policy, RideSummary } from './journey-bots.ts';

// Hud.js (summary data) without its DOM / three.js neighbours.
const hudStubs: Record<string, string> = {
    'Feedback.ts': 'export function announce() {}',
    'HudView.ts': [
        'mountHudView',
        'unmountHudView',
        'renderHud',
        'setPhase',
        'setLayout',
        'setMode',
        'renderStory',
        'clearStory',
        'storyEvent',
        'storyEnterChapter',
    ]
        .map((name) => `export function ${name}() {}`)
        .join('\n'),
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (context.parentURL?.includes('/runtime/Hud.ts') || context.parentURL?.includes('/runtime/hud/')) {
            const stub = Object.entries(hudStubs).find(([file]) => specifier.endsWith(file));
            if (stub) return { url: `data:text/javascript,${encodeURIComponent(stub[1])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

const S = await import('../../Scripts/journey/Storm.ts');
const { STEP_ORDER, EVENT_CONTRACT } = await import('../../Scripts/journey/meta/Events.ts');
const { STORM, STORM_EVENT, createStorm, updateStorm, pushStorm, surgeStorm, stormSpeed, stormMaxGap, dangerOf } = S;

const fastest = (sorted: number[]) => required(sorted[0], 'sorted[0]');
const slowest = (sorted: number[]) => required(sorted.at(-1), 'sorted.at(-1)');

function stormOf(state: BotState) {
    assert.ok(state.storm);
    return state.storm;
}

// ------------------------------------------------------------------ pure model
void test('storm speed: forming during the grace, then a tightening ramp, capped, + the late tiers, × Flow', () => {
    assert.equal(stormSpeed(0), STORM.graceSpeed);
    assert.equal(stormSpeed(STORM.grace - 0.01), STORM.graceSpeed);
    assert.equal(stormSpeed(STORM.grace), STORM.baseSpeed);
    const at = (minutes: number) => stormSpeed(minutes * 60);
    assert.ok(at(1) < at(2) && at(2) < at(4) && at(4) < at(6), 'ramps');
    assert.ok(at(4) - at(3) > at(2) - at(1), 'tightens over time');
    assert.equal(stormSpeed(3600), STORM.maxSpeed);
    assert.equal(stormSpeed(3600, 4), STORM.maxSpeed + 2 * STORM.tierSpeed, 'expert tier');
    assert.equal(stormSpeed(3600, STORM.tierFrom), STORM.maxSpeed, 'early tiers add nothing');
    const storm = createStorm(true, 0);
    updateStorm(storm, DT, 0, 10, 600, 0, true);
    assert.ok(Math.abs(storm.speed - stormSpeed(600) * STORM.flowFactor) < 1e-9, 'Flow slows it');
    // The lead a rider can build shrinks with the chase, never under minGap.
    assert.equal(stormMaxGap(0), STORM.maxGap);
    assert.ok(stormMaxGap(300) < STORM.maxGap);
    assert.equal(stormMaxGap(36000), STORM.minGap);
    assert.equal(dangerOf(STORM.dangerRange), 0);
    assert.equal(dangerOf(0), 1);
    // Event contract.
    for (const type of ['storm:warn', 'storm:caught', 'gap:clear'])
        assert.ok(
            (EVENT_CONTRACT as Record<string, unknown>)[type] && (STEP_ORDER as readonly string[]).includes(type),
            type
        );
});

void test('storm pushes, surges and the capped lead; a surge never reaches into the last-chance window', () => {
    const storm = createStorm(true, 100);
    assert.equal(storm.gap, STORM.startGap);
    assert.equal(pushStorm(storm, 10, 100), 10);
    assert.equal(storm.gap, STORM.startGap + 10);
    pushStorm(storm, 1e4, 100);
    assert.equal(storm.gap, STORM.maxGap, 'lead capped at maxGap');
    assert.equal(pushStorm(storm, 5, 100), 0);
    const near = createStorm(true, 100);
    near.x = 100 - 20;
    surgeStorm(near, 50, 100);
    assert.equal(near.gap, STORM.lastChanceGap * 1.5, 'stops at the window edge');
    assert.equal(surgeStorm(near, 5, 100), 0);
    const off = createStorm(false, 0);
    assert.equal(updateStorm(off, 1, 0, 5, 600), STORM_EVENT.none);
    assert.equal(pushStorm(off, 5, 0), 0);
});

void test('storm telegraph: warn 1 then 2, a last-chance window of >= 3 s whatever the rider does, then the catch', () => {
    const storm = createStorm(true, 0);
    let x = 0,
        t = STORM.grace + 200,
        codes: number[] = [],
        lastChanceAt = null as number | null,
        caughtAt = null as number | null;
    // A stalled rider at 5 u/s against a fast front.
    for (let i = 0; i < 120 * 120 && caughtAt === null; i++) {
        x += 5 * DT;
        t += DT;
        const code = updateStorm(storm, DT, x, 5, t, 4, false);
        if (code !== STORM_EVENT.none) codes.push(code);
        if (code === STORM_EVENT.lastChance) lastChanceAt = t;
        if (code === STORM_EVENT.caught) caughtAt = t;
    }
    assert.deepEqual(codes, [STORM_EVENT.warn, STORM_EVENT.warn, STORM_EVENT.lastChance, STORM_EVENT.caught]);
    assert.ok(caughtAt !== null && lastChanceAt !== null);
    assert.ok(
        caughtAt - lastChanceAt >= STORM.lastChanceGap / STORM.lastChanceClose - 0.1,
        `last chance lasted ${(caughtAt - lastChanceAt).toFixed(2)} s`
    );
    assert.equal(storm.caught, true);
    assert.equal(storm.gap, 0);
    assert.equal(updateStorm(storm, DT, x, 5, t), STORM_EVENT.none, 'caught is final');
    // Escaping: a push out of danger calms it (with hysteresis, no flicker).
    const escape = createStorm(true, 0);
    escape.x = -30;
    assert.equal(updateStorm(escape, DT, 0, 20, 300), STORM_EVENT.warn);
    pushStorm(escape, 5, 0);
    assert.equal(updateStorm(escape, DT, 0, 20, 300), STORM_EVENT.none, 'a small push does not flicker');
    pushStorm(escape, 60, 0);
    assert.equal(updateStorm(escape, DT, 0, 20, 300), STORM_EVENT.calm);
});

void test('V6 (ISS-038): while the front forms (grace) the storm is inactive — danger 0, no warning; active from the chase on', () => {
    const storm = createStorm(true, 0);
    assert.equal(storm.active, false);
    assert.equal(storm.danger, 0, 'no danger at the start (was .5)');
    // A rider crawling in the grace (2 u/s, slower than the forming front): it
    // closes in to warning range, still no danger / warning.
    let x = 0;
    for (let t = 0; t < STORM.grace - DT; t += DT) {
        x += 2 * DT;
        assert.equal(updateStorm(storm, DT, x, 2, t), STORM_EVENT.none);
        assert.equal(storm.active, false);
        assert.equal(storm.danger, 0);
        assert.equal(storm.warn, 0);
    }
    assert.ok(
        storm.gap < STORM.startGap && dangerOf(storm.gap) > required(STORM.warn[0], 'STORM.warn[0]'),
        'the front moved into warning range'
    );
    pushStorm(storm, 5, x, 1);
    surgeStorm(storm, 5, x);
    assert.equal(storm.danger, 0, 'push / surge keep danger 0 in the grace');
    // The chase starts: active, danger measured, closest restarts from here.
    const code = updateStorm(storm, DT, x, 0, STORM.grace);
    assert.equal(storm.active, true);
    assert.ok(Math.abs(storm.danger - dangerOf(storm.gap)) < 1e-12 && storm.danger > 0);
    assert.ok(Math.abs(storm.closest - storm.gap) < 1);
    assert.ok(code === STORM_EVENT.warn || code === STORM_EVENT.none);
    // Runtime: the first 35 s of a Libre run carry no danger and no storm event.
    const state = makeRun('aube-des-dunes', 11);
    assert.equal(stormOf(state).active, false);
    assert.equal(stormOf(state).danger, 0);
    ride(state, 'passive', STORM.grace - 0.1, {
        onStep: (s) => {
            assert.equal(stormOf(s).active, false);
            assert.equal(stormOf(s).danger, 0);
        },
    });
    assert.ok(!state.recorded.some(([type]) => type.startsWith('storm:')), 'no storm event in the grace');
    ride(state, 'passive', 0.2);
    assert.equal(stormOf(state).active, true);
    assert.equal(stormOf(state).danger, dangerOf(stormOf(state).gap), 'danger follows the gap once active');
    Sim.resetPlayer(state);
    assert.equal(stormOf(state).active, false, 'reset for a new run');
    assert.equal(stormOf(state).danger, 0);
});

// ---------------------------------------------------------- runtime (step())
void test('runtime: the storm warns, gives a last chance, catches a passive rider, freezes the step; events validate', () => {
    const state = makeRun('aube-des-dunes', 11);
    const result = ride(state, 'passive', 400);
    assert.ok(result.caughtAt, 'caught');
    const storm = state.recorded.filter(([type]) => type.startsWith('storm:'));
    const warns = storm.filter(([type]) => type === 'storm:warn').map(([, p]) => p);
    assert.ok(
        warns.some((p) => p['level'] === 1) && warns.some((p) => p['level'] === 2) && warns.some((p) => p['lastChance'])
    );
    const [caughtType, caught] = required(storm.at(-1), 'storm events');
    assert.equal(caughtType, 'storm:caught');
    const last = warns.filter((p) => p['lastChance']).at(-1);
    assert.ok(last);
    assert.ok(
        (caught['t'] as number) - (last['t'] as number) >= 2.9,
        `last chance ${((caught['t'] as number) - (last['t'] as number)).toFixed(2)} s`
    );
    assert.equal(caught['distance'], Math.floor(state.x));
    assert.equal(state.runStats?.endReason, 'storm');
    assert.ok(
        ((globalThis as { __notices?: string[] }).__notices ?? []).some((text) => /TEMPÊTE T.A RATTRAPÉE/.test(text))
    );
    // Frozen until the orchestrator ends the run.
    const x = state.x,
        seconds = state.runSeconds;
    for (let i = 0; i < 60; i++) Sim.step(state, DT);
    assert.equal(state.x, x);
    assert.equal(state.runSeconds, seconds);
    // A new run resets it.
    Sim.resetPlayer(state);
    assert.equal(stormOf(state).caught, false);
    assert.equal(stormOf(state).gap, STORM.startGap);
});

void test('runtime: no storm in Voyage or Zen; good play pushes it back, a wipeout lets it surge', () => {
    for (const mode of ['voyage', 'zen'] as const) {
        const state = makeRun('aube-des-dunes', 11, mode);
        const result = ride(state, 'passive', 300);
        assert.equal(result.caughtAt, null, mode);
        assert.equal(stormOf(state).enabled, false);
        assert.ok(!state.recorded.some(([type]) => type.startsWith('storm:')), mode);
    }
    // A tricks rider keeps the longest lead allowed (pushes beyond it are wasted:
    // the front never lags more than stormMaxGap); a passive one only loses ground.
    const good = makeRun('aube-des-dunes', 11);
    ride(good, 'tricks', 120);
    assert.ok(stormOf(good).pushed > 0);
    assert.ok(stormOf(good).gap >= stormMaxGap(good.runSeconds) - 40, `tricks gap ${stormOf(good).gap.toFixed(0)}`);
    const passive = makeRun('aube-des-dunes', 11);
    ride(passive, 'passive', 120);
    assert.equal(stormOf(passive).pushed, 0, 'nothing pushes it for a passive rider');
    assert.ok(stormOf(passive).gap < stormOf(good).gap - 80, `passive gap ${stormOf(passive).gap.toFixed(0)}`);
    // A wipeout lets it surge (bounded by the last-chance edge).
    const fall = makeRun('aube-des-dunes', 11);
    ride(fall, 'hold', 240);
    assert.ok(stormOf(fall).surged > 0, "surged on the holder's wipeouts");
});

// -------------------------------------------------- bot survival (tuning table)
const SEEDS = [11, 2026, 7];
type Run = { id: string; seed: number; minutes: number; result: RideSummary; state: BotState };
type Survival = { runs: Run[]; sorted: number[]; median: number };
const table: Partial<Record<Policy, Survival>> = {};
function survival(policy: Policy, seconds: number): Survival {
    const cached = table[policy];
    if (cached) return cached;
    const runs: Run[] = [];
    for (const id of IDS)
        for (const seed of SEEDS) {
            const state = makeRun(id, seed);
            const result = ride(state, policy, seconds);
            runs.push({ id, seed, minutes: (result.caughtAt ?? Infinity) / 60, result, state });
        }
    const sorted = runs.map((run) => run.minutes).sort((a, b) => a - b);
    return (table[policy] = { runs, sorted, median: required(sorted[Math.floor(sorted.length / 2)], 'median run') });
}
const fmt = (minutes: number) => (Number.isFinite(minutes) ? minutes.toFixed(1) : '∞');

void test('bot survival on seeded Libre terrain (5 levels × 3 seeds): passive < holding ≈ human < crest rhythm < crest + tricks', (t) => {
    const passive = survival('passive', 600),
        hold = survival('hold', 600),
        human = survival('human', 600);
    const crest = survival('crest', 900),
        singles = survival('singles', 900),
        tricks = survival('tricks', 900);
    const rows = { passive, hold, human, crest, singles, tricks };
    const speed = (row: Survival) => {
        const averages = row.runs.map((run) => run.result.average).sort((a, b) => a - b);
        return required(averages[Math.floor(row.runs.length / 2)], 'median speed');
    };
    for (const [name, row] of Object.entries(rows)) {
        t.diagnostic(
            `${name}: median ${fmt(row.median)} min [${fmt(fastest(row.sorted))}–${fmt(slowest(row.sorted))}], speed ${speed(row).toFixed(1)}`
        );
    }
    // Passive: caught in ~2 min.
    assert.ok(
        fastest(passive.sorted) >= 1.5 && slowest(passive.sorted) <= 3,
        `passive ${passive.sorted.map(fmt).join(',')}`
    );
    // Holding only (dives, never times a release): ~3 min.
    assert.ok(hold.median >= 2.5 && hold.median <= 3.8, `hold median ${fmt(hold.median)}`);
    assert.ok(fastest(hold.sorted) >= 2 && slowest(hold.sorted) <= 4.5, `hold ${hold.sorted.map(fmt).join(',')}`);
    // The average human (input API, no tricks): ~3–4 min.
    assert.ok(human.median >= 2.5 && human.median <= 4.5, `human median ${fmt(human.median)}`);
    // Crest rhythm, no tricks: ~4–6 min.
    assert.ok(crest.median >= 4 && crest.median <= 6.5, `crest median ${fmt(crest.median)}`);
    // Crest + single flips / grabs: ~10 min.
    assert.ok(singles.median >= 8 && singles.median <= 14, `singles ${singles.sorted.map(fmt).join(',')}`);
    // The expert (planned multi-flips): 10+, some runs endless (15 min cap). Its
    // early catches (≈ 4 min) are two chasm falls in a row at tier-4 speed (the
    // bot's big arcs come down in the pit: 45 → 20 → 9 u/s), never silent.
    assert.ok(
        tricks.median >= 10 && tricks.sorted.filter((m) => m >= 10).length >= 9 && fastest(tricks.sorted) >= 3.5,
        `tricks ${tricks.sorted.map(fmt).join(',')}`
    );
    // Skill ceiling in speed: every step up the ladder is clearly faster.
    assert.ok(
        speed(human) >= 17 && speed(human) > speed(hold),
        `human ${speed(human).toFixed(1)} vs hold ${speed(hold).toFixed(1)}`
    );
    assert.ok(speed(crest) > speed(human) + 8, `crest ${speed(crest).toFixed(1)}`);
    assert.ok(
        speed(tricks) > speed(singles) && speed(singles) > speed(crest) + 4,
        `tricks ${speed(tricks).toFixed(1)}`
    );
    // Ordering, run by run on the same terrain.
    for (const [i, run] of passive.runs.entries()) {
        const name = `${run.id}/${run.seed}`;
        assert.ok(run.minutes <= required(hold.runs[i], 'hold.runs[i]').minutes + 0.35, name);
        assert.ok(run.minutes <= required(human.runs[i], 'human.runs[i]').minutes, name);
        assert.ok(run.minutes < required(crest.runs[i], 'crest.runs[i]').minutes, name);
    }
});

void test('every catch is telegraphed (warn 1, warn 2, last chance >= 2.9 s) and every storm event validates', () => {
    for (const policy of ['passive', 'hold', 'human', 'crest', 'singles', 'tricks'] as const) {
        for (const run of survival(policy, ['passive', 'hold', 'human'].includes(policy) ? 600 : 900).runs) {
            if (!Number.isFinite(run.minutes)) continue;
            const events = run.state.recorded;
            const caught = events.findIndex(([type]) => type === 'storm:caught');
            assert.ok(caught >= 0);
            const before = events
                .slice(0, caught)
                .filter(([type]) => type === 'storm:warn')
                .map(([, p]) => p);
            const lastChance = before.filter((p) => p['lastChance']).at(-1);
            assert.ok(lastChance);
            assert.ok(
                before.some((p) => p['level'] === 1) && before.some((p) => p['level'] === 2),
                `${policy} ${run.id}/${run.seed}: telegraphed`
            );
            assert.ok(
                (required(events[caught], 'events[caught]')[1]['t'] as number) - (lastChance['t'] as number) >= 2.9,
                `${policy} ${run.id}/${run.seed}: last chance`
            );
            assert.equal(required(events.at(-1), 'last event')[0], 'storm:caught', 'nothing after the catch');
        }
    }
});

void test('run summary data is complete (Hud.runSummaryStats): seconds, best trick, flows, end reason', async () => {
    const { runSummaryStats } = await import('../../Scripts/journey/runtime/Hud.ts');
    const run = survival('tricks', 900).runs.find((entry) => Number.isFinite(entry.minutes));
    assert.ok(run);
    const stats = runSummaryStats(run.state);
    assert.equal(stats.endReason, 'storm');
    assert.ok(Math.abs(stats.seconds - run.state.runSeconds) < 0.1);
    assert.ok(stats.bestTrick && stats.bestTrickPoints > 0 && stats.tricks > 0);
    assert.equal(stats.flows, run.state.flow?.count);
    assert.ok(stats.flows > 0 && stats.flowSeconds > 0 && stats.maxMultiplier >= 4);
    assert.equal(stats.stormClosest, 0);
    for (const key of ['closeCalls', 'hazardClears', 'perfects'])
        assert.equal(typeof stats[key as keyof typeof stats], 'number', key);
});
