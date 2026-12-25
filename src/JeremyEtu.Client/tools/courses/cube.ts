// The parts where the cube jumps: first the run and the ground under it, then the obstacles in the room that is left.
import { WORLD } from '../../Scripts/immersive/config.ts';
import { STEPS_PER_BEAT } from '../../Scripts/immersive/gameplay.ts';
import type { ObjectData } from '../../Scripts/immersive/gameplay.ts';
import { required } from '../../Scripts/shared/required.ts';
import { receive, turnOver } from './portals.ts';
import { STEPS_PER_SIGN, TAP_STEPS } from './rhythm.ts';
import { figuresOf } from './score.ts';
import type { Figure, Part } from './score.ts';
import type { Space, Span } from './space.ts';
import type { Stage } from './stage.ts';
import { clearanceOf, opposite, standOn } from './terrain.ts';
import type { Surface } from './terrain.ts';
import { GAP, HOLD, addSaws, dig, hang, pile, raise, rowsOf } from './traps.ts';

/** A cube is back one beat after it took the first pad, a beat and a half after the second one, two beats for the third. */
const PADS: Readonly<Record<string, ObjectData>> = {
    q: { type: 'Pad', value: WORLD.jump },
    p: { type: 'Pad', value: 13.6 },
    P: { type: 'Pad', value: 18.1 },
    u: { type: 'GravityPad', value: -4 },
};
const RINGS: Readonly<Record<string, ObjectData>> = {
    r: { type: 'Ring', value: WORLD.jump },
    i: { type: 'Ring', value: 6.5 },
    v: { type: 'GravityRing', value: -4 },
    w: { type: 'GravityRing', value: 6.5 },
};
/** Sizes of the cube between its middle, when it takes a pad, and what can stand after this pad. */
const PAD_END = 1.8;
const RING_SIZE = 1.3;
/** A roof hangs this far above the highest run. */
const ROOF = 1;

interface Flight extends Span {
    sign: string;
    surface: Surface;
}

export function layCube(stage: Stage, part: Part) {
    const { physics, terrain, step: start } = stage;
    const { size, x: from } = physics;
    const { on } = part;
    leaveOtherSide(stage);
    const level = terrain.surface(stage.side);
    let base = level;
    const flights = figuresOf(part).flatMap((figure) => {
        const flight = layFigure(stage, figure, start, base);
        if (stage.side !== base.side) base = terrain.surface(stage.side);
        return flight ?? [];
    });
    const whole = { from, to: physics.x };
    const stands = on === 'columns' || on === 'slabs';
    if (stands && base !== level) throw new Error('Gravity never turns over among columns or slabs');
    // The next part goes on from the last column.
    if (stands) terrain.split(level.side, whole.to);
    return (space: Space) => {
        if (part.tunnel) addRoof(stage, whole, base, space);
        for (const flight of flights) {
            const { sign, surface } = flight;
            const overVoid = on === 'islands' || (stands && surface.height !== level.height);
            const trapped =
                overVoid && sign !== 'n' && sign !== 'u'
                    ? dig(stage, flight, surface, space, stands)
                    : addTrap(stage, flight, space, size);
            if (!trapped) throw new Error(`Nothing fits under the jump at ${flight.from}`);
        }
        if (stands) raise(stage, whole, level, on === 'slabs', size);
    };
}

/** What the jump is for. */
function addTrap(stage: Stage, flight: Flight, space: Space, size: number) {
    const { sign, surface } = flight;
    switch (sign) {
        case 'o':
            return dig(stage, flight, surface, space);
        case 's':
            return addSaws(stage, flight, surface, space);
        case 'n':
            return hang(stage, flight, surface, space, size);
        case 'b':
        case '^':
        case 'q':
        case 'p':
        case 'P': {
            // Half the size where a whole one does not fit.
            const spikes = sign !== 'b';
            return [size, size / 2].some((side) => pile(stage, flight, surface, space, { size: side, spikes }));
        }
        default:
            return true;
    }
}

/** Nothing goes on above a cube, but what comes with its part. */
function leaveOtherSide({ terrain, side, physics }: Stage) {
    terrain.close(opposite(side), physics.x + physics.speed);
}

/** Plays a figure, and lays the ground that it needs. */
function layFigure(stage: Stage, { sign, at, length, rings }: Figure, start: number, base: Surface): Flight | null {
    const { terrain, physics, step } = stage;
    const { size } = physics;
    const from = sign in PADS ? physics.x + PAD_END * size : physics.x;
    const surface = terrain.surface(base.side);
    const end = start + (at + length) * STEPS_PER_SIGN;
    if (sign === 'n') {
        stage.advance(end);
        return { sign, surface, from, to: physics.x };
    }
    if (walk(stage, sign, end, base)) return null;
    takeOff(stage, sign, surface);
    for (const ring of rings) {
        stage.advance(start + ring.at * STEPS_PER_SIGN);
        const box = { x: physics.x - RING_SIZE / 2, y: physics.y - RING_SIZE / 2, width: RING_SIZE, height: RING_SIZE };
        terrain.add(required(RINGS[ring.sign], 'ring'), box);
        stage.tap();
        // The press is played with the next step.
        stage.advance(stage.step + 1);
    }
    if (stage.side !== surface.side) {
        // Nothing holds the cube any more on the side that it leaves.
        const to = physics.x;
        receive(stage, surface, end);
        leaveOtherSide(stage);
        stage.advance(end);
        return { sign, surface, from, to };
    }
    const landing = catchCube(stage, surface, end);
    stage.advance(end);
    if (sign in PADS) stage.addCoins(step, landing, STEPS_PER_SIGN / 2);
    return { sign, surface, from, to: physics.x };
}

