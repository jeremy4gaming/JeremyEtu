// The parts where a ship, a saucer or a dart flies: first the way, then the walls around it.
import { STEPS_PER_BEAT } from '../../Scripts/immersive/gameplay.ts';
import { required } from '../../Scripts/shared/required.ts';
import { STEPS_PER_SIGN } from './rhythm.ts';
import { signsOf } from './score.ts';
import type { Part } from './score.ts';
import { uncovered } from './space.ts';
import type { Space } from './space.ts';
import type { Moment, Stage } from './stage.ts';
import { standOn } from './terrain.ts';
import type { Side, Surface } from './terrain.ts';
import { carpet, rowsOf, spikeOn } from './traps.ts';

/** Height of the hall that a ship or a saucer flies through when no tunnel follows it. */
const HALL = 10;
/** Half beats at the start and at the end of a hall where nothing covers its floor. */
const DOORSTEP = [6, 4] as const;
/** Half the width of a pillar, and of the ship that goes by. */
const PILLAR = 1;
const WING = 0.4;
/** Room on each side of a dart, on top of what a press early or late changes. */
const ROOM_FOR_DART = 0.5;
/** Room on each side of a saucer that comes out of a tunnel. */
const EXIT = 3;
/** Room added to the first walls of a tunnel. */
const ENTRANCE = [2.5, 1.5, 0.5];
/** Steps between two decisions of the pilot, and how fast it comes back to its way. */
const DECISION = 2;
const EAGERNESS = 8;

interface Gate {
    step: number;
    y: number;
}

/** Room above and below a ship: a beginner needs a lot of it. */
export const roomFor = (difficulty: number) => 2.35 - 0.15 * difficulty;

/** The floor and the ceiling of the part that starts. */
function hallOf({ terrain }: Stage): readonly [floor: Surface, roof: Surface] {
    const height = terrain.find(1)?.height ?? terrain.surface(-1).height - HALL;
    return [
        { side: 1, height },
        { side: -1, height: height + HALL },
    ];
}

/** Nobody rests on the floor of a hall, nor against its ceiling. */
function coverHall(stage: Stage, start: number, end: number, hall: readonly Surface[], space: Space) {
    const from = stage.placeAt(start + DOORSTEP[0] * STEPS_PER_SIGN).x;
    const to = stage.placeAt(end - DOORSTEP[1] * STEPS_PER_SIGN).x;
    for (const surface of hall) {
        const pillars = stage.terrain.placed
            .map(({ data }) => data)
            .filter(({ type }) => type === 'Block' || type === spikeOn(surface))
            .filter(({ y, height }) => standOn(surface, height).y === y)
            .map(({ x, width }) => ({ from: x, to: x + width }));
        for (const free of space.standing({ from, to }, surface, 1.2)) {
            for (const place of uncovered(free, pillars)) carpet(stage, place, surface, 1);
        }
    }
}

export function layShip(stage: Stage, part: Part, room: number) {
    const { terrain, step: start } = stage;
    const { x, y } = stage.physics;
    const hall = hallOf(stage);
    const [floor] = hall;
    const signs = signsOf(part);
    const end = start + signs.length * STEPS_PER_SIGN;
    const read = (pattern: RegExp, heightOf: (sign: string) => number): Gate[] =>
        Array.from(signs.matchAll(pattern), ({ 0: sign, index }) => ({
            step: start + index * STEPS_PER_SIGN,
            y: floor.height + heightOf(sign),
        }));
    const gates = read(/[1-9]/g, Number);
    const coins = read(/[A-I]/g, (sign) => sign.charCodeAt(0) - 64);

    if (part.tunnel) openSky(stage);
    else for (const { side, height } of hall) terrain.lay(side, x, height);
    stage.button.push(...pilot(stage, stage.moment(), end, curve([{ step: start, y }, ...gates])));
    stage.advance(end);

    if (part.tunnel) {
        digTunnel(stage, start, end, room + 0.6);
    } else {
        for (const { step } of gates) addPillars(stage, step, hall, room);
        stage.addCoins(start + 4 * STEPS_PER_SIGN, end, STEPS_PER_SIGN);
    }
    return (space: Space) => {
        for (const coin of coins) takeCoin(stage, coin, gates);
        if (part.spiked) coverHall(stage, start, end, hall, space);
    };
}

