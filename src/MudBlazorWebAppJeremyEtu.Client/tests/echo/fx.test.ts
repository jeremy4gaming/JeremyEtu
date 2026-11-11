import test from 'node:test';
import assert from 'node:assert/strict';
import { createParticles, PARTICLE_KINDS, AMBIENT_KINDS } from '../../Scripts/echo/game/Particles.ts';
import { SPRITES, ATLAS_SIZE, layoutAtlas, paintSprite } from '../../Scripts/echo/game/FxArt.ts';
import { FX_EVENTS, THEME_FX, fxForEvent, fxContinuous } from '../../Scripts/echo/game/FxEvents.ts';
import { createFxRenderer } from '../../Scripts/echo/game/FxRenderer.ts';
import type { FxAtlas } from '../../Scripts/echo/game/FxRenderer.ts';
import type { OrthographicCamera } from 'three/webgpu';
import { required } from '../../Scripts/shared/required.ts';

// A canvas stand-in that absorbs every paint call; gradients only need addColorStop.
function makeCtx() {
    const calls: string[] = [];
    const gradient = new Proxy({}, { get: (_target, prop) => (prop === 'addColorStop' ? () => {} : undefined) });
    const ctx = new Proxy(
        {},
        {
            get: (_target, prop) => {
                if (prop === 'calls') return calls;
                if (typeof prop !== 'string') return undefined;
                return () => {
                    calls.push(prop);
                    if (prop.endsWith('Gradient')) return gradient;
                    return undefined;
                };
            },
            set: () => true,
        }
    );
    return ctx as unknown as CanvasRenderingContext2D & { calls: string[] };
}

const player = () => ({
    x: 10,
    y: 2,
    vx: 8,
    vy: 0,
    facing: 1,
    wallDir: -1,
    grounded: true,
    wallRun: false,
    gliding: false,
    charging: false,
    charge: 0,
    pounding: false,
});

// One plausible event per handler, mirroring the Simulation.js emit(...) shapes.
const EVENTS: Record<string, Record<string, unknown>> = {
    land: {},
    jump: {},
    'wall-jump': {},
    'wall-vault': {},
    'wall-run': {},
    pickup: {},
    memory: { count: 1 },
    charged: {},
    attack: {},
    heavy: { charge: 1 },
    pound: {},
    'pound-land': {},
    hurt: {},
    checkpoint: {},
    respawn: { reason: 'fall' },
    timing: { kind: 'jump', perfect: true, error: 0 },
    portal: { id: 'a' },
    finish: {},
    shockwave: { x: 10, y: 2, radius: 3.8 },
    'enemy-hit': { x: 10, y: 2, direction: 1, heavy: false },
    'shot-hit': { x: 10, y: 2 },
    guard: { x: 10, y: 2 },
    stagger: { x: 10, y: 2 },
    spring: { x: 10, y: 2 },
    crumble: { id: 1, x: 10, y: 2 },
    'crumble-start': { id: 1, x: 10, y: 2 },
    'boss-slam': { x: 10, y: 2 },
    'boss-hit': { x: 10, y: 2, hp: 3, max: 5 },
    'boss-defeated': { x: 10, y: 2 },
};

type Box = { x: number; y: number; w: number; h: number };

function overlaps(a: Box, b: Box) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

void test('the atlas fits every sprite without overlap and with valid UVs', () => {
    const { size, rects } = layoutAtlas(SPRITES, ATLAS_SIZE);
    assert.equal(size, ATLAS_SIZE);
    assert.deepEqual(Object.keys(rects).sort(), SPRITES.map((sprite) => sprite.name).sort());
    const boxes = Object.values(rects);
    for (const rect of boxes) {
        assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= size && rect.y + rect.h <= size);
        assert.ok(rect.u0 >= 0 && rect.v0 >= 0 && rect.u0 + rect.du <= 1 && rect.v0 + rect.dv <= 1);
    }
    for (const [a, first] of boxes.entries())
        for (const second of boxes.slice(a + 1))
            assert.equal(overlaps(first, second), false, 'cells never share texels');
    const streak = required(rects['streak'], 'rects.streak');
    assert.ok(streak.w > streak.h && streak.ax === 1 && streak.ay < 0.25, 'the long streak keeps its aspect');
    for (const name of Object.keys(PARTICLE_KINDS).flatMap(
        (kind) => PARTICLE_KINDS[kind as keyof typeof PARTICLE_KINDS].sprites
    ))
        assert.ok(rects[name], `${name} has a cell`);
});

