import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    STEPS_PER_BEAT,
    createPhysics,
    moveButton,
    openCourse,
    playRun,
    stepRun,
} from '../../Scripts/immersive/gameplay.ts';
import type { Mode, ObjectData, RaceObject } from '../../Scripts/immersive/gameplay.ts';
import { computeBounds } from '../../Scripts/immersive/bounds.ts';

type Box = [x: number, y: number, width: number, height: number];

const object = (data: ObjectData, [x, y, width, height]: Box): RaceObject => ({
    data,
    bounds: computeBounds({ ...data, x, y, width, height }),
});
const ground = object({ type: 'Ground' }, [-10, -5, 400, 5]);
const ceiling = object({ type: 'Ceiling' }, [-10, 5, 400, 5]);

function runner(...objects: RaceObject[]) {
    const physics = createPhysics();
    const touched: string[] = [];
    return {
        physics,
        touched,
        tap(steps = 1) {
            moveButton(physics);
            this.run(steps);
            moveButton(physics);
        },
        /** False as soon as the runner crashes. */
        run(steps: number) {
            for (let step = 0; step < steps; step += 1) {
                if (!stepRun(physics, [ground, ...objects], ({ data }) => touched.push(data.type))) return false;
            }
            return true;
        },
    };
}

void test('a jump lasts one beat, whatever the speed and the size', () => {
    for (const [speed, size] of [
        [4, 1],
        [8, 1],
        [4, 0.5],
    ] as const) {
        const cube = runner();
        Object.assign(cube.physics, { speed, size, y: size / 2 });
        cube.tap();
        const beat = STEPS_PER_BEAT * size;
        cube.run(beat - 2);
        assert.equal(cube.physics.grounded, false);
        cube.run(1);
        assert.ok(cube.physics.grounded);
        assert.ok(Math.abs(cube.physics.x - speed * size) < 1e-9);
    }
});

void test('a press a little too early waits for the landing, a held one jumps again and again', () => {
    const cube = runner();
    cube.tap();
    assert.equal(cube.physics.grounded, false);
    cube.run(20);
    cube.tap();
    cube.run(38);
    assert.ok(cube.physics.grounded, 'a press in the middle of a jump is lost');
    cube.tap();
    cube.run(50);
    cube.tap();
    cube.run(9);
    assert.equal(cube.physics.grounded, false, 'this one came less than a quarter of a beat before the ground');
    cube.run(59);
    assert.ok(cube.physics.grounded, 'one press, one jump');

    moveButton(cube.physics);
    let landings = 0;
    for (let step = 0; step < 4 * STEPS_PER_BEAT; step += 1) {
        cube.run(1);
        if (cube.physics.grounded) landings += 1;
    }
    assert.equal(landings, 4);
});

void test('the head stops a jump under a platform, and the run goes on at the same speed', () => {
    const cube = runner(object({ type: 'Block' }, [0, 2, 20, 1]));
    cube.tap();
    let previous = cube.physics.x;
    for (let step = 0; step < 60; step += 1) {
        assert.ok(cube.run(1));
        assert.ok(cube.physics.y <= 1.5);
        assert.ok(Math.abs(cube.physics.x - previous - cube.physics.speed / STEPS_PER_BEAT) < 1e-9);
        previous = cube.physics.x;
    }
    assert.ok(cube.physics.grounded);
});

void test('clipping the edge of a block lands on it, hitting its side is fatal', () => {
    const clipped = runner(object({ type: 'Block' }, [3, 0, 5, 0.25]));
    assert.ok(clipped.run(60));
    assert.ok(Math.abs(clipped.physics.y - 0.75) < 1e-9);
    assert.equal(runner(object({ type: 'Block' }, [3, 0, 5, 1])).run(60), false);
});

