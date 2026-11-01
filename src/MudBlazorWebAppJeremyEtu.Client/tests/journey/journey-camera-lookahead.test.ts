import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CourseSource } from '../../Scripts/journey/runtime/Camera.ts';
import { required } from '../../Scripts/shared/required.ts';
import {
    Cam,
    SCREENS,
    bots,
    botRun,
    rideBot,
    rideScripted,
    scriptedState,
    syntheticLevel,
    view,
} from './journey-camera-rig.ts';
import { DESKTOP, FRAME, PORTRAIT, boundsOf } from './journey-camera-helpers.ts';

void test('hazards: seen in frame as early as the zoom bounds allow, telegraphed ≥ 1.2 s ahead at 5..52 u/s', () => {
    for (const [name, w, h] of SCREENS) {
        const layout = Cam.layoutClass(w, h),
            bounds = boundsOf(w, h);
        const band = Cam.FRAME_PROFILES[layout].band;
        const reach = (1 - (required(band[0], 'band[0]') + 0.005)) * bounds.max * (w / h); // best case: rider at the band's left edge
        for (const speed of [5, 8, 12, 20, 28, 34, 40, 46, 52]) {
            const rock = { x0: 2 + speed * 7 + 40, x1: 3 + speed * 7 + 40, kind: 'rock' };
            const state = scriptedState(syntheticLevel({ rocks: [rock] }), w, h);
            Cam.snapCameraToSpawn(state);
            let seen = null as number | null,
                told = null as number | null;
            rideScripted(state, (rock.x0 - 2) / speed + 0.2, speed, (s) => {
                if (s.x >= rock.x0) return;
                const lead = (rock.x0 - s.x) / speed,
                    hazard = s.cameraFrame!.hazard;
                if (seen === null && view(s).right >= rock.x0) seen = lead;
                if (
                    told === null &&
                    ((hazard.kind === 'rock' && hazard.inView) || (hazard.cue && hazard.cueKind === 'rock'))
                )
                    told = lead;
            });
            const expected = Math.min(Cam.LOOK_AHEAD_SECONDS, (0.97 * reach) / speed);
            assert.ok(
                seen! >= expected - FRAME,
                `${name} @${speed}: in frame ${seen?.toFixed(2)} s ahead, expected ≥ ${expected.toFixed(2)}`
            );
            assert.ok(told! >= Cam.LOOK_AHEAD_SECONDS, `${name} @${speed}: telegraphed ${told?.toFixed(2)} s ahead`);
        }
    }
    // Desktop 16:9 shows the full 1.2 s in frame up to ~28 u/s; portrait (ISS-023)
    // now shows ≥ 8 u of route ahead at speed (was ≈ 5 u at 17.25 u / fixed lead).
    const desktop = scriptedState(syntheticLevel(), ...DESKTOP);
    Cam.snapCameraToSpawn(desktop);
    rideScripted(desktop, 8, 28);
    assert.ok((view(desktop).right - desktop.x) / 28 >= Cam.LOOK_AHEAD_SECONDS);
    const portrait = scriptedState(syntheticLevel(), ...PORTRAIT);
    Cam.snapCameraToSpawn(portrait);
    rideScripted(portrait, 8, 30);
    assert.ok(view(portrait).right - portrait.x >= 8, `portrait ahead ${view(portrait).right - portrait.x}`);
});

void test('hazard telegraph on real terrain names real hazards and precedes every rock / chasm', () => {
    const state = botRun('jardins-du-ciel', 5, ...PORTRAIT);
    let told = 0,
        reached = 0,
        lastKind: number | null = null;
    const early = new Map();
    rideBot(state, 'crest', 90, (s) => {
        const hazard = s.cameraFrame!.hazard;
        if (hazard.kind && hazard.kind !== 'deck') {
            assert.ok(bots.W.hazardAt(s.level, hazard.x + 0.02), `hazard at ${hazard.x} exists`);
            if (hazard.inView && !early.has(hazard.x)) early.set(hazard.x, hazard.distance / Math.max(1, s.speed));
            told++;
        }
        if (hazard.cue && hazard.cueKind !== 'deck' && !early.has(hazard.cueX)) {
            assert.ok(bots.W.hazardAt(s.level, hazard.cueX + 0.02), `cued hazard at ${hazard.cueX} exists`);
            early.set(hazard.cueX, hazard.cueSeconds);
        }
        const here = bots.W.hazardAt(s.level, s.x);
        if (here && here.x0 !== lastKind) {
            lastKind = here.x0;
            reached++;
            assert.ok(early.has(here.x0), `hazard at ${here.x0} was telegraphed`);
        }
    });
    assert.ok(told > 0 && reached >= 3, `${reached} hazards reached`);
    // ≥ 1.2 s at the speed of the moment (a rider accelerating on the approach
    // arrives a little sooner).
    for (const [x, seconds] of early) assert.ok(seconds >= 1, `hazard ${x}: ${seconds.toFixed(2)} s`);
});

void test('fork look-ahead still leans the portrait frame toward the ramp (forkLook(x, course))', async () => {
    const { readFile } = await import('node:fs/promises');
    const raw = JSON.parse(
        await readFile(
            new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/aube-des-dunes.json', import.meta.url),
            'utf8'
        )
    );
    const state = scriptedState(
        {
            ...raw,
            plan: { height: (x) => bots.T.terrainHeight(raw, x), actPlan: (act) => bots.W.legacyLayout(raw, act) },
        },
        ...PORTRAIT
    );
    state.x = 20;
    Cam.snapCameraToSpawn(state);
    rideScripted(state, (50 - 20) / 10, 10);
    assert.ok(Cam.forkLook(state.x, raw) > 0.99);
    assert.ok(
        Math.abs(view(state).fx(state.x) - Cam.FRAME_PROFILES.portrait.forkX) < 0.02,
        `fx ${view(state).fx(state.x)}`
    );
    // The skyway ramp (fork start, x 62) is on screen ≥ 8 u before it (ISS-023: a faint edge line at 1.7 u of lead).
    rideScripted(state, (62 - 8 - state.x) / 10, 10);
    assert.ok(view(state).right >= 62, `right edge ${view(state).right} at x ${state.x}`);
    assert.equal(Cam.forkLook(100, syntheticLevel() as unknown as CourseSource), 0, 'no fork in the act: no lean');
});