void test('every sprite paints without a canvas', () => {
    const { rects } = layoutAtlas(SPRITES, ATLAS_SIZE);
    for (const sprite of SPRITES) {
        const ctx = makeCtx();
        paintSprite(ctx, required(rects[sprite.name], `rects[${sprite.name}]`), sprite);
        assert.ok(ctx.calls.length > 0, `${sprite.name} draws something`);
    }
});

void test('every simulation event maps to particles; critical feedback survives reduced motion', () => {
    for (const type of FX_EVENTS) {
        const particles = createParticles({ capacity: 320, seed: 7 });
        const before = particles.spawned;
        const spawned = fxForEvent({ type, ...EVENTS[type] }, player(), particles, { theme: 'jardins' });
        assert.equal(typeof spawned, 'number', type);
        assert.ok(spawned >= 0 && particles.spawned - before === spawned, type);
    }
    const regrow = { type: 'regrow', id: 1 };
    assert.equal(
        fxForEvent({ type: 'nope' }, player(), createParticles({ capacity: 40 })),
        0,
        'unknown events draw nothing'
    );
    assert.equal(
        fxForEvent(regrow, player(), createParticles({ capacity: 40 })),
        0,
        'unhandled sim events draw nothing'
    );
    assert.equal(
        fxForEvent({ type: 'land' }, null, createParticles({ capacity: 40 })),
        0,
        'player-anchored events need the player'
    );
    for (const type of ['memory', 'hurt', 'checkpoint', 'respawn', 'finish', 'boss-defeated', 'enemy-hit', 'guard']) {
        const particles = createParticles({ capacity: 320, seed: 7 });
        assert.ok(
            fxForEvent({ type, ...EVENTS[type] }, player(), particles, { reduced: true }) > 0,
            `${type} stays legible with reduced motion`
        );
    }
    for (const theme of Object.keys(THEME_FX)) {
        const particles = createParticles({ capacity: 320, seed: 7 });
        assert.ok(fxForEvent({ type: 'land' }, player(), particles, { theme }) > 0, `${theme} tints the dust`);
    }
});

void test('player-anchored events without a player draw nothing instead of throwing', () => {
    const particles = createParticles({ capacity: 40 });
    assert.equal(fxForEvent({ type: 'cage-open' }, null, particles), 0, 'a cage without position needs the player');
    assert.equal(fxForEvent({ type: 'cage-open', x: 3 }, null, particles), 0, 'a half position still needs the player');
    assert.equal(fxForEvent({ type: 'pound-land' }, null, particles), 0, 'a landing without position needs the player');
    assert.ok(
        fxForEvent({ type: 'cage-open', x: 3, y: 2 }, null, particles) > 0,
        'a placed cage draws without a player'
    );
});

void test('event effects are deterministic and bounded', () => {
    const run = () => {
        const particles = createParticles({ capacity: 320, seed: 7 });
        for (const type of FX_EVENTS) fxForEvent({ type, ...EVENTS[type] }, player(), particles, {});
        return particles;
    };
    const a = run();
    const b = run();
    assert.deepEqual(
        a.items.map((item) => [item.x, item.y, item.vx, item.vy]),
        b.items.map((item) => [item.x, item.y, item.vx, item.vy]),
        'the same seed replays the same scene'
    );
    const flood = createParticles({ capacity: 320, seed: 7 });
    for (const type of FX_EVENTS)
        for (let index = 0; index < 10; index++) fxForEvent({ type, ...EVENTS[type] }, player(), flood, {});
    assert.ok(flood.items.length <= 320, 'a flood of events recycles instead of growing');
});