void test('a pad throws at once, a ring waits for a press in the air', () => {
    const spring = object({ type: 'Pad', value: 12 }, [2, 0, 1, 0.25]);
    const thrown = runner(spring);
    thrown.run(30);
    assert.deepEqual(thrown.touched, ['Pad']);
    assert.ok(thrown.physics.y > 1);

    const ring = object({ type: 'Ring', value: 9 }, [1.5, 1.5, 1.2, 1.2]);
    const passes = runner(ring);
    passes.tap();
    passes.run(80);
    assert.deepEqual(passes.touched, []);
    const takes = runner(ring);
    takes.tap();
    takes.run(28);
    const { velocityY } = takes.physics;
    takes.tap();
    assert.deepEqual(takes.touched, ['Ring']);
    assert.ok(takes.physics.velocityY > velocityY);
});

void test('portals change the speed, the size, gravity and the vehicle, and each object works once', () => {
    const vehicle = runner(
        ceiling,
        object({ type: 'SpeedPortal', value: 6 }, [2, 0, 1.6, 4]),
        object({ type: 'SizePortal', value: 0.5 }, [6, 0, 1.6, 4]),
        object({ type: 'Coin' }, [9, 0, 0.8, 0.8]),
        object({ type: 'BallPortal' }, [12, 0, 1.6, 4]),
        object({ type: 'GravityPortal', value: -1 }, [16, 0, 1.6, 4])
    );
    const { physics, touched } = vehicle;
    vehicle.run(150);
    assert.deepEqual([physics.speed, physics.size, physics.mode, physics.gravityDirection], [6, 0.5, 'Ball', 1]);
    vehicle.run(90);
    assert.equal(physics.gravityDirection, -1);
    assert.equal(physics.y, 4.75, 'on the ceiling');
    assert.deepEqual(touched, ['SpeedPortal', 'SizePortal', 'Coin', 'BallPortal', 'GravityPortal']);
});

void test('a ship climbs as long as the button is held, a dart goes up or down, a ball changes sides', () => {
    const inFlight = (mode: Mode) => {
        const vehicle = runner(ceiling);
        Object.assign(vehicle.physics, { mode, y: 2.5, grounded: false });
        return vehicle;
    };
    const ship = inFlight('Ship');
    moveButton(ship.physics);
    ship.run(20);
    assert.ok(ship.physics.y > 2.5 && ship.physics.velocityY > 0);
    moveButton(ship.physics);
    ship.run(60);
    assert.ok(ship.physics.velocityY < 0);

    const dart = inFlight('Dart');
    dart.run(15);
    assert.ok(Math.abs(dart.physics.y - 1.5) < 1e-9);
    moveButton(dart.physics);
    dart.run(15);
    assert.ok(Math.abs(dart.physics.y - 2.5) < 1e-9);

    const ball = inFlight('Ball');
    ball.run(60);
    assert.equal(ball.physics.y, 0.5);
    ball.tap();
    ball.run(60);
    assert.equal(ball.physics.y, 4.5);
});

void test('what hurts is smaller than it looks, but it hurts', () => {
    const spike = object({ type: 'Spike' }, [4, 0, 1, 1]);
    assert.equal(runner(spike).run(90), false);
    const cube = runner(spike);
    cube.run(38);
    cube.tap();
    assert.ok(cube.run(90));
    assert.equal(runner(object({ type: 'Saw' }, [4, -0.5, 1, 1])).run(90), false);
});

void test('a runner that falls in a pit or flies away is out', () => {
    const cube = runner();
    cube.physics.x = 500;
    assert.equal(cube.run(3 * STEPS_PER_BEAT), false);
});

void test('a run is told by its button alone', () => {
    const course = openCourse([ground, object({ type: 'Spike' }, [20, 0, 1, 1])], 60);
    assert.equal(playRun(course, []).finished, false);
    const seen: number[] = [];
    const button = [280, 285];
    const run = playRun(course, button, ({ x }) => seen.push(x));
    assert.ok(run.finished);
    assert.equal(seen.length, run.steps + 1);
    assert.deepEqual(playRun(course, button).physics, run.physics);
});