/** Its walls, or its gates, leave room for a hop that comes early or late. */
export function laySaucer(stage: Stage, part: Part, room: number) {
    const { terrain, physics, step: start } = stage;
    const hall = hallOf(stage);
    const signs = signsOf(part);
    const end = start + signs.length * STEPS_PER_SIGN;
    if (part.tunnel) openSky(stage);
    else for (const { side, height } of hall) terrain.lay(side, physics.x, height);
    const gates: number[] = [];
    for (const { 0: sign, index } of signs.matchAll(/[^.]/g)) {
        if (sign !== 'x' && sign !== 'X') throw new Error(`« ${sign} » is not a sign of the saucer`);
        stage.advance(start + index * STEPS_PER_SIGN);
        stage.tap();
        if (sign === 'X') gates.push(stage.step);
    }
    stage.advance(end);
    if (part.tunnel) {
        // What comes next starts here, and the walls come later: a hop changes the next ones too.
        for (const side of [1, -1] as const) terrain.lay(side, physics.x, halves(physics.y - side * EXIT, side));
        return (space: Space) => buildTunnel(stage, start, end, room / 3, space);
    }
    return (space: Space) => {
        for (const step of gates) {
            const { x } = stage.placeAt(step);
            const span = { from: x - PILLAR - WING, to: x + PILLAR + WING };
            for (const surface of hall) raisePillar(stage, x, surface, space.height(span, surface) - room / 3);
        }
        stage.addCoins(start + 2 * STEPS_PER_SIGN, end, STEPS_PER_SIGN);
        if (part.spiked) coverHall(stage, start, end, hall, space);
    };
}

/** Walls around all the runs, at one height for each half beat. */
function buildTunnel(stage: Stage, start: number, end: number, room: number, space: Space) {
    const ends = Array.from(
        { length: (end - start) / STEPS_PER_SIGN + 1 },
        (_, index) => stage.placeAt(start + index * STEPS_PER_SIGN).x
    );
    for (const side of [1, -1] as const) {
        const heights = ends.slice(1).map((to, index) => {
            const span = { from: (ends[index] ?? to) - WING, to: to + WING };
            return halves(side * (space.height(span, { side, height: 0 }) - room), side);
        });
        for (const { first, length, value } of rowsOf(heights)) {
            const [from = 0, to = 0] = [ends[first], ends[first + length]];
            stage.terrain.build({ side, height: value }, from, to - from);
        }
    }
}

/** The closest half, away from who flies. */
const halves = (height: number, side: Side) => (side === 1 ? Math.floor(height * 2) : Math.ceil(height * 2)) / 2;

/** From the gate before a coin to the one after it, then on the way of the run until the ship lands. */
function takeCoin(stage: Stage, coin: Gate, gates: readonly Gate[]) {
    const pointAt = (step: number): Gate => ({ step, y: stage.placeAt(step).y });
    const from = pointAt(required(gates.findLast(({ step }) => step < coin.step)?.step, 'gate before a coin'));
    const back = pointAt(required(gates.find(({ step }) => step > coin.step)?.step, 'gate after a coin'));
    const to = stage.landingAfter(coin.step);
    const aside = curve([from, coin, back]);
    const moves = pilot(stage, stage.momentAt(from.step), to, (step) =>
        step < back.step ? aside(step) : pointAt(Math.min(step, to)).y
    );
    stage.addBigCoin({ x: stage.placeAt(coin.step).x, y: coin.y }, { from: from.step, to, moves });
}

