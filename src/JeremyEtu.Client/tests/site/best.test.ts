import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TO_BEAT, tellBest } from '../../Scripts/site/relief/best.ts';
import { onCrest, press, release } from '../../Scripts/site/relief/ride.ts';
import { openScene, play } from '../../Scripts/site/relief/scene.ts';

void test('the page opens with the jump to beat that the script knows', () => {
    const page = readFileSync(new URL('../../../JeremyEtu/Components/Pages/Home.razor', import.meta.url), 'utf8');
    assert.ok(page.includes(`>${tellBest(0)}<`));
});

/** Lengths of the jumps of somebody who lets go as soon as `ready` says so. */
function jumps(ready: (ride: ReturnType<typeof openScene>['ride']) => boolean) {
    const scene = openScene();
    const { ride } = scene;
    const lengths: number[] = [];
    for (let step = 0; step < 120 * 240; step++) {
        if (ride.grounded && !ride.held && ride.recovery === 0) press(ride);
        if (ride.grounded && ride.held && ready(ride)) release(ride);
        const flying = !ride.grounded;
        play(scene);
        if (flying && ride.grounded) lengths.push(ride.x - (scene.trail[0]?.[0] ?? ride.x));
    }
    return lengths;
}

void test('the jump to beat asks for a crest, and can be beaten', () => {
    const share = (lengths: number[]) => lengths.filter((length) => length > TO_BEAT).length / lengths.length;
    const skilled = share(jumps((ride) => ride.charge > 0.4 && onCrest(ride)));
    const careless = share(jumps((ride) => ride.charge > 0.7));
    assert.ok(skilled > 0.1, `skilled: ${skilled}`);
    assert.ok(careless < 0.05, `careless: ${careless}`);
});
