import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceAt, glide, settleAt } from '../../Scripts/site/relief/descent.ts';
import { LANDMARKS } from '../../Scripts/site/relief/landmarks.ts';
import { openScene } from '../../Scripts/site/relief/scene.ts';

const STOPS = [
    { scroll: 1000, distance: 60 },
    { scroll: 2000, distance: 130 },
];

void test('the way down starts where the game was left, and meets each stop', () => {
    assert.equal(distanceAt(STOPS, 0), 0);
    for (const { scroll, distance } of STOPS) assert.equal(Math.round(distanceAt(STOPS, scroll)), distance);
    assert.equal(Math.round(distanceAt(STOPS, 9999)), 130);
});

void test('the way down never goes back while the page goes on', () => {
    let before = 0;
    for (let scroll = 0; scroll <= 2000; scroll += 10) {
        const distance = distanceAt(STOPS, scroll);
        assert.ok(distance >= before, String(scroll));
        before = distance;
    }
});

void test('the rider reaches the place the page asks for, stops there and still looks ahead', () => {
    const scene = openScene();
    settleAt(scene, scene.ride.x);
    const target = scene.ride.x + 70;
    const move = { pace: 0 };
    for (let step = 0; step < 1200; step++) glide(scene, move, target);
    assert.ok(Math.abs(scene.ride.x - target) < 0.5, `${scene.ride.x} instead of ${target}`);
    assert.ok(scene.ride.grounded);
    assert.equal(scene.facing, 1);
    for (let step = 0; step < 30; step++) glide(scene, move, target - 70);
    assert.equal(scene.facing, -1);
});

void test('the landmarks come one after the other, far enough to be seen alone', () => {
    LANDMARKS.reduce((before, { id, distance }) => {
        assert.ok(distance - before >= 60, id);
        return distance;
    }, 0);
});