/** Climbs on `x` and `-`, dives on the other signs. */
export function layDart(stage: Stage, part: Part) {
    const { step: start, leeway, stride } = stage;
    let held = false;
    const signs = signsOf(part);
    for (const [index, sign] of Array.from(signs).entries()) {
        const climbs = sign !== '.';
        if (climbs !== held) stage.button.push(start + index * STEPS_PER_SIGN);
        held = climbs;
    }
    const end = start + signs.length * STEPS_PER_SIGN;
    if (held) stage.button.push(end - 1);
    openSky(stage);
    stage.advance(end);
    // The walls are the closest where the dart turns.
    digTunnel(stage, start, end, 2 * leeway * stride + ROOM_FOR_DART, STEPS_PER_SIGN / 2);
}

/** Nothing is in the way of the flight: its walls come after it. */
function openSky({ terrain, physics }: Stage) {
    for (const side of [1, -1] as const) terrain.close(side, physics.x);
}

/** A smooth way through these points, level at each of them. */
function curve(points: readonly Gate[]) {
    return (step: number) => {
        const from = required(points.findLast((point) => point.step <= step) ?? points[0], 'point of a way');
        const to = points.find((point) => point.step > step) ?? from;
        const share = to === from ? 0 : (step - from.step) / (to.step - from.step);
        return from.y + ((to.y - from.y) * (1 - Math.cos(Math.PI * share))) / 2;
    };
}

/** The moves of the button that keep a ship at these heights. */
function pilot(stage: Stage, from: Moment, end: number, heightAt: (step: number) => number) {
    const moves: number[] = [];
    let run = from;
    for (let { step } = from; step < end; step += DECISION) {
        const { y, velocityY, held, gravityDirection } = run.physics;
        const next = heightAt(step + DECISION);
        const slope = ((next - heightAt(step)) * STEPS_PER_BEAT) / DECISION;
        const climbs = (slope + EAGERNESS * (next - y) - velocityY) * gravityDirection > 0;
        const last = step + DECISION >= end;
        if (held !== (climbs && !last)) moves.push(step);
        run = stage.watch(run, moves, step + DECISION);
    }
    return moves;
}

/** Walls around the way, at one height for each half beat. `ahead`: steps between a wall and its half beat. */
function digTunnel(stage: Stage, start: number, end: number, room: number, ahead = 0) {
    for (let step = start; step < end; step += STEPS_PER_SIGN) {
        const from = Math.max(start, step - ahead);
        const heights = heightsBetween(
            stage,
            from,
            step === end - STEPS_PER_SIGN ? end : step + STEPS_PER_SIGN - ahead
        );
        const { x } = stage.placeAt(from);
        // The entrance waits for a cube that comes late, higher or lower than it should.
        const wide = room + (ENTRANCE[(step - start) / STEPS_PER_SIGN] ?? 0);
        stage.terrain.lay(1, x, halves(Math.min(...heights) - wide, 1));
        stage.terrain.lay(-1, x, halves(Math.max(...heights) + wide, -1));
    }
}

const heightsBetween = (stage: Stage, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => stage.placeAt(from + index).y);

/** A gate: a pillar on each surface, with a spike at its end. */
function addPillars(stage: Stage, step: number, surfaces: readonly Surface[], room: number) {
    const around = Math.ceil((PILLAR + WING) / stage.stride);
    const heights = heightsBetween(stage, step - around, Math.min(step + around, stage.step));
    const { x } = stage.placeAt(step);
    for (const surface of surfaces) {
        raisePillar(stage, x, surface, Math.min(...heights.map((y) => (y - surface.height) * surface.side)) - room);
    }
}

/** As high as it can be when this much is free over its surface. */
function raisePillar({ terrain }: Stage, x: number, surface: Surface, free: number) {
    const pillar = Math.floor(free - 1);
    if (pillar < 0) return;
    const box = { x: x - PILLAR, width: 2 * PILLAR };
    if (pillar > 0) terrain.add({ type: 'Block' }, { ...box, ...standOn(surface, pillar) });
    terrain.add({ type: spikeOn(surface) }, { ...box, ...standOn(surface, 1, pillar) });
}