/** The figures without any press. False for the others. */
function walk(stage: Stage, sign: string, end: number, base: Surface) {
    const { terrain, physics, step } = stage;
    const { x, size, speed } = physics;
    const { side } = base;
    const { height } = terrain.surface(side);
    switch (sign) {
        case '.':
            stage.advance(end);
            return true;
        case 'l':
        case 'd':
            // Behind the cube, which starts to fall now.
            terrain.lay(side, x - size / 2 + stage.stride / 2, sign === 'd' ? base.height : height - side * size);
            stage.advance(end);
            return true;
        case 'g':
            turnOver(stage, end);
            leaveOtherSide(stage);
            stage.advance(end);
            return true;
        case 'c': {
            stage.advance(end);
            const top = (WORLD.jump * WORLD.jump * size) / (2 * WORLD.gravity) + size / 2;
            const coin = standOn({ side, height }, 0, top);
            stage.addBigCoin(
                { x: x + (speed * size) / 2, y: coin.y },
                { from: step, to: end, moves: [step, step + TAP_STEPS] }
            );
            return true;
        }
        default:
            return false;
    }
}

function takeOff(stage: Stage, sign: string, surface: Surface) {
    const { terrain, physics } = stage;
    const { x, size, speed } = physics;
    const pad = PADS[sign];
    if (pad) {
        stage.meet([pad], { width: size, ...standOn(surface, size / 4) });
        return;
    }
    switch (sign) {
        case '1':
        case '2': {
            // The wall is in the middle of the time that the jump spends above it.
            const climb = Number(sign) * size;
            jump(stage);
            const wall = x + size / 2 + speed * middleAbove(climb, size);
            terrain.lay(surface.side, wall, surface.height + surface.side * climb);
            break;
        }
        case '^':
        case 'b':
        case 's':
        case 'o':
            jump(stage);
            break;
        default:
            throw new Error(`« ${sign} » is not a sign of the cube`);
    }
}

function jump(stage: Stage) {
    if (!stage.physics.grounded) throw new Error('The cube has to jump while it is still in the air');
    stage.tap();
}

/** The middle of the time that a jump spends higher than this, in beats. */
function middleAbove(climb: number, size: number) {
    const heightAt = (step: number) =>
        (WORLD.jump * step) / STEPS_PER_BEAT -
        ((WORLD.gravity / size) * step * (step + 1)) / 2 / STEPS_PER_BEAT / STEPS_PER_BEAT;
    const steps = Array.from({ length: STEPS_PER_BEAT }, (_, step) => step).filter((step) => heightAt(step) >= climb);
    return (required(steps[0], 'climb') + required(steps.at(-1), 'fall')) / 2 / STEPS_PER_BEAT;
}

/** The step of the landing. A platform waits for a cube that is still high above the ground at the end of its figure. */
function catchCube(stage: Stage, surface: Surface, end: number) {
    const { terrain, physics, leeway, stride } = stage;
    const { size } = physics;
    const { side } = surface;
    const { bodies } = stage.watch(stage.moment(), stage.button, end);
    const landing = bodies.findLastIndex(({ ground }) => !ground) + 1;
    const height = clearanceOf(required(bodies.at(-1), 'end of a flight'), terrain.surface(side));
    if (landing < bodies.length || height < 0.3 * size) return stage.step + landing;
    // Half cubes, a little above the feet: the cube is there just before the end.
    const platform = terrain.surface(side).height + (side * Math.ceil((2 * height) / size) * size) / 2;
    const above = required(
        bodies.findLast((body) => clearanceOf(body, { side, height: platform }) >= 0),
        'height of a platform'
    );
    terrain.lay(side, above.right - leeway * stride - HOLD, platform);
    return end;
}

/** One height for each beat, instead of what comes from the parts around. */
function addRoof({ terrain }: Stage, { from, to }: Span, base: Surface, space: Space) {
    const beats = Math.max(1, Math.round((to - from) / WORLD.speed));
    const width = (to - from) / beats;
    const heights = Array.from({ length: beats }, (_, beat) => {
        const x = from + beat * width;
        return Math.ceil((space.reach({ from: x - 1, to: x + width + 1 }, base) + ROOF + GAP) * 2) / 2;
    });
    const side = opposite(base.side);
    terrain.dig(side, from, to);
    for (const { first, length, value } of rowsOf(heights)) {
        terrain.build({ side, height: base.height + base.side * value }, from + first * width, length * width);
    }
}
