import assert from 'node:assert/strict';
import { test } from 'node:test';
import { required } from '../../../Scripts/shared/required.ts';
import { Cam, SCREENS, bots, botRun, rideBot, rideScripted, scriptedState, syntheticLevel, view } from './rig.ts';
import { DESKTOP, FRAME, PORTRAIT, boundsOf } from './helpers.ts';
import { hazardView } from '../../../Scripts/journey/runtime/hud/hazard.ts';
import type { BotState } from '../bots/runtime.ts';
import { only } from '../support/events.ts';
import { levelIds, readLevel } from '../support/level-files.ts';
import type { CourseSource } from '../../../Scripts/journey/runtime/camera/types.ts';
import { forkLook } from '../../../Scripts/journey/runtime/camera/framing.ts';
import { FRAME_PROFILES, LOOK_AHEAD_SECONDS } from '../../../Scripts/journey/runtime/camera/tuning.ts';

void test('hazards: in the frame as early as the zoom allows, and known ≥ 1.2 s ahead at 5..52 u/s', () => {
    for (const [name, w, h] of SCREENS) {
        const layout = Cam.layoutClass(w, h),
            bounds = boundsOf(w, h);
        const band = FRAME_PROFILES[layout].band;
        const reach = (1 - (required(band[0], 'band[0]') + 0.005)) * bounds.max * (w / h); // best case: rider at the band's left edge
        for (const speed of [5, 8, 12, 20, 28, 34, 40, 46, 52]) {
            const rock = { x0: 2 + speed * 7 + 40, x1: 3 + speed * 7 + 40, kind: 'rock' };
            const state = scriptedState(syntheticLevel({ rocks: [rock] }), w, h);
            Cam.snapCameraToSpawn(state);
            let seen = 0,
                told = 0;
            rideScripted(state, (rock.x0 - 2) / speed + 0.2, speed, (s) => {
                if (s.x >= rock.x0) return;
                const lead = (rock.x0 - s.x) / speed;
                if (view(s).right >= rock.x0) seen ||= lead;
                if (hazardView(s)?.label === 'Rocher') told ||= lead;
            });
            const expected = Math.min(LOOK_AHEAD_SECONDS, (0.97 * reach) / speed);
            assert.ok(
                seen >= expected - FRAME,
                `${name} @${speed}: in frame ${seen.toFixed(2)} s ahead, expected ≥ ${expected.toFixed(2)}`
            );
            const known = Math.max(seen, told);
            assert.ok(known >= LOOK_AHEAD_SECONDS, `${name} @${speed}: known ${known.toFixed(2)} s ahead`);
        }
    }
    // Desktop 16:9 shows the full 1.2 s in frame up to ~28 u/s; portrait
    // shows at least 8 u of route ahead at speed.
    const desktop = scriptedState(syntheticLevel(), ...DESKTOP);
    Cam.snapCameraToSpawn(desktop);
    rideScripted(desktop, 8, 28);
    assert.ok((view(desktop).right - desktop.x) / 28 >= LOOK_AHEAD_SECONDS);
    const portrait = scriptedState(syntheticLevel(), ...PORTRAIT);
    Cam.snapCameraToSpawn(portrait);
    rideScripted(portrait, 8, 30);
    assert.ok(view(portrait).right - portrait.x >= 8, `portrait ahead ${view(portrait).right - portrait.x}`);
});

/** What a rider runs into on a phone, and for how long it was known: in the frame, or told by the marker. */
function hazardsMet(id: string, policy: 'crest' | 'human' | 'hold') {
    const state = botRun(id, 7, ...PORTRAIT);
    const obstacles = Array.from({ length: 30 }, (_, act) => bots.W.actLayout(state.level, act))
        .flatMap((layout) => [
            ...(layout?.gaps ?? []).map(({ x0 }) => ({ x0, label: 'Ravin' })),
            ...(layout?.rocks ?? []).map(({ x0, kind }) => ({ x0, label: kind === 'rock' ? 'Rocher' : 'Colonne' })),
        ])
        .map((obstacle) => ({ ...obstacle, since: Infinity }))
        .toSorted((a, b) => a.x0 - b.x0);
    const met: { x0: number; lead: number }[] = [];
    let markers = 0,
        read = 0,
        above = -Infinity;
    rideBot(state, policy, 150, (s) => {
        const marker = hazardView(s),
            edge = view(s).right;
        if (marker) markers++;
        if (s.route === 'skyway') above = s.runSeconds;
        // On the upper way, it is about what comes after the deck: that one does not count yet.
        const told =
            marker &&
            s.route === 'ground' &&
            obstacles.find(({ x0, label }) => x0 > edge - 1.5 && label === marker.label);
        for (const obstacle of obstacles) {
            if (obstacle.x0 <= s.x || obstacle.since < Infinity) continue;
            if (obstacle === told || obstacle.x0 <= edge) obstacle.since = s.runSeconds;
        }
        for (const { x, t } of fallsOnObstacles(s.recorded.slice(read))) {
            // Who falls through a hole of the upper way can land right in front of a rock.
            if (t - above < 1) continue;
            const { x0, since } = required(
                obstacles.findLast((obstacle) => obstacle.x0 < x + 1.5),
                'obstacle'
            );
            met.push({ x0, lead: t - since });
        }
        read = s.recorded.length;
    });
    return { met, markers };
}

const fallsOnObstacles = (events: BotState['recorded']) =>
    only(events, 'wipeout').filter(({ cause }) => cause === 'rock' || cause === 'chasm');

void test('on real terrain, on a phone, what the rider runs into was in sight or announced ≥ 1 s before', () => {
    let markers = 0,
        hits = 0;
    for (const id of levelIds) {
        for (const policy of ['crest', 'human', 'hold'] as const) {
            const run = hazardsMet(id, policy);
            markers += run.markers;
            hits += run.met.length;
            for (const { x0, lead } of run.met)
                assert.ok(lead >= 1, `${id}, ${policy}: obstacle at ${x0} known ${lead.toFixed(2)} s before`);
        }
    }
    assert.ok(markers > 1000 && hits > 20, `${markers} images with a marker, ${hits} falls`);
});

void test('the portrait frame leans toward the ramp of a fork (forkLook)', async () => {
    const raw = await readLevel('aube-des-dunes');
    const state = scriptedState(
        {
            ...raw,
            plan: { height: (x) => bots.T.terrainHeight(raw, x), actPlan: (act) => bots.W.authoredLayout(raw, act) },
        },
        ...PORTRAIT
    );
    state.x = 20;
    Cam.snapCameraToSpawn(state);
    rideScripted(state, (50 - 20) / 10, 10);
    assert.ok(forkLook(state.x, raw) > 0.99);
    assert.ok(
        Math.abs(view(state).fx(state.x) - FRAME_PROFILES.portrait.forkX) < 0.02,
        `fx ${view(state).fx(state.x)}`
    );
    // The skyway ramp (fork start, x 62) is on screen ≥ 8 u before it (a faint edge line at 1.7 u of lead).
    rideScripted(state, (62 - 8 - state.x) / 10, 10);
    assert.ok(view(state).right >= 62, `right edge ${view(state).right} at x ${state.x}`);
    assert.equal(forkLook(100, syntheticLevel() as unknown as CourseSource), 0, 'no fork in the act: no lean');
});