void test('continuous effects follow the player state and respect reduced motion', () => {
    const fast = player();
    const dust = createParticles({ capacity: 320, seed: 7 });
    for (let index = 0; index < 120; index++) {
        fxContinuous(fast, { level: { theme: 'jardins' } }, dust, 1 / 60);
        dust.update(1 / 60);
    }
    assert.ok(
        dust.items.some((item) => item.kind === 'dust'),
        'running kicks up dust'
    );
    const slow = createParticles({ capacity: 320, seed: 7 });
    const strolling = { ...player(), vx: 2 };
    for (let index = 0; index < 120; index++) {
        fxContinuous(strolling, {}, slow, 1 / 60);
        slow.update(1 / 60);
    }
    assert.ok(!slow.items.some((item) => item.kind === 'dust'), 'strolling stays clean');
    const calm = createParticles({ capacity: 320, seed: 7 });
    const sprinting = { ...player(), vx: 12, grounded: true };
    for (let index = 0; index < 240; index++) {
        fxContinuous(sprinting, {}, calm, 1 / 60, { reduced: true });
        calm.update(1 / 60);
    }
    assert.ok(
        !calm.items.some((item) => item.kind === 'streak' && item.size > 2),
        'no speed lines with reduced motion'
    );
    const loud = createParticles({ capacity: 320, seed: 7 });
    for (let index = 0; index < 240; index++) {
        fxContinuous(sprinting, {}, loud, 1 / 60);
        loud.update(1 / 60);
    }
    assert.ok(
        loud.items.some((item) => item.kind === 'streak'),
        'full tilt draws speed lines'
    );
    const wall = createParticles({ capacity: 320, seed: 7 });
    const runner = { ...player(), wallRun: true, wallDir: -1, grounded: false };
    for (let index = 0; index < 60; index++) {
        fxContinuous(runner, {}, wall, 1 / 60);
        wall.update(1 / 60);
    }
    assert.ok(
        wall.items.some((item) => item.kind === 'streak'),
        'wall runs trail streaks'
    );
    const air = createParticles({ capacity: 320, seed: 7 });
    const ambient = air.items.filter((item) => AMBIENT_KINDS.includes(item.kind)).length;
    assert.equal(ambient, 0);
    for (let index = 0; index < 600; index++) {
        fxContinuous(player(), {}, air, 1 / 60, { view: { x: 10, y: 2, w: 30, h: 15 } });
        air.update(1 / 60);
    }
    assert.ok(air.items.filter((item) => AMBIENT_KINDS.includes(item.kind)).length <= 26, 'ambient motes stay capped');
    assert.ok(air.items.length <= 320, 'continuous effects never grow the pool');
});

void test('the renderer draws one batch per blend mode, culls off-screen and skips unknown sprites', () => {
    const atlas = { texture: {}, rects: layoutAtlas(SPRITES, ATLAS_SIZE).rects, dispose() {} } as unknown as FxAtlas;
    const fx = createFxRenderer({ capacity: 64, atlas });
    const particles = createParticles({ capacity: 64, seed: 7 });
    particles.burst('spark', 0, 0, { count: 5 });
    particles.burst('dust', 0, 0, { count: 3 });
    particles.update(1 / 60);
    fx.update(particles, null);
    assert.equal(fx.stats.additive, 5, 'sparks batch into the additive draw');
    assert.equal(fx.stats.normal, 3, 'dust batches into the normal draw');
    required(particles.items[0], 'particles.items[0]').sprite = 'nope';
    fx.update(particles, null);
    assert.equal(fx.stats.additive + fx.stats.normal, 7, 'unknown sprites are skipped');
    const camera = {
        isOrthographicCamera: true,
        left: -16,
        right: 16,
        top: 9,
        bottom: -9,
        zoom: 1,
        position: { x: 0, y: 0 },
    } as unknown as OrthographicCamera;
    const far = createParticles({ capacity: 64, seed: 7 });
    far.burst('spark', 500, 500, { count: 4 });
    far.update(1 / 60);
    fx.update(far, camera);
    assert.equal(fx.stats.additive + fx.stats.normal, 0, 'off-screen instances cost no fill');
    assert.equal(fx.stats.culled, 4);
    fx.dispose();
    fx.update(particles, null);
});
